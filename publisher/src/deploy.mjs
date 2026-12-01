// Deploying a written site as the Cloudflare Worker `wormnews` (static assets, no script), with wrangler.
//
// The Cloudflare API token is read from the macOS Keychain at the moment of the deploy (the item's NAME is a
// setting, its value never is), handed to wrangler in its environment only, and never written, logged or returned.

import { execFile, spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export class DeployError extends Error {
  constructor(message, { code, output } = {}) {
    super(message)
    this.name = 'DeployError'
    this.code = code
    this.output = output
  }
}

export const DEPLOY_DEFAULTS = Object.freeze({
  worker: 'wormnews',
  compatibilityDate: '2026-11-01',
  keychainItem: 'cloudflare-api-token',
})

/** Read a generic password from the login Keychain. Resolves to the secret; it is never printed. */
export function keychainSecret({ item, account, timeoutMs = 20_000 }) {
  if (!item) return Promise.reject(new DeployError('no Keychain item named for the Cloudflare token', { code: 'needs_setting' }))
  const args = ['find-generic-password', '-s', item, ...(account ? ['-a', account] : []), '-w']
  return new Promise((resolvePromise, reject) => {
    execFile('/usr/bin/security', args, { timeout: timeoutMs }, (error, stdout) => {
      if (error) {
        const why = error.killed ? 'the Keychain did not answer in time (is it locked, or waiting for a prompt?)' : `the Keychain has no item "${item}"${account ? ` for account "${account}"` : ''}`
        return reject(new DeployError(`could not read the Cloudflare token: ${why}`, { code: 'keychain' }))
      }
      const secret = stdout.replace(/\r?\n$/, '')
      if (!secret) return reject(new DeployError(`the Keychain item "${item}" is empty`, { code: 'keychain' }))
      resolvePromise(secret)
    })
  })
}

/** Where wrangler is: a setting, else the copy installed beside the publisher. */
export function wranglerBin(setting) {
  if (setting) return resolve(setting)
  const require = createRequire(import.meta.url)
  try {
    return join(dirname(require.resolve('wrangler/package.json')), 'bin', 'wrangler.js')
  } catch {
    throw new DeployError('wrangler is not installed beside the publisher (pnpm install in publisher/), and WORMNEWS_WRANGLER names none', { code: 'needs_setting' })
  }
}

/**
 * The Worker's configuration: static assets only, today's addresses, a real 404, and the custom domains the
 * settings name (none until the wormnews.net zone exists on the account).
 */
export function wranglerConfig({ worker, siteDir, compatibilityDate, customDomains = [] }) {
  return {
    name: worker,
    compatibility_date: compatibilityDate,
    workers_dev: true,
    ...(customDomains.length ? { routes: customDomains.map(pattern => ({ pattern, custom_domain: true })) } : {}),
    assets: {
      directory: siteDir,
      html_handling: 'auto-trailing-slash',
      not_found_handling: '404-page',
    },
  }
}

function redact(text, secret) {
  return secret ? text.split(secret).join('[redacted]') : text
}

/**
 * Deploy `siteDir` as the Worker. `workDir` holds the generated wrangler.jsonc and wrangler's own logs.
 * With `dryRun`, wrangler checks the configuration and the assets without uploading (and no token is read).
 * Resolves to { url, versionId, output } (output with any secret removed).
 */
export async function deploySite({
  siteDir,
  workDir,
  worker = DEPLOY_DEFAULTS.worker,
  accountId,
  keychainItem = DEPLOY_DEFAULTS.keychainItem,
  keychainAccount,
  wrangler,
  compatibilityDate = DEPLOY_DEFAULTS.compatibilityDate,
  customDomains = [],
  dryRun = false,
  timeoutMs = 300_000,
}) {
  if (!dryRun && !accountId) throw new DeployError('no Cloudflare account id (WORMNEWS_CF_ACCOUNT_ID)', { code: 'needs_setting' })
  mkdirSync(workDir, { recursive: true })
  const configPath = join(workDir, 'wrangler.jsonc')
  writeFileSync(configPath, `${JSON.stringify(wranglerConfig({ worker, siteDir: resolve(siteDir), compatibilityDate, customDomains }), null, 2)}\n`)
  const bin = wranglerBin(wrangler)
  const token = dryRun ? null : await keychainSecret({ item: keychainItem, account: keychainAccount })
  const env = {
    PATH: process.env.PATH ?? '/usr/bin:/bin',
    HOME: process.env.HOME ?? workDir,
    TMPDIR: process.env.TMPDIR ?? '/tmp',
    WRANGLER_SEND_METRICS: 'false',
    WRANGLER_LOG_PATH: join(workDir, 'wrangler-logs'),
    CI: '1',
    ...(accountId ? { CLOUDFLARE_ACCOUNT_ID: accountId } : {}),
    ...(token ? { CLOUDFLARE_API_TOKEN: token } : {}),
  }
  const args = [bin, 'deploy', '--config', configPath, ...(dryRun ? ['--dry-run'] : [])]
  const output = await new Promise((resolvePromise, reject) => {
    const child = spawn(process.execPath, args, { cwd: workDir, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let text = ''
    child.stdout.on('data', chunk => (text += chunk))
    child.stderr.on('data', chunk => (text += chunk))
    const timer = setTimeout(() => child.kill('SIGTERM'), timeoutMs)
    child.on('error', error => {
      clearTimeout(timer)
      reject(new DeployError(`wrangler did not start: ${error.message}`, { code: 'wrangler' }))
    })
    child.on('close', code => {
      clearTimeout(timer)
      const clean = redact(text.replace(/\u001b\[[0-9;]*m/g, ''), token)
      if (code === 0) resolvePromise(clean)
      else reject(new DeployError(`wrangler deploy failed (exit ${code}): ${lastLines(clean)}`, { code: 'wrangler', output: clean }))
    })
  })
  const url = output.match(/https:\/\/[a-z0-9.-]+\.workers\.dev/i)?.[0] ?? null
  const versionId = output.match(/Current Version ID:\s*([0-9a-f-]{36})/i)?.[1] ?? null
  return { url, versionId, output, dryRun }
}

function lastLines(text, n = 6) {
  return text.trim().split('\n').filter(Boolean).slice(-n).join(' | ').slice(0, 800)
}
