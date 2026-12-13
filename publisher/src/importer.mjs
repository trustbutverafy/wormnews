// The one-time import of the Markdown essays (content/essays/*.md) into a `wormnews` graph (DESIGN.md section 4.2).
//
// Each essay becomes a document in the folder `Essays` (both are on the live site, so both are published), titled
// without the "[draft] " prefix, its description the front matter's, its body TipTap JSON, and its slug and date
// written to :user:rdf as if it had been minted on its first publish. The Markdown conventions become text the
// renderer recognises: {{"..."}} becomes “...” and a line that is only [a note] stays a paragraph of its own.
// Footnotes ([^1] and `[^1]: the note`) become footnote nodes at their calls; a rule keeps the glyph it was typed in
// (*** or ~~~); lists become TipTap lists.
// An essay whose slug the graph already holds is left alone, so a second run adds nothing.

import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DCTERMS, documentIri, SITE_DEFAULTS, SITE_IRI, userRdfGraph, WN, XSD_DATE, XSD_YEAR } from './model.mjs'

const DRAFT_PREFIX = /^\s*\[draft\]\s*/i
/** A footnote's call, carried through the Markdown lexer as private-use characters around its label. */
const CALL_OPEN = '\uE000'
const CALL_CLOSE = '\uE001'
const CALL = /\uE000([^\uE001]*)\uE001/
/** A line that is only ~~~ (a fence to Markdown, a break to her) is carried as this paragraph. */
const WRIGGLE_LINE = '\uE002wriggle\uE002'

