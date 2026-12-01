#!/usr/bin/env node
// node publisher/service/build-service.mjs <out-dir>
//
// Assemble the Worm News service as gardend runs it: <out-dir> becomes a `wormnews/` service folder (service.json,
// the publisher's code and site assets, and its one runtime dependency, wrangler, installed beside it). Put that
// folder in a folder of services gardend reads (GARDEN_SERVICES_DIR, or Sophia.app's Contents/Resources/services:
// see install-into-app.sh) and enable it.
//
// <out-dir> must not exist, or be a folder this script wrote before (it carries .wormnews-service).

import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const MARK = '.wormnews-service'
const PUBLISHER = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const out = process.argv[2] && resolve(process.argv[2])
if (!out) {
  console.error('usage: node publisher/service/build-service.mjs <out-dir>')
  process.exit(2)
}
if (existsSync(out)) {
  const entries = readdirSync(out)
  if (entries.length && !entries.includes(MARK)) {
    console.error(`${out} is not empty and was not built by this script (no ${MARK}); refusing to replace it`)
    process.exit(1)
  }
  rmSync(out, { recursive: true, force: true })
}
mkdirSync(out, { recursive: true })
for (const part of ['src', 'site']) cpSync(join(PUBLISHER, part), join(out, part), { recursive: true })
for (const file of ['package.json', 'pnpm-lock.yaml']) cpSync(join(PUBLISHER, file), join(out, file))
cpSync(join(PUBLISHER, 'service', 'service.json'), join(out, 'service.json'))
let revision = 'unknown'
try {
  revision = execFileSync('git', ['-C', PUBLISHER, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim()
  if (execFileSync('git', ['-C', PUBLISHER, 'status', '--porcelain', '--', '.'], { encoding: 'utf8' }).trim()) revision += '+changes'
} catch {}
writeFileSync(join(out, MARK), `Built by publisher/service/build-service.mjs from wormnews ${revision} at ${new Date().toISOString()}.\n`)
// wrangler only (no dev dependencies), as a plain node_modules tree that survives being copied.
execFileSync('pnpm', ['install', '--prod', '--frozen-lockfile', '--config.node-linker=hoisted', '--ignore-workspace', '--reporter=silent'], { cwd: out, stdio: 'inherit' })
// What `wrangler deploy` of static assets never runs: workerd's second copy of its binary (its loader takes the
// platform package's) and sharp (local image work). 350 MB becomes about 200; the deploy is checked below.
rmSync(join(out, 'node_modules', 'workerd', 'bin', 'workerd'), { force: true })
for (const dir of ['sharp', '@img']) rmSync(join(out, 'node_modules', dir), { recursive: true, force: true })
execFileSync(process.execPath, [join(out, 'node_modules', 'wrangler', 'bin', 'wrangler.js'), '--version'], { cwd: out, stdio: 'ignore', env: { ...process.env, WRANGLER_SEND_METRICS: 'false' } })
console.log(`built the wormnews service (wormnews ${revision}) in ${out}`)
