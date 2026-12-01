// The publisher's operations, shared by the CLI (cli.mjs) and the Sophia service (service.mjs):
//
//   status   what the graph holds: essays published and drafts, what a publish would mint;
//   preview  the site as a publish would make it, plus the drafts, written to a folder (served on this Mac only);
//   publish  mint what is missing (one SPARQL update), render, deploy with wrangler.
//
// Nothing leaves the computer except in `publish` with `apply`, and then only the rendered published pages.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEPLOY_DEFAULTS, deploySite } from './deploy.mjs'
import { GardendError } from './gardend.mjs'
import { planMint, readSite } from './model.mjs'
import { writeSite } from './output.mjs'
import { renderSite } from './site.mjs'

export class NeedsOwnerWrite extends Error {
  constructor(plan, cause) {
    super(`publishing needs ${plan.mint.length === 1 ? 'an address' : 'addresses'} fixed first (${plan.mint.map(m => `"${m.title}" at /${m.slug}/`).join(', ')}), and this caller may not write them: ${cause?.message ?? 'no write access'}`)
    this.name = 'NeedsOwnerWrite'
    this.code = 'needs_owner_write'
    this.plan = plan
  }
}

/** The settings, by environment name. Values that are secrets are never among them: the token is a Keychain item's name. */
export const SETTINGS = Object.freeze({
  WORMNEWS_GRAPH: { key: 'graphId', default: 'wormnews', what: 'the graph the site is read from' },
  WORMNEWS_WORKER: { key: 'worker', default: DEPLOY_DEFAULTS.worker, what: 'the Cloudflare Worker the site deploys to' },
  WORMNEWS_CF_ACCOUNT_ID: { key: 'accountId', default: null, what: 'the Cloudflare account id' },
  WORMNEWS_CF_TOKEN_ITEM: { key: 'keychainItem', default: DEPLOY_DEFAULTS.keychainItem, what: 'the macOS Keychain item holding the Cloudflare API token (its name, not its value)' },
  WORMNEWS_CF_TOKEN_ACCOUNT: { key: 'keychainAccount', default: null, what: 'the Keychain item\'s account (default: this user)' },
  WORMNEWS_WRANGLER: { key: 'wrangler', default: null, what: 'a wrangler to use instead of the one beside the publisher' },
  WORMNEWS_PREVIEW_PORT: { key: 'previewPort', default: '4326', what: 'the port the preview is served on (127.0.0.1 only)' },
  WORMNEWS_CUSTOM_DOMAINS: { key: 'customDomains', default: '', what: 'custom domains for the Worker, comma-separated (wormnews.net once its zone is on the account)' },
})

export function readSettings(env = process.env) {
  const settings = {}
  for (const [name, spec] of Object.entries(SETTINGS)) {
    const value = env[name]?.trim()
    settings[spec.key] = value || spec.default
  }
  settings.keychainAccount ??= env.USER || null
  settings.previewPort = Number(settings.previewPort) || 4326
  settings.customDomains = String(settings.customDomains ?? '').split(',').map(d => d.trim()).filter(Boolean)
  return settings
}

/** The settings with their names, for a status: every value here is safe to show. */
export function describeSettings(settings) {
  return Object.entries(SETTINGS).map(([name, spec]) => ({ name, value: settings[spec.key] ?? null, what: spec.what }))
}

function summary(model, plan) {
  const minting = new Map(plan.mint.map(m => [m.id, m]))
  return {
    graphId: model.graphId,
    site: model.site,
    folders: model.folders,
    essays: model.essays
      .map(essay => ({
        id: essay.id,
        title: essay.title,
        description: essay.description,
        state: essay.state,
        slug: essay.slug ?? minting.get(essay.id)?.slug ?? null,
        publishedAt: essay.publishedAt ?? minting.get(essay.id)?.publishedAt ?? null,
        new: minting.has(essay.id),
        updatedAt: essay.updatedAt,
      }))
      .sort((a, b) => (a.state === b.state ? String(b.publishedAt ?? '').localeCompare(String(a.publishedAt ?? '')) : a.state === 'published' ? -1 : 1)),
    mint: plan.mint,
  }
}

