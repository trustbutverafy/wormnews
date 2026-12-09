// The Worm News site as it stands in a graph (DESIGN.md section 2).
//
//   - an essay is a document under the folder `Essays` (published) or `Drafts` (not);
//   - its title and description are the document's own (workspace, projected as dcterms:title/description);
//   - the only facts the site keeps in RDF are wn:slug and wn:publishedAt on the document's IRI, in `:user:rdf`,
//     minted the first time the document is published and never edited after;
//   - the site's own settings are the one wn:Site resource in `:user:rdf` (defaults below when it is absent).
//
// Reading is all a reader token needs. Minting is one SPARQL update (planMint), which this module only writes out;
// who runs it is the caller's choice (the owner, from the Sophia page or the CLI).

import { isVerse, plainText } from './tiptap-html.mjs'

export const WN = 'https://wormnews.net/ns/site#'
export const DCTERMS = 'http://purl.org/dc/terms/'
export const DOC = 'http://mnemosyne.dev/doc#'
export const XSD_DATE = 'http://www.w3.org/2001/XMLSchema#date'
export const XSD_YEAR = 'http://www.w3.org/2001/XMLSchema#gYear'
export const SITE_IRI = 'https://wormnews.net/id/site/wormnews'

export const SITE_DEFAULTS = Object.freeze({
  title: 'worm news',
  description: 'black sea dispatches',
  shortDescription: 'black sea dispatches',
  origin: 'https://wormnews.net',
  author: 'Veronica',
  feedTitle: 'worm news',
})

export const ESSAYS_FOLDER = 'essays'
export const DRAFTS_FOLDER = 'drafts'

/** Paths the site itself uses: no essay may take one as its slug. */
const RESERVED_SLUGS = new Set(['assets', 'feed.xml', 'sitemap.xml', 'robots.txt', '404', '404.html', 'index', 'index.html', 'favicon.ico', 'drafts', '_headers'])
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/

export const userRdfGraph = graphId => `urn:mnemosyne:local:graph:${graphId}:user:rdf`
export const workspaceGraph = graphId => `urn:mnemosyne:local:graph:${graphId}:projection:workspace`
export const documentIri = documentId => `urn:mnemosyne:local:document:${documentId}`

export class ModelRefusal extends Error {
  constructor(message) {
    super(message)
    this.name = 'ModelRefusal'
  }
}

/** A slug from a title: lowercase ASCII letters and digits joined by hyphens. */
export function slugify(title) {
  const slug = String(title)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '')
  return slug || 'essay'
}

