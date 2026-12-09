// The publisher against a real gardend: import the two essays, read them back, render, compare with the old site's
// own rendering, mint for a new essay (and refuse to, for a caller without the right), preview drafts, check the
// written site with wrangler (a dry run: nothing is uploaded) and serve it the way the Worker does.

import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { importEssays } from '../src/importer.mjs'
import { planMint, readSite } from '../src/model.mjs'
import { serveSite, writeSite } from '../src/output.mjs'
import { buildPreview, NeedsOwnerWrite, publish, readSettings, status } from '../src/publish.mjs'
import { renderSite } from '../src/site.mjs'
import { renderEssayBody, typeset } from '../src/tiptap-html.mjs'
import { firstEssays, normalizeHtml, oldEssayContent, startGardend } from './harness.mjs'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
const GRAPH = 'wormnews'
let engine
let work

before(async () => {
  engine = await startGardend()
  work = mkdtempSync(join(tmpdir(), 'wormnews-work-'))
})

after(async () => {
  await engine?.stop()
  if (work) rmSync(work, { recursive: true, force: true })
})

const settings = () => ({ ...readSettings({}), graphId: GRAPH })

test('import: a dry run changes nothing; the import creates the graph, the folders and both essays, once', async () => {
  const contentDir = firstEssays(REPO)
  const dry = await importEssays(engine.gardend, { graphId: GRAPH, contentDir })
  assert.equal(dry.applied, false)
  assert.ok(dry.actions.includes(`create graph "${GRAPH}"`))
  const graphs = await engine.gardend.call('list_graphs', {})
  assert.ok(!JSON.stringify(graphs).includes(`"${GRAPH}"`), 'the dry run created nothing')

  const done = await importEssays(engine.gardend, { graphId: GRAPH, contentDir, apply: true })
  assert.deepEqual(done.essays.map(e => e.state), ['created', 'created'])
  const again = await importEssays(engine.gardend, { graphId: GRAPH, contentDir, apply: true })
  assert.deepEqual(again.essays.map(e => e.state), ['kept', 'kept'])
})

test('the graph reads back as the site: titles without "[draft] ", descriptions, slugs and dates, both published', async () => {
  const model = await readSite(engine.gardend, GRAPH)
  const essays = Object.fromEntries(model.essays.map(e => [e.slug, e]))
  assert.deepEqual(Object.keys(essays).sort(), ['critique-of-champagne', 'prufrock-in-mexico-city'])
  assert.equal(essays['prufrock-in-mexico-city'].title, 'prufrock in mexico city')
  assert.equal(essays['prufrock-in-mexico-city'].description, 'lament for the yuppie exile')
  assert.equal(essays['prufrock-in-mexico-city'].publishedAt, '2026-01-13')
  assert.equal(essays['critique-of-champagne'].title, 'critique of champagne')
  assert.equal(essays['critique-of-champagne'].publishedAt, '2026-02-18')
  assert.ok(model.essays.every(e => e.state === 'published'))
  assert.equal(model.site.origin, 'https://wormnews.net')
  assert.equal(planMint(model).update, null, 'the imported essays need nothing minted')
})

test('each essay renders as the old site rendered it: same sections, numerals, titles, text (its apostrophes set as type) and emphasis', async () => {
  const old = await oldEssayContent(REPO)
  const model = await readSite(engine.gardend, GRAPH)
  for (const essay of model.essays) {
    const before = old[essay.slug]
    const now = renderEssayBody(essay.body, essay.title)
    assert.equal(now.lede, '', `${essay.slug}: no text before the first section`)
    assert.deepEqual(now.sections.map(s => [s.numeral, s.title]), before.sections.map(s => [s.numeral, s.title]), `${essay.slug}: sections`)
    for (const [i, section] of now.sections.entries()) {
      assert.equal(normalizeHtml(section.html), typeset(normalizeHtml(before.sections[i].content)), `${essay.slug} section ${section.numeral}`)
    }
  }
})