function decodeEntities(text) {
  return text
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

function inlineTokens(tokens, marks = [], notes = new Map()) {
  const out = []
  for (const token of tokens ?? []) {
    switch (token.type) {
      case 'text':
      case 'escape':
        if (token.tokens?.length) out.push(...inlineTokens(token.tokens, marks, notes))
        else out.push(...withCalls(decodeEntities(token.text).replace(/\s*\n\s*/g, ' '), marks, notes))
        break
      case 'em':
        out.push(...inlineTokens(token.tokens, [...marks, { type: 'italic' }], notes))
        break
      case 'strong':
        out.push(...inlineTokens(token.tokens, [...marks, { type: 'bold' }], notes))
        break
      case 'del':
        out.push(...inlineTokens(token.tokens, [...marks, { type: 'strike' }], notes))
        break
      case 'codespan':
        out.push(textNode(decodeEntities(token.text), [...marks, { type: 'code' }]))
        break
      case 'link':
        out.push(...inlineTokens(token.tokens, [...marks, { type: 'link', attrs: { href: token.href } }], notes))
        break
      case 'br':
        out.push({ type: 'hardBreak' })
        break
      default:
        throw new Error(`the importer does not know the Markdown inline "${token.type}" (${JSON.stringify(token.raw)})`)
    }
  }
  return mergeText(out)
}

/** Text with footnote calls in it: the text around each call, and the note itself (its own inline content) at the call. */
function withCalls(text, marks, notes) {
  const out = []
  let rest = text
  for (let match = rest.match(CALL); match; match = rest.match(CALL)) {
    out.push(textNode(rest.slice(0, match.index), marks))
    const note = notes.get(match[1])
    if (!note) throw new Error(`the footnote [^${match[1]}] is called but never written`)
    note.called = true
    out.push({ type: 'footnote', content: note.content })
    rest = rest.slice(match.index + match[0].length)
  }
  out.push(textNode(rest, marks))
  return out
}

function textNode(text, marks) {
  return marks.length ? { type: 'text', text, marks } : { type: 'text', text }
}

function sameMarks(a, b) {
  return JSON.stringify(a.marks ?? []) === JSON.stringify(b.marks ?? [])
}

function mergeText(nodes) {
  const out = []
  for (const node of nodes) {
    const last = out[out.length - 1]
    if (node.type === 'text' && last?.type === 'text' && sameMarks(last, node)) last.text += node.text
    else if (node.type !== 'text' || node.text) out.push(node)
  }
  return out
}

function blockTokens(tokens, notes = new Map()) {
  const out = []
  for (const token of tokens ?? []) {
    switch (token.type) {
      case 'space':
        break
      case 'heading':
        out.push({ type: 'heading', attrs: { level: token.depth }, content: inlineTokens(token.tokens, [], notes) })
        break
      case 'paragraph':
        if (token.text.trim() === WRIGGLE_LINE) out.push({ type: 'horizontalRule', attrs: { glyph: '~~~' } })
        else out.push({ type: 'paragraph', content: inlineTokens(token.tokens, [], notes) })
        break
      // The loose text of a tight list item.
      case 'text':
        out.push({ type: 'paragraph', content: inlineTokens(token.tokens ?? [{ type: 'text', text: token.text }], [], notes) })
        break
      case 'blockquote':
        out.push({ type: 'blockquote', content: blockTokens(token.tokens, notes) })
        break
      case 'hr':
        // A rule typed in asterisks keeps them (an asterism); one typed in hyphens or underscores is a plain rule.
        out.push(/^\*/.test(token.raw.trim()) ? { type: 'horizontalRule', attrs: { glyph: '***' } } : { type: 'horizontalRule' })
        break
      case 'list':
        out.push({
          type: token.ordered ? 'orderedList' : 'bulletList',
          ...(token.ordered ? { attrs: { start: Number(token.start) || 1 } } : {}),
          content: token.items.map(item => ({ type: 'listItem', content: blockTokens(item.tokens, notes) })),
        })
        break
      default:
        throw new Error(`the importer does not know the Markdown block "${token.type}" (${JSON.stringify(String(token.raw).slice(0, 60))})`)
    }
  }
  return out
}

/** One Markdown essay to { slug, title, description, date, doc }. */
export async function parseEssay(markdownText) {
  const { default: matter } = await import('gray-matter')
  const { marked } = await import('marked')
  const { data, content } = matter(markdownText)
  // Footnotes, as Markdown writes them: [^label] where the note is called, and a line `[^label]: the note` anywhere.
  const notes = new Map()
  const withoutNotes = content.replace(/^\[\^([^\]\s]+)\]:[ \t]*(.+)$/gm, (_, label, text) => {
    if (notes.has(label)) throw new Error(`the footnote [^${label}] is written twice`)
    notes.set(label, { text, content: null, called: false })
    return ''
  })
  for (const note of notes.values()) {
    const [paragraph] = marked.lexer(note.text.replace(/\{\{"([^"]+)"\}\}/g, '“$1”'), { gfm: true })
    note.content = inlineTokens(paragraph?.tokens ?? [])
  }
  const prepared = withoutNotes
    .replace(/\{\{"([^"]+)"\}\}/g, '“$1”')
    .replace(/\[\^([^\]\s]+)\]/g, `${CALL_OPEN}$1${CALL_CLOSE}`)
    .replace(/^~~~[ \t]*$/gm, WRIGGLE_LINE)
  const tokens = marked.lexer(prepared, { gfm: true, breaks: false })
  const doc = { type: 'doc', content: blockTokens(tokens, notes) }
  const unused = [...notes.entries()].filter(([, note]) => !note.called).map(([label]) => `[^${label}]`)
  if (unused.length) throw new Error(`the essay "${data.title}" writes ${unused.join(', ')} but never calls it`)
  const date = data.date instanceof Date ? data.date.toISOString().slice(0, 10) : String(data.date ?? '')
  // An old piece may know only its year.
  if (!/^\d{4}(-\d{2}-\d{2})?$/.test(date)) throw new Error(`the essay "${data.title}" has no date (YYYY-MM-DD, or a year alone)`)
  if (!data.slug) throw new Error(`the essay "${data.title}" has no slug`)
  return {
    slug: String(data.slug),
    title: String(data.title ?? '').replace(DRAFT_PREFIX, '').trim(),
    description: data.description ? String(data.description) : '',
    date,
    doc,
  }
}

/** Every essay in a content folder (files starting with _ are templates). */
export async function readEssayFolder(dir) {
  const files = readdirSync(dir).filter(name => name.endsWith('.md') && !name.startsWith('_')).sort()
  const essays = []
  for (const file of files) essays.push({ file, ...(await parseEssay(readFileSync(join(dir, file), 'utf8'))) })
  return essays.sort((a, b) => a.date.localeCompare(b.date))
}

async function findOrCreateFolder(gardend, graphId, name, folders, apply, actions) {
  const existing = folders.find(folder => !folder.parentId && String(folder.title).trim().toLowerCase() === name.toLowerCase())
  if (existing) return existing.id
  actions.push(`create folder "${name}"`)
  if (!apply) return `(new ${name})`
  const created = await gardend.call('create_folder', { graphId, name })
  return created.folderId ?? created.id
}

/**
 * Plan (and with `apply`, perform) the import. Resolves to { actions, essays: [{ slug, title, state }] }.
 * `into` is the folder the essays go to: `Essays` (published, the default) or `Drafts`.
 */
export async function importEssays(gardend, { graphId = 'wormnews', contentDir, apply = false, into = 'Essays' }) {
  const essays = await readEssayFolder(contentDir)
  const actions = []

  const graphs = await gardend.call('list_graphs', {})
  const list = Array.isArray(graphs) ? graphs : graphs.graphs ?? graphs.items ?? []
  const exists = list.some(graph => (graph.graph_id ?? graph.graphId ?? graph.id) === graphId)
  if (!exists) {
    actions.push(`create graph "${graphId}"`)
    if (apply) await gardend.call('create_graph', { graph_id: graphId, title: 'Worm News', description: 'wormnews.net: essays in Essays are published, essays in Drafts are not.' })
  }

  let folders = []
  let slugs = new Map()
  let siteKnown = false
  if (exists) {
    const ws = await gardend.call('get_workspace', { graphId, depth: 1, foldersOnly: true, limit: 200 })
    folders = ws.folders ?? []
    const rows = (await gardend.call('sparql_query', { graphId, query: `PREFIX wn: <${WN}> SELECT ?doc ?slug WHERE { GRAPH <${userRdfGraph(graphId)}> { ?doc wn:slug ?slug } }` })).rows ?? []
    slugs = new Map(rows.map(row => [String(row.slug).replace(/^"|"$/g, ''), row.doc]))
    const site = (await gardend.call('sparql_query', { graphId, query: `ASK { GRAPH <${userRdfGraph(graphId)}> { <${SITE_IRI}> ?p ?o } }` }))
    siteKnown = site.boolean === true
  }

  const essaysFolder = await findOrCreateFolder(gardend, graphId, 'Essays', folders, apply, actions)
  const draftsFolder = await findOrCreateFolder(gardend, graphId, 'Drafts', folders, apply, actions)
  const target = into.toLowerCase() === 'drafts' ? draftsFolder : essaysFolder

  if (!siteKnown) {
    actions.push(`describe the site (wn:Site: "${SITE_DEFAULTS.title}", ${SITE_DEFAULTS.origin})`)
    if (apply) {
      const literal = text => JSON.stringify(text)
      await gardend.call('sparql_update', {
        graphId,
        update: `PREFIX wn: <${WN}> PREFIX dcterms: <${DCTERMS}>
INSERT DATA { GRAPH <${userRdfGraph(graphId)}> {
  <${SITE_IRI}> a wn:Site ;
    dcterms:title ${literal(SITE_DEFAULTS.title)} ;
    dcterms:description ${literal(SITE_DEFAULTS.description)} ;
    wn:origin ${literal(SITE_DEFAULTS.origin)} ;
    wn:author ${literal(SITE_DEFAULTS.author)} ;
    wn:feedTitle ${literal(SITE_DEFAULTS.feedTitle)} .
} }`,
      })
    }
  }

  const result = []
  for (const essay of essays) {
    if (slugs.has(essay.slug)) {
      actions.push(`keep "${essay.title}": the graph already has the slug ${essay.slug}`)
      result.push({ slug: essay.slug, title: essay.title, state: 'kept' })
      continue
    }
    actions.push(`create "${essay.title}" in ${into} (${essay.doc.content.length} blocks), description "${essay.description}", slug ${essay.slug}, published ${essay.date}`)
    result.push({ slug: essay.slug, title: essay.title, state: apply ? 'created' : 'planned' })
    if (!apply) continue
    const created = await gardend.call('create_document', { graphId, title: essay.title, parentId: target })
    const documentId = created.documentId ?? created.id
    await gardend.call('write_document', { graphId, documentId, tiptapJson: essay.doc })
    if (essay.description) {
      await gardend.call('crdt_operation', { graphId, kind: 'workspace.updateDocument', documentId, payload: { description: essay.description } })
    }
    await gardend.call('sparql_update', {
      graphId,
      update: `PREFIX wn: <${WN}> INSERT DATA { GRAPH <${userRdfGraph(graphId)}> {
  <${documentIri(documentId)}> wn:slug ${JSON.stringify(essay.slug)} ; wn:publishedAt "${essay.date}"^^<${essay.date.length === 4 ? XSD_YEAR : XSD_DATE}> .
} }`,
    })
  }
  return { actions, essays: result, applied: apply }
}