export async function status(gardend, settings) {
  const model = await readSite(gardend, settings.graphId, { bodies: 'none' })
  const plan = planMint(model)
  return summary(model, plan)
}

/** Render the preview (published essays and drafts) into `dir`. */
export async function buildPreview(gardend, settings, dir) {
  const model = await readSite(gardend, settings.graphId)
  const site = renderSite(model, { mode: 'preview' })
  const manifest = writeSite(site.files, dir)
  return { essays: site.essays, drafts: site.drafts, files: manifest.length }
}

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

export function lastPublish(workDir) {
  return existsSync(join(workDir, 'last-publish.json')) ? readJson(join(workDir, 'last-publish.json')) : null
}

/**
 * Publish. Without `apply` it changes nothing: it reports what would be minted and renders the pages to
 * `<workDir>/site` (so they can be looked at), and with `deployDryRun` also has wrangler check them.
 * With `apply` it writes the minted facts through `writer` (the gardend client allowed to update :user:rdf; a
 * refusal there is NeedsOwnerWrite, carrying the update for the owner to run), reads the graph again, renders and
 * deploys.
 */
export async function publish(gardend, settings, { workDir, apply = false, writer = gardend, deployDryRun = false, log = () => {} }) {
  mkdirSync(workDir, { recursive: true })
  let model = await readSite(gardend, settings.graphId)
  const plan = planMint(model)
  if (plan.update && apply) {
    log(`minting ${plan.mint.map(m => `/${m.slug}/ ${m.publishedAt}`).join(', ')}`)
    try {
      await writer.call('sparql_update', { graphId: settings.graphId, update: plan.update })
    } catch (error) {
      if (error instanceof GardendError) throw new NeedsOwnerWrite(plan, error)
      throw error
    }
    model = await readSite(gardend, settings.graphId)
    const again = planMint(model)
    if (again.update) throw new Error(`the minted facts did not read back for ${again.mint.map(m => `"${m.title}"`).join(', ')}`)
  }
  const forRender = apply || !plan.update ? model : withPlanned(model, plan)
  const site = renderSite(forRender, { mode: 'publish' })
  const siteDir = join(workDir, 'site')
  const manifest = writeSite(site.files, siteDir)
  log(`rendered ${manifest.length} files for ${site.essays.length} essays`)
  const result = {
    applied: apply,
    essays: site.essays,
    mint: plan.mint,
    files: manifest.length,
    siteDir,
    deploy: null,
  }
  if (apply || deployDryRun) {
    const deployed = await deploySite({
      siteDir,
      workDir: join(workDir, 'deploy'),
      worker: settings.worker,
      accountId: settings.accountId,
      keychainItem: settings.keychainItem,
      keychainAccount: settings.keychainAccount,
      wrangler: settings.wrangler,
      customDomains: settings.customDomains,
      dryRun: !apply,
    })
    result.deploy = { url: deployed.url, versionId: deployed.versionId, dryRun: deployed.dryRun }
    log(apply ? `deployed ${deployed.url ?? settings.worker} (version ${deployed.versionId ?? 'unknown'})` : 'wrangler checked the deploy (dry run)')
  }
  if (apply) {
    const record = { at: new Date().toISOString(), worker: settings.worker, url: result.deploy?.url ?? null, versionId: result.deploy?.versionId ?? null, essays: site.essays, manifest }
    writeFileSync(join(workDir, 'last-publish.json'), `${JSON.stringify(record, null, 2)}\n`)
  }
  return result
}

/** The model as it would read once the plan is minted (for a dry run's rendering only; nothing is written). */
function withPlanned(model, plan) {
  const planned = new Map(plan.mint.map(m => [m.id, m]))
  return {
    ...model,
    essays: model.essays.map(essay => {
      const m = planned.get(essay.id)
      return m ? { ...essay, slug: m.slug, publishedAt: m.publishedAt } : essay
    }),
  }
}