test('a new essay in Essays is minted a slug and today\'s date; a reader token may not write them; the owner may', async () => {
  const essays = (await readSite(engine.gardend, GRAPH, { bodies: 'none' })).folders.essays
  const drafts = (await readSite(engine.gardend, GRAPH, { bodies: 'none' })).folders.drafts
  const fresh = await engine.gardend.call('create_document', { graphId: GRAPH, title: 'Ñandú: a night in Aiguá', parentId: essays })
  await engine.gardend.call('write_document', {
    graphId: GRAPH,
    documentId: fresh.documentId,
    tiptapJson: { type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'night' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'The ' }, { type: 'text', text: 'ñandú', marks: [{ type: 'italic' }] }, { type: 'text', text: ' ran.' }] },
    ] },
  })
  const draft = await engine.gardend.call('create_document', { graphId: GRAPH, title: 'unfinished thing', parentId: drafts })
  await engine.gardend.call('write_document', {
    graphId: GRAPH,
    documentId: draft.documentId,
    tiptapJson: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'one' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Not yet.' }] }] },
  })

  const model = await readSite(engine.gardend, GRAPH)
  const plan = planMint(model)
  assert.deepEqual(plan.mint.map(m => m.slug), ['nandu-a-night-in-aigua'])
  assert.match(plan.mint[0].publishedAt, /^\d{4}-\d{2}-\d{2}$/)
  assert.ok(!plan.update.includes('unfinished'), 'a draft is never minted')

  // The rendering a dry-run publish makes shows the new essay at its would-be address, and writes nothing.
  const dry = await publish(engine.gardend, settings(), { workDir: join(work, 'dry') })
  assert.equal(dry.applied, false)
  assert.deepEqual(dry.essays.map(e => e.slug).sort(), ['critique-of-champagne', 'nandu-a-night-in-aigua', 'prufrock-in-mexico-city'])
  assert.ok(!dry.essays.some(e => e.slug === 'unfinished-thing'), 'a draft is not published')
  assert.equal(planMint(await readSite(engine.gardend, GRAPH, { bodies: 'none' })).mint.length, 1, 'the dry run minted nothing')

  // A member token (what a supervised service holds) reads the site but cannot write :user:rdf: the publish stops
  // before rendering or deploying, carrying the update for the owner.
  const member = engine.token('member', [GRAPH])
  const seen = await status(member, settings())
  assert.equal(seen.essays.length, 4)
  await assert.rejects(
    publish(member, settings(), { workDir: join(work, 'member'), apply: true }),
    error => error instanceof NeedsOwnerWrite && error.plan.update === plan.update,
  )

  // The owner runs that update; the essay then has its address, and it stays fixed when the title changes.
  await engine.gardend.call('sparql_update', { graphId: GRAPH, update: plan.update })
  await engine.gardend.call('rename', { graph_id: GRAPH, entity_type: 'document', entity_id: fresh.documentId, new_name: 'A different title' })
  const minted = await readSite(engine.gardend, GRAPH)
  const essay = minted.essays.find(e => e.id === fresh.documentId)
  assert.equal(essay.slug, 'nandu-a-night-in-aigua')
  assert.equal(planMint(minted).update, null)
})

