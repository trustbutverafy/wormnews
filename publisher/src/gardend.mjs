// A small client for a local gardend's MCP endpoint (JSON-RPC over HTTP POST).
//
// Where gardend is and what credential to use comes from one of:
//   - the environment gardend gives a supervised service (MNEMOSYNE_MCP_URL, MNEMOSYNE_MCP_ACCESS_TOKEN);
//   - a profile folder's loopback.json (what a running `gardend serve` writes: mcpUrl and its key), for the CLI.
// The credential is held in memory only and never printed.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

export class GardendError extends Error {
  constructor(message, { code, data, status } = {}) {
    super(message)
    this.name = 'GardendError'
    this.code = code
    this.data = data
    this.status = status
  }
}

/** The gardend a supervised service was given, from its environment; null when it was given none. */
export function gardendFromServiceEnv(env = process.env) {
  const url = env.MNEMOSYNE_MCP_URL?.trim()
  const token = env.MNEMOSYNE_MCP_ACCESS_TOKEN?.trim()
  if (!url || !token) return null
  return new Gardend({ mcpUrl: url, token })
}

/** The gardend serving a profile folder, from its loopback.json (written while `gardend serve` runs). */
export function gardendFromProfile(profileDir) {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(join(profileDir, 'loopback.json'), 'utf8'))
  } catch (error) {
    throw new GardendError(`no running gardend found for ${profileDir} (no readable loopback.json): ${error.message}`)
  }
  if (!manifest.mcpUrl || !manifest.token) throw new GardendError(`${profileDir}/loopback.json names no mcpUrl or token`)
  return new Gardend({ mcpUrl: manifest.mcpUrl, token: manifest.token })
}

export class Gardend {
  #token
  constructor({ mcpUrl, token, timeoutMs = 60_000 }) {
    this.mcpUrl = mcpUrl
    this.#token = token
    this.timeoutMs = timeoutMs
    this.nextId = 1
  }

  get apiUrl() {
    return this.mcpUrl.replace(/\/mcp\/?$/, '')
  }

  async rpc(method, params = {}) {
    const id = this.nextId++
    let response
    try {
      response = await fetch(this.mcpUrl, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          authorization: `Bearer ${this.#token}`,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
        signal: AbortSignal.timeout(this.timeoutMs),
      })
    } catch (error) {
      throw new GardendError(`gardend did not answer at ${this.mcpUrl}: ${error.message}`, { code: 'unreachable' })
    }
    const text = await response.text()
    let body
    try {
      body = JSON.parse(text.startsWith('event:') || text.startsWith('data:') ? sseData(text) : text)
    } catch {
      throw new GardendError(`gardend answered ${response.status} with something that is not JSON: ${text.slice(0, 200)}`, { status: response.status })
    }
    if (!response.ok && !body?.error) {
      throw new GardendError(`gardend answered ${response.status}: ${body?.error ?? text.slice(0, 200)}`, { status: response.status, code: body?.code })
    }
    if (body.error) {
      throw new GardendError(body.error.message ?? JSON.stringify(body.error), { code: body.error.code, data: body.error.data, status: response.status })
    }
    return body.result
  }

  /** Call a tool; returns its structured content (or its text parsed as JSON, or the text). A tool error throws. */
  async call(name, args = {}) {
    const result = await this.rpc('tools/call', { name, arguments: args })
    const text = (result?.content ?? []).filter(part => part.type === 'text').map(part => part.text).join('\n')
    if (result?.isError) {
      throw new GardendError(`${name}: ${text || 'failed'}`, { code: 'tool_error', data: result.structuredContent })
    }
    if (result?.structuredContent !== undefined) return result.structuredContent
    try {
      return JSON.parse(text)
    } catch {
      return text
    }
  }

  async tools() {
    const result = await this.rpc('tools/list', {})
    return result.tools ?? []
  }
}

function sseData(text) {
  return text
    .split('\n')
    .filter(line => line.startsWith('data:'))
    .map(line => line.slice(5).trim())
    .join('')
}
