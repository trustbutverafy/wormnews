#!/usr/bin/env node
// wormnews: publish wormnews.net from the `wormnews` graph in a local gardend.
//
//   wormnews status                          what is published, what is a draft, what a publish would mint
//   wormnews import [--apply] [--into Drafts] the Markdown essays (content/essays) into the graph, once
//   wormnews preview [--port 4326]           the site and its drafts, served on 127.0.0.1 until Ctrl-C
//   wormnews build [--out dir] [--preview]   write the site to a folder
//   wormnews publish [--apply] [--check]     without --apply: what would happen (renders, changes nothing);
//                                            --check also has wrangler check the deploy; --apply mints and deploys
//
// Which gardend: --profile <dir> (a profile a `gardend serve` is running: its loopback.json), else the profile in
// SOPHIA_HOME, else the service environment (MNEMOSYNE_MCP_URL and MNEMOSYNE_MCP_ACCESS_TOKEN).
// Settings come from the environment (WORMNEWS_*; `wormnews status` lists them). The Cloudflare token is read from
// the Keychain at deploy time and is never printed.

import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gardendFromProfile, gardendFromServiceEnv } from './gardend.mjs'
import { importEssays } from './importer.mjs'
import { serveSite, writeSite } from './output.mjs'
import { buildPreview, describeSettings, publish, readSettings, status } from './publish.mjs'
import { readSite } from './model.mjs'
import { renderSite } from './site.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..')

function parseArgs(argv) {
  const [command, ...rest] = argv
  const flags = {}
  for (let i = 0; i < rest.length; i++) {
    const arg = rest[i]
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`)
    const name = arg.slice(2)
    if (['apply', 'check', 'preview', 'json'].includes(name)) flags[name] = true
    else flags[name] = rest[++i]
  }
  return { command, flags }
}

function connect(flags) {
  const profile = flags.profile ?? process.env.SOPHIA_HOME
  if (profile) return gardendFromProfile(resolve(profile.replace(/^~(?=\/)/, process.env.HOME)))
  const service = gardendFromServiceEnv()
  if (service) return service
  throw new Error('which gardend? pass --profile <dir> (a profile `gardend serve` is running), or set SOPHIA_HOME')
}

const print = (flags, value, text) => console.log(flags.json ? JSON.stringify(value, null, 2) : text)

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2))
  const settings = readSettings()
  if (flags.graph) settings.graphId = flags.graph
  switch (command) {
    case 'status': {
      const gardend = connect(flags)
      const s = await status(gardend, settings)
      const lines = [
        `graph ${s.graphId}: ${s.folders.essays ? 'Essays' : 'no Essays folder'}, ${s.folders.drafts ? 'Drafts' : 'no Drafts folder'}`,
        ...s.essays.map(e => `  ${e.state === 'published' ? (e.new ? 'new      ' : 'published') : 'draft    '}  ${e.slug ? `/${e.slug}/` : '-'}  ${e.publishedAt ?? ''}  ${e.title}`),
        s.mint.length ? `a publish would mint: ${s.mint.map(m => `/${m.slug}/ (${m.publishedAt})`).join(', ')}` : 'nothing to mint',
        'settings:',
        ...describeSettings(settings).map(({ name, value }) => `  ${name}=${value ?? ''}`),
      ]
      return print(flags, { ...s, settings: describeSettings(settings) }, lines.join('\n'))
    }
    case 'import': {
      const gardend = connect(flags)
      const result = await importEssays(gardend, {
        graphId: settings.graphId,
        contentDir: resolve(flags.content ?? join(REPO, 'content', 'essays')),
        apply: Boolean(flags.apply),
        into: flags.into ?? 'Essays',
      })
      return print(flags, result, `${result.applied ? 'done' : 'dry run (pass --apply to do it)'}:\n${result.actions.map(a => `  ${a}`).join('\n')}`)
    }
    case 'build': {
      const gardend = connect(flags)
      const model = await readSite(gardend, settings.graphId)
      const site = renderSite(model, { mode: flags.preview ? 'preview' : 'publish' })
      const out = resolve(flags.out ?? join(REPO, 'publisher', 'out', flags.preview ? 'preview' : 'site'))
      const manifest = writeSite(site.files, out)
      return print(flags, { out, files: manifest }, `wrote ${manifest.length} files to ${out}`)
    }
    case 'preview': {
      const gardend = connect(flags)
      const out = resolve(flags.out ?? join(REPO, 'publisher', 'out', 'preview'))
      const built = await buildPreview(gardend, settings, out)
      const { url } = await serveSite(out, { port: Number(flags.port ?? settings.previewPort) })
      console.log(`preview of ${built.essays.length} published essays and ${built.drafts.length} drafts: ${url}  (Ctrl-C to stop)`)
      return new Promise(() => {})
    }
    case 'publish': {
      const gardend = connect(flags)
      const workDir = resolve(flags.work ?? join(REPO, 'publisher', 'out', 'publish'))
      const result = await publish(gardend, settings, { workDir, apply: Boolean(flags.apply), deployDryRun: Boolean(flags.check), log: line => console.error(`publish: ${line}`) })
      const lines = [
        result.applied ? `published ${result.essays.length} essays` : `dry run: nothing was written or deployed (pass --apply to publish)`,
        ...result.essays.map(e => `  /${e.slug}/  ${e.publishedAt}  ${e.title}`),
        ...(result.mint.length ? [`${result.applied ? 'minted' : 'would mint'}: ${result.mint.map(m => `/${m.slug}/ ${m.publishedAt}`).join(', ')}`] : []),
        `pages: ${result.siteDir}`,
        ...(result.deploy ? [result.deploy.dryRun ? 'wrangler: the deploy checks out (dry run)' : `live: ${result.deploy.url ?? '(see the Cloudflare dashboard)'} (version ${result.deploy.versionId ?? '?'})`] : []),
      ]
      return print(flags, result, lines.join('\n'))
    }
    default:
      console.log(readFileHead())
      process.exitCode = command ? 2 : 0
  }
}

function readFileHead() {
  return `wormnews status | import [--apply] | preview [--port n] | build [--out dir] [--preview] | publish [--apply] [--check]
  [--profile <dir>] [--graph <id>] [--json]`
}

main().catch(error => {
  console.error(`wormnews: ${error.message}`)
  process.exitCode = 1
})
