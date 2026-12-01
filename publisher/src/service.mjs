// The Worm News service: the publisher as a service gardend supervises inside Sophia (service/service.json).
//
// gardend starts it with a private loopback PORT, its DATA_DIR, a member-scope MCP token of its own and a
// per-process secret, and proxies /services/wormnews/... to it (graph-scoped paths /g/<graph>/... carry the graph
// and the caller's role as headers gardend mints). The Sophia page (/wormnews) and chat (the lent wormnews_* tools)
// reach it only through gardend.
//
//   GET  /health                 gardend's health check
//   GET  /g/<graph>/status       essays (published, new, drafts), the settings by name, the last publish, the preview
//   POST /g/<graph>/preview      render the preview (drafts included) and serve it on 127.0.0.1:<preview port>
//   POST /g/<graph>/publish      {"apply": true} mints, renders and deploys; without it, a dry run. Owners only.
//                                If something must be minted and this service may not write it, 409
//                                needs_owner_write with the update for the owner to run (the page does), then retry.
//   POST /mcp                    the tools gardend lends to chat: wormnews_status, wormnews_preview (read-only),
//                                wormnews_publish (an owner's tool; gardend lets only admins call it)
//
// Settings are environment variables (WORMNEWS_*, see publish.mjs), set with gardend's service settings
// (`gardend service env set NAME --service wormnews`, or service_env_set on /control/mcp). The Cloudflare token
// itself is never a setting: WORMNEWS_CF_TOKEN_ITEM names the Keychain item it is read from at deploy time.

import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { DeployError } from './deploy.mjs'
import { gardendFromServiceEnv } from './gardend.mjs'
import { ModelRefusal } from './model.mjs'
import { serveSite } from './output.mjs'
import { buildPreview, describeSettings, lastPublish, NeedsOwnerWrite, publish, readSettings, status } from './publish.mjs'
import { RenderRefusal } from './tiptap-html.mjs'

const NEEDS_OWNER = 78

const gardend = gardendFromServiceEnv()
if (!gardend) {
  console.log('needs-owner: Worm News runs inside Sophia (gardend gives it MNEMOSYNE_MCP_URL and a token); start it with `gardend service enable wormnews`')
  process.exit(NEEDS_OWNER)
}
const settings = readSettings()
const dataDir = process.env.DATA_DIR?.trim() || join(process.cwd(), 'data')
const secret = process.env.MNEMOSYNE_INTERNAL_SERVICE_SECRET?.trim() || null
const host = process.env.GARDEN_SERVICE_HOST?.trim() || '127.0.0.1'
const port = Number(process.env.PORT) || 0
mkdirSync(dataDir, { recursive: true })

const log = line => console.log(`wormnews: ${line}`)
let preview = null // { server, url, builtAt, essays, drafts }
let busy = null

class HttpError extends Error {
  constructor(status, code, message, extra = {}) {
    super(message)
    this.status = status
    this.code = code
    this.extra = extra
  }
}

function asHttpError(error) {
  if (error instanceof HttpError) return error
  if (error instanceof NeedsOwnerWrite) return new HttpError(409, 'needs_owner_write', error.message, { mint: error.plan.mint, update: error.plan.update })
  if (error instanceof RenderRefusal || error instanceof ModelRefusal) return new HttpError(422, 'cannot_render', error.message)
  if (error instanceof DeployError) return new HttpError(error.code === 'needs_setting' || error.code === 'keychain' ? 424 : 502, `deploy_${error.code ?? 'failed'}`, error.message)
  return new HttpError(500, 'failed', error.message ?? String(error))
}

/** One publish or preview at a time. */
async function exclusive(what, run) {
  if (busy) throw new HttpError(409, 'busy', `a ${busy} is already running; try again when it ends`)
  busy = what
  try {
    return await run()
  } finally {
    busy = null
  }
}

async function doStatus() {
  const s = await status(gardend, settings)
  const missing = settings.accountId ? [] : ['WORMNEWS_CF_ACCOUNT_ID']
  return {
    ...s,
    settings: describeSettings(settings),
    canPublish: missing.length === 0,
    missingSettings: missing,
    lastPublish: summarizePublish(lastPublish(join(dataDir, 'publish'))),
    preview: preview ? { url: preview.url, builtAt: preview.builtAt } : null,
    busy,
  }
}

function summarizePublish(record) {
  return record ? { at: record.at, url: record.url, versionId: record.versionId, worker: record.worker, essays: record.essays } : null
}

async function doPreview() {
  return exclusive('preview', async () => {
    const dir = join(dataDir, 'preview')
    const built = await buildPreview(gardend, settings, dir)
    if (!preview) {
      const { server, url } = await serveSite(dir, { port: settings.previewPort }).catch(error => {
        throw new HttpError(503, 'preview_port', `the preview could not listen on 127.0.0.1:${settings.previewPort}: ${error.message} (WORMNEWS_PREVIEW_PORT names another)`)
      })
      preview = { server, url }
    }
    preview.builtAt = new Date().toISOString()
    log(`preview: ${built.essays.length} published, ${built.drafts.length} drafts at ${preview.url}`)
    return { url: preview.url, builtAt: preview.builtAt, essays: built.essays, drafts: built.drafts }
  })
}

