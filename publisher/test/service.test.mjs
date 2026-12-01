// The Worm News service under a real gardend: supervised from its service.json, turned on and configured through
// the control plane (/control/mcp: service_enable, service_env_set), reached only through gardend's proxy and /mcp.
// Nothing here deploys: the publish path is followed up to the Keychain read, with an item that does not exist.

import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { after, before, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { Gardend } from '../src/gardend.mjs'
import { importEssays } from '../src/importer.mjs'
import { freePort, startGardend } from './harness.mjs'

const PUBLISHER = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const REPO = resolve(PUBLISHER, '..')
const GRAPH = 'wormnews'
let engine
let services
let control
let previewPort

const sleep = ms => new Promise(r => setTimeout(r, ms))

before(async () => {
  // The service as gardend finds it in a folder of services: service.json as shipped, pointed at this checkout.
  services = mkdtempSync(join(tmpdir(), 'wormnews-services-'))
  mkdirSync(join(services, 'wormnews'))
  const manifest = JSON.parse(readFileSync(join(PUBLISHER, 'service', 'service.json'), 'utf8'))
  writeFileSync(join(services, 'wormnews', 'service.json'), JSON.stringify({ ...manifest, command: process.execPath, workingDir: PUBLISHER }, null, 2))
  engine = await startGardend({ env: { GARDEN_SERVICES_DIR: services } })
  control = new Gardend({ mcpUrl: `${engine.apiUrl}/control/mcp`, token: engine.key() })
  previewPort = await freePort()
  await importEssays(engine.gardend, { graphId: GRAPH, contentDir: join(REPO, 'content', 'essays'), apply: true })
})

after(async () => {
  await engine?.stop()
  if (services) rmSync(services, { recursive: true, force: true })
})

async function api(path, { method = 'GET', body, token = engine.key() } = {}) {
  const response = await fetch(`${engine.apiUrl}${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const text = await response.text()
  let json
  try { json = JSON.parse(text) } catch { json = { text } }
  return { status: response.status, body: json }
}

/** Until gardend says `state` and, for running, the service answers its health path through the proxy. */
async function waitFor(state) {
  for (let i = 0; i < 160; i++) {
    const s = await api('/api/services/wormnews/status')
    if (s.body.state === state && (state !== 'running' || (await api('/services/wormnews/health')).status === 200)) return s.body
    await sleep(250)
  }
  throw new Error(`the service never reached ${state}: ${JSON.stringify((await api('/api/services/wormnews/status')).body)}\n${(await api('/api/services/wormnews/logs?tail=40')).body.lines?.map(l => l.line ?? l.text ?? JSON.stringify(l)).join('\n')}`)
}

test('gardend knows the service and leaves it off until the owner turns it on through the control plane', async () => {
  const before = await api('/api/services/wormnews/status')
  assert.equal(before.body.configured, true, JSON.stringify(before.body))
  assert.notEqual(before.body.state, 'running')

  await control.call('service_env_set', { serviceId: 'wormnews', name: 'WORMNEWS_PREVIEW_PORT', value: String(previewPort) })
  await control.call('service_env_set', { serviceId: 'wormnews', name: 'WORMNEWS_CF_ACCOUNT_ID', value: 'not-a-real-account' })
  await control.call('service_env_set', { serviceId: 'wormnews', name: 'WORMNEWS_CF_TOKEN_ITEM', value: 'wormnews-test-no-such-item' })
  const settings = await control.call('service_settings', { serviceId: 'wormnews' })
  const text = JSON.stringify(settings)
  assert.ok(text.includes('WORMNEWS_CF_TOKEN_ITEM') && !text.includes('wormnews-test-no-such-item'), 'settings are listed by name, never by value')

  await control.call('service_enable', { serviceId: 'wormnews' })
  await waitFor('running')
})

test('status, through the proxy: the essays, the settings by name, what publishing needs', async () => {
  const { status, body } = await api(`/services/wormnews/g/${GRAPH}/status`)
  assert.equal(status, 200, `${JSON.stringify(body)}\n${JSON.stringify((await api('/api/services/wormnews/logs?tail=30')).body)}`)
  assert.deepEqual(body.essays.map(e => [e.slug, e.state]), [['critique-of-champagne', 'published'], ['prufrock-in-mexico-city', 'published']])
  assert.equal(body.canPublish, true)
  assert.ok(body.settings.some(s => s.name === 'WORMNEWS_CF_TOKEN_ITEM'))
  const other = await api('/services/wormnews/g/some-other-graph/status')
  assert.equal(other.status, 404)
})

test('preview: rendered from the graph with the drafts, served on 127.0.0.1 only', async () => {
  const folders = (await api(`/services/wormnews/g/${GRAPH}/status`)).body.folders
  const draft = await engine.gardend.call('create_document', { graphId: GRAPH, title: 'bees, continued', parentId: folders.drafts })
  await engine.gardend.call('write_document', { graphId: GRAPH, documentId: draft.documentId, tiptapJson: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Bees' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'The hive at the Basilica.' }] }] } })
  const { status, body } = await api(`/services/wormnews/g/${GRAPH}/preview`, { method: 'POST' })
  assert.equal(status, 200, JSON.stringify(body))
  assert.equal(body.url, `http://127.0.0.1:${previewPort}/`)
  assert.deepEqual(body.drafts.map(d => d.slug), ['bees-continued'])
  const home = await (await fetch(body.url)).text()
  assert.match(home, /bees, continued/)
  const page = await fetch(`${body.url}bees-continued/`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /The hive at the Basilica/)
})

test('publish: a dry run changes nothing; a new essay needs the owner to fix its address; then the deploy reads the Keychain', async () => {
  const folders = (await api(`/services/wormnews/g/${GRAPH}/status`)).body.folders
  const fresh = await engine.gardend.call('create_document', { graphId: GRAPH, title: 'Bees', parentId: folders.essays })
  await engine.gardend.call('write_document', { graphId: GRAPH, documentId: fresh.documentId, tiptapJson: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'one' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Buzz.' }] }] } })

  const dry = await api(`/services/wormnews/g/${GRAPH}/publish`, { method: 'POST', body: {} })
  assert.equal(dry.status, 200, JSON.stringify(dry.body))
  assert.equal(dry.body.applied, false)
  assert.deepEqual(dry.body.mint.map(m => m.slug), ['bees'])

  // The service's own token is a member's: it may not write :user:rdf, so it hands the owner the update.
  const refused = await api(`/services/wormnews/g/${GRAPH}/publish`, { method: 'POST', body: { apply: true } })
  assert.equal(refused.status, 409, JSON.stringify(refused.body))
  assert.equal(refused.body.code, 'needs_owner_write')
  assert.match(refused.body.update, /wn:slug "bees"/)

  // The owner (the page holds the owner's key) runs it, and publishes again: now the deploy step runs and reads
  // the Keychain item the settings name, which here does not exist. No token, no upload.
  await engine.gardend.call('sparql_update', { graphId: GRAPH, update: refused.body.update })
  const deploy = await api(`/services/wormnews/g/${GRAPH}/publish`, { method: 'POST', body: { apply: true } })
  assert.equal(deploy.status, 424, JSON.stringify(deploy.body))
  assert.equal(deploy.body.code, 'deploy_keychain')
  assert.match(deploy.body.error, /wormnews-test-no-such-item/)
  const after = (await api(`/services/wormnews/g/${GRAPH}/status`)).body
  assert.equal(after.essays.find(e => e.title === 'Bees').slug, 'bees')
  assert.equal(after.mint.length, 0)
})

test('only an admin reaches the service; a member token is refused at gardend', async () => {
  const member = engine.tokenSecret('member', [GRAPH])
  const refused = await api(`/services/wormnews/g/${GRAPH}/publish`, { method: 'POST', body: { apply: true }, token: member })
  assert.equal(refused.status, 403, JSON.stringify(refused.body))
})

test('chat: gardend lends the tools; a member sees only the read-only ones; status and preview answer', async () => {
  const tools = (await engine.gardend.tools()).map(t => t.name)
  assert.ok(['wormnews_status', 'wormnews_preview', 'wormnews_publish'].every(name => tools.includes(name)), tools.filter(t => t.startsWith('wormnews')).join(','))
  // A member's token for every graph (a token bound to one graph reaches lent tools only as a delegation).
  const member = engine.token('member')
  const memberTools = (await member.tools()).map(t => t.name)
  assert.ok(memberTools.includes('wormnews_status') && memberTools.includes('wormnews_preview'))
  assert.ok(!memberTools.includes('wormnews_publish'), 'publishing is not a member\'s tool')
  const seen = await member.call('wormnews_status', { graph_id: GRAPH })
  assert.equal(seen.essays.filter(e => e.state === 'published').length, 3)
  const previewed = await member.call('wormnews_preview', { graph_id: GRAPH })
  assert.equal(previewed.url, `http://127.0.0.1:${previewPort}/`)
})

test('the Sophia page\'s client: status, preview, and a publish that fixes a new essay\'s address as the owner', async () => {
  const { WormNewsClient, describeUnreachable } = await import('../sophia-page/src/client.ts')
  const client = new WormNewsClient(engine.apiUrl, () => engine.key(), GRAPH)
  const state = await client.serviceState()
  assert.equal(state.state, 'running')
  const folders = (await client.status()).folders
  const fresh = await engine.gardend.call('create_document', { graphId: GRAPH, title: 'Wasps', parentId: folders.essays })
  await engine.gardend.call('write_document', { graphId: GRAPH, documentId: fresh.documentId, tiptapJson: { type: 'doc', content: [{ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'one' }] }, { type: 'paragraph', content: [{ type: 'text', text: 'Sting.' }] }] } })

  const plan = await client.dryRun()
  assert.deepEqual(plan.mint.map(m => m.slug), ['wasps'])
  const steps = []
  // The deploy itself stops at the Keychain (the test's item does not exist); the owner's mint has happened by then.
  await assert.rejects(client.publish(step => steps.push(step)), error => error.code === 'deploy_keychain')
  assert.ok(steps.some(s => s.includes('/wasps/')), steps.join(' / '))
  const after = await client.status()
  assert.equal(after.essays.find(e => e.title === 'Wasps').slug, 'wasps')

  const preview = await client.preview()
  assert.ok(preview.essays.some(e => e.slug === 'wasps'))

  const stranger = new WormNewsClient(engine.apiUrl, () => engine.tokenSecret('member', [GRAPH]), GRAPH)
  const refused = await stranger.status().catch(error => error)
  assert.equal(describeUnreachable(refused).words, 'This key may not reach Worm News: it needs the owner’s key.')
})