/** Today's date where the publisher runs, YYYY-MM-DD. */
export function localDate(now = new Date()) {
  const pad = n => String(n).padStart(2, '0')
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`
}

/** An RDF term as the SPARQL route prints it (`"x"`, `"x"^^<t>`, `<iri>`) to its plain value. */
export function termValue(term) {
  if (term == null) return null
  const text = String(term)
  if (text.startsWith('<') && text.endsWith('>')) return text.slice(1, -1)
  const literal = text.match(/^"((?:[^"\\]|\\.)*)"(?:\^\^<[^>]+>|@[a-zA-Z-]+)?$/s)
  if (literal) return JSON.parse(`"${literal[1]}"`)
  return text
}

async function selectAll(gardend, graphId, query) {
  const rows = []
  let cursor
  for (let page = 0; page < 100; page++) {
    const answer = await gardend.call('sparql_query', { graphId, query, ...(cursor ? { cursor } : {}) })
    rows.push(...(answer.rows ?? []))
    cursor = answer.next
    if (!cursor) return rows
  }
  throw new ModelRefusal(`the query kept paging past 100 pages: ${query.slice(0, 80)}`)
}

async function workspace(gardend, graphId) {
  const folders = new Map()
  const documents = new Map()
  let cursor
  for (let page = 0; page < 200; page++) {
    const answer = await gardend.call('get_workspace', { graphId, depth: 5, limit: 200, ...(cursor !== undefined ? { cursor } : {}) })
    for (const folder of answer.folders ?? []) folders.set(folder.id, folder)
    for (const document of answer.documents ?? []) documents.set(document.id, document)
    const next = answer.page?.nextCursor
    if (answer.page?.complete !== false || next == null) return { folders, documents }
    cursor = next
  }
  throw new ModelRefusal('the workspace kept paging past 200 pages')
}

/** The TipTap JSON of a document, read whole (read_document pages by characters). */
export async function readDocumentJson(gardend, graphId, documentId) {
  let text = ''
  let offset = 0
  for (let page = 0; page < 1000; page++) {
    const answer = await gardend.call('read_document', { graphId, documentId, format: 'json', offset, maxChars: 262144, includeComments: false })
    text += answer.content ?? ''
    if (answer.complete !== false || answer.nextOffset == null) break
    offset = answer.nextOffset
  }
  let parsed
  try {
    parsed = JSON.parse(text)
  } catch (error) {
    throw new ModelRefusal(`document ${documentId}: its JSON did not parse (${error.message})`)
  }
  const doc = parsed.tiptapJson ?? parsed
  if (doc?.type !== 'doc') throw new ModelRefusal(`document ${documentId}: no TipTap document in its JSON`)
  return doc
}

/** Which named top folder (`essays`, `drafts`) a workspace entry sits under, if any. */
function topFolderOf(entry, folders) {
  let parentId = entry.parentId
  const seen = new Set()
  let top = null
  while (parentId && folders.has(parentId) && !seen.has(parentId)) {
    seen.add(parentId)
    top = folders.get(parentId)
    parentId = top.parentId
  }
  return top && !top.parentId ? top : null
}

/**
 * Read the site from a graph: the essays (published and drafts, with their bodies), the site settings and the
 * minted facts. Refuses a graph whose minted facts contradict each other.
 */
export async function readSite(gardend, graphId, { bodies = 'all' } = {}) {
  const { folders, documents } = await workspace(gardend, graphId)

  const topFolders = new Map()
  for (const folder of folders.values()) {
    if (folder.parentId) continue
    const name = String(folder.title ?? folder.name ?? '').trim().toLowerCase()
    if (name === ESSAYS_FOLDER || name === DRAFTS_FOLDER) {
      if (topFolders.has(name)) throw new ModelRefusal(`the graph has two top-level folders called "${folder.title}"`)
      topFolders.set(name, folder)
    }
  }

  const described = await selectAll(gardend, graphId, `PREFIX dcterms: <${DCTERMS}> PREFIX doc: <${DOC}>
SELECT ?doc ?description ?updatedAt ?createdAt WHERE { GRAPH <${workspaceGraph(graphId)}> {
  ?doc a doc:TipTapDocument .
  OPTIONAL { ?doc dcterms:description ?description }
  OPTIONAL { ?doc doc:updatedAt ?updatedAt }
  OPTIONAL { ?doc doc:createdAt ?createdAt }
} }`)
  const projection = new Map(described.map(row => [termValue(row.doc), row]))

  const minted = await selectAll(gardend, graphId, `PREFIX wn: <${WN}>
SELECT ?doc ?slug ?publishedAt WHERE { GRAPH <${userRdfGraph(graphId)}> {
  { ?doc wn:slug ?slug } UNION { ?doc wn:publishedAt ?publishedAt }
} }`)
  const facts = new Map()
  for (const row of minted) {
    const iri = termValue(row.doc)
    const entry = facts.get(iri) ?? { slugs: new Set(), dates: new Set() }
    if (row.slug != null) entry.slugs.add(termValue(row.slug))
    if (row.publishedAt != null) entry.dates.add(termValue(row.publishedAt))
    facts.set(iri, entry)
  }

  const siteRows = await selectAll(gardend, graphId, `PREFIX wn: <${WN}> PREFIX dcterms: <${DCTERMS}>
SELECT ?p ?o WHERE { GRAPH <${userRdfGraph(graphId)}> { <${SITE_IRI}> ?p ?o } }`)
  const site = { ...SITE_DEFAULTS }
  for (const row of siteRows) {
    const p = termValue(row.p)
    const o = termValue(row.o)
    if (p === `${DCTERMS}title`) site.title = o
    else if (p === `${DCTERMS}description`) site.description = o
    else if (p === `${WN}origin`) site.origin = o.replace(/\/+$/, '')
    else if (p === `${WN}author`) site.author = o
    else if (p === `${WN}feedTitle`) site.feedTitle = o
  }

  const essays = []
  for (const entry of documents.values()) {
    const top = topFolderOf(entry, folders)
    const folder = top ? String(top.title ?? '').trim().toLowerCase() : null
    if (folder !== ESSAYS_FOLDER && folder !== DRAFTS_FOLDER) continue
    const iri = documentIri(entry.id)
    const fact = facts.get(iri)
    if (fact && fact.slugs.size > 1) throw new ModelRefusal(`"${entry.title}" carries two slugs (${[...fact.slugs].join(', ')}); keep one in :user:rdf`)
    if (fact && fact.dates.size > 1) throw new ModelRefusal(`"${entry.title}" carries two publication dates (${[...fact.dates].join(', ')}); keep one`)
    const row = projection.get(iri)
    essays.push({
      id: entry.id,
      iri,
      title: String(entry.title ?? '').trim() || 'Untitled',
      description: row?.description != null ? termValue(row.description) : '',
      state: folder === ESSAYS_FOLDER ? 'published' : 'draft',
      slug: fact ? [...fact.slugs][0] ?? null : null,
      publishedAt: fact ? [...fact.dates][0] ?? null : null,
      updatedAt: Number(termValue(row?.updatedAt) ?? entry.updatedAt) || null,
      createdAt: Number(termValue(row?.createdAt)) || null,
      order: entry.order ?? 0,
      body: null,
    })
  }

  const bySlug = new Map()
  for (const essay of essays) {
    if (!essay.slug) continue
    if (!SLUG.test(essay.slug) || RESERVED_SLUGS.has(essay.slug)) throw new ModelRefusal(`"${essay.title}" has the slug "${essay.slug}", which is not a usable address`)
    if (bySlug.has(essay.slug)) throw new ModelRefusal(`"${essay.title}" and "${bySlug.get(essay.slug).title}" both claim the slug "${essay.slug}"`)
    bySlug.set(essay.slug, essay)
  }

  for (const essay of essays) {
    if (bodies === 'all' || (bodies === 'published' && essay.state === 'published')) {
      essay.body = await readDocumentJson(gardend, graphId, essay.id)
    }
  }

  return {
    graphId,
    site,
    folders: { essays: topFolders.get(ESSAYS_FOLDER)?.id ?? null, drafts: topFolders.get(DRAFTS_FOLDER)?.id ?? null },
    essays,
  }
}

/**
 * What publishing would mint: a slug and a first-published date for every essay in `Essays` that lacks them.
 * Returns { mint: [{ id, iri, title, slug, publishedAt, mintSlug, mintDate }], update } where `update` is the one
 * SPARQL update that writes them (null when nothing is to mint). Drafts are never minted.
 */
export function planMint(model, { today = localDate() } = {}) {
  const taken = new Set(model.essays.filter(e => e.slug).map(e => e.slug))
  const mint = []
  for (const essay of [...model.essays].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))) {
    if (essay.state !== 'published' || (essay.slug && essay.publishedAt)) continue
    let slug = essay.slug
    let mintSlug = false
    if (!slug) {
      const base = slugify(essay.title)
      slug = RESERVED_SLUGS.has(base) ? `${base}-essay` : base
      for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
      taken.add(slug)
      mintSlug = true
    }
    mint.push({ id: essay.id, iri: essay.iri, title: essay.title, slug, publishedAt: essay.publishedAt ?? today, mintSlug, mintDate: !essay.publishedAt })
  }
  if (!mint.length) return { mint, update: null }
  const triples = mint.flatMap(m => [
    ...(m.mintSlug ? [`<${m.iri}> wn:slug ${JSON.stringify(m.slug)} .`] : []),
    ...(m.mintDate ? [`<${m.iri}> wn:publishedAt "${m.publishedAt}"^^<${XSD_DATE}> .`] : []),
  ])
  const update = `PREFIX wn: <${WN}>\nINSERT DATA { GRAPH <${userRdfGraph(model.graphId)}> {\n  ${triples.join('\n  ')}\n} }`
  return { mint, update }
}

/** A draft's would-be address in a preview (never written anywhere). */
export function previewSlug(essay, taken) {
  if (essay.slug) return essay.slug
  const base = slugify(essay.title)
  let slug = RESERVED_SLUGS.has(base) ? `${base}-essay` : base
  for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`
  taken.add(slug)
  return slug
}

/** The first words of an essay, for a feed or a page description when the document has none. */
export function excerpt(doc, limit = 200) {
  // Verse quoted in a line of prose keeps its lines: a stroke for a line's end, two for a stanza's.
  const text = (doc?.content ?? [])
    .filter(node => node.type === 'paragraph')
    .map(node => plainText(node).trim().replace(/\s*\n\s*/g, ' / '))
    .filter(Boolean)
    .join(isVerse(doc) ? ' // ' : ' ')
    .replace(/\s+/g, ' ')
    .trim()
  return text.length > limit ? `${text.slice(0, limit).replace(/\s+\S*$/, '')}…` : text
}
