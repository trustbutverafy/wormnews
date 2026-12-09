// A real gardend on a throwaway profile, for the tests (no mocks: every test talks to the engine itself).
//
// WORMNEWS_TEST_GARDEND names the gardend binary (built from gardend main; these tests ran against 193c238). The
// profile is a fresh temporary folder, always passed explicitly, so no test ever reaches a real Sophia home.

import { spawn, execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Gardend, gardendFromProfile } from '../src/gardend.mjs'

export const GARDEND = process.env.WORMNEWS_TEST_GARDEND ?? ''

export function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer()
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Start `gardend serve` on a new profile. `env` adds to its environment (GARDEN_SERVICES_DIR, GARDEN_UI_DIR, ...).
 * Resolves to { gardend (master key client), profile, port, apiUrl, log(), token(grant, graphs), stop() }.
 */
export async function startGardend({ env = {}, prefix = 'wormnews-test-' } = {}) {
  if (!GARDEND || !existsSync(GARDEND)) throw new Error(`set WORMNEWS_TEST_GARDEND to a gardend binary (${GARDEND || 'unset'})`)
  const profile = mkdtempSync(join(tmpdir(), prefix))
  const port = await freePort()
  let log = ''
  const child = spawn(GARDEND, ['serve', '--profile', profile, '--port', String(port)], {
    env: { ...process.env, SOPHIA_HOME: profile, GARDEN_NO_UPDATE_CHECK: '1', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  child.stdout.on('data', chunk => (log += chunk))
  child.stderr.on('data', chunk => (log += chunk))
  let exited = null
  child.on('exit', code => (exited = code))

  const deadline = Date.now() + 90_000
  let gardend
  while (Date.now() < deadline) {
    if (exited !== null) throw new Error(`gardend exited (${exited}) before it was ready:\n${log.slice(-2000)}`)
    try {
      const manifest = JSON.parse(readFileSync(join(profile, 'loopback.json'), 'utf8'))
      if (manifest.port === port && manifest.pid === child.pid) {
        gardend = gardendFromProfile(profile)
        await gardend.rpc('tools/list', {})
        break
      }
    } catch {}
    await sleep(250)
  }
  if (!gardend) {
    child.kill('SIGTERM')
    throw new Error(`gardend did not come up in 90 s:\n${log.slice(-2000)}`)
  }

  return {
    gardend,
    profile,
    port,
    pid: child.pid,
    apiUrl: `http://127.0.0.1:${port}`,
    log: () => log,
    /** The profile's master key (what the owner's page holds). */
    key() {
      return JSON.parse(readFileSync(join(profile, 'selfhost-key.json'), 'utf8')).key
    },
    /** A scoped client token minted by the CLI (`gardend token create`), as a gardend client. */
    token(grant, graphs = []) {
      return new Gardend({ mcpUrl: `http://127.0.0.1:${port}/mcp`, token: this.tokenSecret(grant, graphs) })
    },
    /** The same, as the bare secret (for a raw HTTP request). */
    tokenSecret(grant, graphs = []) {
      const out = execFileSync(GARDEND, ['token', 'create', '--label', `test-${grant}`, '--grant', grant, ...graphs.flatMap(g => ['--graph', g]), '--profile', profile, '--json'], {
        env: { ...process.env, SOPHIA_HOME: profile, GARDEN_NO_UPDATE_CHECK: '1' },
        encoding: 'utf8',
      })
      const parsed = JSON.parse(out)
      const secret = parsed.token ?? parsed.secret ?? parsed.value
      if (!secret) throw new Error(`token create answered no token (keys: ${Object.keys(parsed).join(', ')})`)
      return secret
    },
    async stop({ keepProfile = false } = {}) {
      if (exited === null) {
        child.kill('SIGTERM')
        for (let i = 0; i < 120 && exited === null; i++) await sleep(250)
        if (exited === null) child.kill('SIGKILL')
      }
      if (!keepProfile) rmSync(profile, { recursive: true, force: true })
    },
  }
}

/** The two essays the old site carried, in a folder of their own: what these tests import, whatever the site has since. */
export function firstEssays(repo) {
  const dir = mkdtempSync(join(tmpdir(), 'wormnews-essays-'))
  for (const name of ['critique-of-champagne.md', 'prufrock-in-mexico-city.md']) copyFileSync(join(repo, 'content', 'essays', name), join(dir, name))
  return dir
}

/** The old site's rendering of every essay (frontend/plugins/vite-plugin-worm-content.ts, its virtual:essay-content). */
export async function oldEssayContent(repo) {
  const plugin = (await import(join(repo, 'frontend', 'plugins', 'vite-plugin-worm-content.ts'))).default()
  plugin.configResolved({ root: join(repo, 'frontend'), build: { outDir: 'dist' } })
  const source = plugin.load('\0virtual:essay-content')
  return JSON.parse(source.replace(/^export const essayContent = /, '').replace(/;\s*$/, ''))
}

/** HTML reduced to what a reader sees: entities decoded, whitespace between and around tags dropped, runs of it one space. */
export function normalizeHtml(html) {
  return html
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .replace(/\s*(<[^>]+>)\s*/g, '$1')
    .trim()
}