async function doPublish({ apply }) {
  return exclusive('publish', async () => {
    const result = await publish(gardend, settings, { workDir: join(dataDir, 'publish'), apply, log })
    return {
      applied: result.applied,
      essays: result.essays,
      mint: result.mint,
      files: result.files,
      deploy: result.deploy,
      lastPublish: summarizePublish(lastPublish(join(dataDir, 'publish'))),
    }
  })
}

// ---- The lent MCP tools ----

const TOOLS = [
  {
    name: 'wormnews_status',
    description: 'What is on wormnews.net and what is not: the essays published (folder Essays), new ones a publish would give an address, the drafts (folder Drafts), and the last publish.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'Worm News status' },
  },
  {
    name: 'wormnews_preview',
    description: 'Render Worm News as a publish would, with the drafts added and marked, and serve it on this computer only (a 127.0.0.1 address). Nothing leaves the computer and the graph is not changed.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'Preview Worm News' },
  },
  {
    name: 'wormnews_publish',
    description: 'Publish wormnews.net: give each new essay in Essays its address and date, render the site and deploy it to Cloudflare. With apply false (the default) it only says what would happen. Publish only when the owner has asked to.',
    inputSchema: { type: 'object', properties: { apply: { type: 'boolean', description: 'true publishes; false (default) is a dry run' } }, additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true, title: 'Publish Worm News' },
  },
]

function toolText(value) {
  return { content: [{ type: 'text', text: JSON.stringify(value, null, 2) }], structuredContent: value }
}

async function mcp(message, headers) {
  const reply = result => ({ jsonrpc: '2.0', id: message.id ?? null, result })
  const fail = (code, text, data) => ({ jsonrpc: '2.0', id: message.id ?? null, error: { code, message: text, ...(data ? { data } : {}) } })
  switch (message.method) {
    case 'initialize':
      return reply({ protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'wormnews', version: '0.1.0' } })
    case 'notifications/initialized':
      return null
    case 'tools/list':
      return reply({ tools: TOOLS })
    case 'tools/call': {
      const { name, arguments: args = {} } = message.params ?? {}
      try {
        if (name === 'wormnews_status') return reply(toolText(await doStatus()))
        if (name === 'wormnews_preview') return reply(toolText(await doPreview()))
        if (name === 'wormnews_publish') {
          if (args.apply && headers['x-sophia-caller-role'] !== 'owner') return fail(-32003, 'only the owner publishes Worm News')
          return reply(toolText(await doPublish({ apply: Boolean(args.apply) })))
        }
        return fail(-32601, `no tool ${name}`)
      } catch (error) {
        const http = asHttpError(error)
        const hint = http.code === 'needs_owner_write' ? ' Open Worm News in Sophia and press Publish once: the page gives the new essay its address as the owner.' : ''
        return reply({ isError: true, content: [{ type: 'text', text: `${http.message}${hint}` }], structuredContent: { code: http.code, ...http.extra } })
      }
    }
    default:
      return message.id === undefined ? null : fail(-32601, `no method ${message.method}`)
  }
}

// ---- HTTP ----

async function readJson(request) {
  let text = ''
  for await (const chunk of request) {
    text += chunk
    if (text.length > 1_000_000) throw new HttpError(413, 'too_large', 'the request is too large')
  }
  if (!text.trim()) return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'bad_json', 'the request body is not JSON')
  }
}

function send(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  response.end(JSON.stringify(body))
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url ?? '/', 'http://service')
  try {
    if (url.pathname === '/health') return send(response, 200, { ok: true, service: 'wormnews' })
    // gardend is the only client: it sends the per-process secret with every request it proxies.
    if (secret && request.headers['x-internal-service'] !== secret) throw new HttpError(403, 'forbidden', 'only gardend may call this service')
    const graph = request.headers['x-graph-id']
    if (graph && graph !== settings.graphId) throw new HttpError(404, 'other_graph', `Worm News publishes the graph "${settings.graphId}", not "${graph}"`)
    const role = request.headers['x-sophia-caller-role']

    if (url.pathname === '/mcp' && request.method === 'POST') {
      const message = await readJson(request)
      const answer = Array.isArray(message) ? (await Promise.all(message.map(m => mcp(m, request.headers)))).filter(Boolean) : await mcp(message, request.headers)
      if (!answer || (Array.isArray(answer) && !answer.length)) {
        response.writeHead(202)
        return response.end()
      }
      return send(response, 200, answer)
    }
    if (url.pathname === '/status' && request.method === 'GET') return send(response, 200, await doStatus())
    if (url.pathname === '/preview' && request.method === 'POST') return send(response, 200, await doPreview())
    if (url.pathname === '/publish' && request.method === 'POST') {
      const body = await readJson(request)
      if (role !== 'owner') throw new HttpError(403, 'owner_only', 'only the owner publishes Worm News')
      return send(response, 200, await doPublish({ apply: body.apply === true }))
    }
    throw new HttpError(404, 'not_found', `no ${request.method} ${url.pathname}`)
  } catch (error) {
    const http = asHttpError(error)
    if (http.status >= 500) log(`${request.method} ${url.pathname}: ${http.message}`)
    return send(response, http.status, { ok: false, code: http.code, error: http.message, ...http.extra })
  }
})

server.listen(port, host, () => {
  log(`listening on ${host}:${server.address().port}; graph ${settings.graphId}, worker ${settings.worker}${settings.accountId ? '' : '; publish needs WORMNEWS_CF_ACCOUNT_ID'}`)
})

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    preview?.server.close()
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 3000).unref()
  })
}