test('the published site: pages, feed, sitemap, headers; no draft anywhere in it', async () => {
  const model = await readSite(engine.gardend, GRAPH)
  const site = renderSite(model, { mode: 'publish' })
  const paths = [...site.files.keys()].sort()
  for (const path of ['/index.html', '/404.html', '/feed.xml', '/sitemap.xml', '/robots.txt', '/_headers', '/prufrock-in-mexico-city/index.html', '/critique-of-champagne/index.html', '/nandu-a-night-in-aigua/index.html']) {
    assert.ok(paths.includes(path), `has ${path}`)
  }
  const everything = [...site.files.values()].map(f => String(f.body)).join('\n')
  assert.ok(!everything.includes('unfinished thing') && !everything.includes('Not yet.'), 'the draft is in no published file')
  assert.ok(!everything.includes('[draft]'), 'no "[draft]" title prefix anywhere')
  assert.ok(!everything.includes('preview-tag"'), 'no preview marking in a published page')

  const home = String(site.files.get('/index.html').body)
  const order = ['A different title', 'critique of champagne', 'prufrock in mexico city'].map(t => home.indexOf(t))
  assert.ok(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1])), 'the front page lists essays newest first')

  const prufrock = String(site.files.get('/prufrock-in-mexico-city/index.html').body)
  assert.match(prufrock, /<title>prufrock in mexico city — worm news<\/title>/)
  assert.match(prufrock, /<link rel="canonical" href="https:\/\/wormnews.net\/prufrock-in-mexico-city\/">/)
  assert.match(prufrock, /<span class="section-numeral">III<\/span>\n<h2 class="section-title">Bees<\/h2>/)
  assert.match(prufrock, /<p class="fragment-note">\[to be continued\]<\/p>/)
  assert.match(prufrock, /<span class="q">I am like an idiot. My mind is so empty.<\/span>/)

  const feed = String(site.files.get('/feed.xml').body)
  assert.equal((feed.match(/<entry>/g) ?? []).length, 3)
  assert.match(feed, /<summary>lament for the yuppie exile<\/summary>/)
  assert.ok(!feed.includes('I am like an idiot'), 'the feed carries summaries, not full text')
  const headers = String(site.files.get('/_headers').body)
  assert.match(headers, /Content-Security-Policy: default-src 'self'; script-src 'none'; /)
  assert.ok(!headers.includes('unsafe-inline'))
})

test('the preview adds the drafts, marked and not indexed; publishing never reads a preview', async () => {
  const dir = join(work, 'preview')
  const built = await buildPreview(engine.gardend, settings(), dir)
  assert.deepEqual(built.drafts.map(d => d.slug), ['unfinished-thing'])
  const draftPage = readFileSync(join(dir, 'unfinished-thing', 'index.html'), 'utf8')
  assert.match(draftPage, /<meta name="robots" content="noindex">/)
  assert.match(draftPage, /preview · draft, not published/)
  assert.match(readFileSync(join(dir, 'index.html'), 'utf8'), /drafts · preview only/)
  assert.match(readFileSync(join(dir, 'robots.txt'), 'utf8'), /Disallow: \//)
})

test('served as the Worker serves it: /slug and /slug/ reach the essay, an unknown path is a 404 page, under the CSP', async () => {
  const dir = join(work, 'served')
  writeSite(renderSite(await readSite(engine.gardend, GRAPH), { mode: 'publish' }).files, dir)
  const { server, url } = await serveSite(dir)
  try {
    const slash = await fetch(`${url}prufrock-in-mexico-city/`)
    assert.equal(slash.status, 200)
    assert.match(slash.headers.get('content-security-policy'), /script-src 'none'/)
    assert.match(await slash.text(), /Wifeless in Mexico City/)
    const bare = await fetch(`${url}prufrock-in-mexico-city`, { redirect: 'manual' })
    assert.equal(bare.status, 307)
    const missing = await fetch(`${url}no-such-essay`)
    assert.equal(missing.status, 404)
    assert.match(await missing.text(), /Essay not found/)
    const headers = await fetch(`${url}_headers`)
    assert.equal(headers.status, 404, '_headers is configuration, never a page')
  } finally {
    server.close()
  }
})

test('wrangler checks the deploy of the written site (a dry run: no token is read, nothing is uploaded)', async () => {
  const result = await publish(engine.gardend, settings(), { workDir: join(work, 'check'), deployDryRun: true })
  assert.equal(result.deploy.dryRun, true)
  const config = JSON.parse(readFileSync(join(work, 'check', 'deploy', 'wrangler.jsonc'), 'utf8'))
  assert.equal(config.name, 'wormnews')
  assert.deepEqual(config.assets.not_found_handling, '404-page')
  assert.deepEqual(config.assets.html_handling, 'auto-trailing-slash')
  assert.equal(config.routes, undefined, 'no custom domain until one is named')
  const withDomain = await publish(engine.gardend, { ...settings(), customDomains: ['wormnews.net'] }, { workDir: join(work, 'check-domain'), deployDryRun: true })
  assert.equal(withDomain.deploy.dryRun, true)
  const routed = JSON.parse(readFileSync(join(work, 'check-domain', 'deploy', 'wrangler.jsonc'), 'utf8'))
  assert.deepEqual(routed.routes, [{ pattern: 'wormnews.net', custom_domain: true }])
})
