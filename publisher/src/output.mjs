// Writing a rendered site to a folder, and serving one on this computer.
//
// The publisher owns its output folders: it marks each with .wormnews-output and refuses to empty a folder that does
// not carry the mark, so a wrong path can never wipe someone's files.

import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, normalize, resolve, sep } from 'node:path'
import { contentSecurityPolicy } from './site.mjs'

const MARK = '.wormnews-output'

export function writeSite(files, dir) {
  dir = resolve(dir)
  if (existsSync(dir)) {
    const entries = readdirSync(dir)
    if (entries.length && !entries.includes(MARK)) {
      throw new Error(`${dir} is not empty and was not written by the publisher (no ${MARK}); refusing to replace it`)
    }
    rmSync(dir, { recursive: true, force: true })
  }
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, MARK), 'Written by the Worm News publisher; emptied and rewritten on every build.\n')
  // wrangler uploads every file of the folder but those named here.
  writeFileSync(join(dir, '.assetsignore'), `${MARK}\n.assetsignore\n`)
  const manifest = []
  for (const [path, file] of [...files.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const target = join(dir, ...path.split('/').filter(Boolean))
    if (!target.startsWith(dir + sep)) throw new Error(`refusing to write outside ${dir}: ${path}`)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, file.body)
    manifest.push({ path, bytes: Buffer.byteLength(file.body), sha256: createHash('sha256').update(file.body).digest('hex') })
  }
  return manifest
}

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
}

/**
 * Serve a written site on 127.0.0.1 the way the Worker serves it: /slug and /slug/ answer slug/index.html, an unknown
 * path answers 404.html with status 404, and every page carries the published Content-Security-Policy.
 * Resolves to { server, url }.
 */
export function serveSite(dir, { port = 0, host = '127.0.0.1' } = {}) {
  dir = resolve(dir)
  const csp = contentSecurityPolicy()
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? '/', 'http://localhost')
    let path = decodeURIComponent(url.pathname)
    const send = (status, file) => {
      const type = TYPES[extname(file)] ?? 'application/octet-stream'
      response.writeHead(status, {
        'content-type': type,
        'content-security-policy': csp,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      })
      response.end(request.method === 'HEAD' ? undefined : readFileSync(file))
    }
    const candidate = file => {
      const full = normalize(join(dir, file))
      return full.startsWith(dir + sep) && existsSync(full) && statSync(full).isFile() ? full : null
    }
    if (path.includes('\0') || path.split('/').some(part => part.startsWith('.') && part.length > 1) || path.includes('/_headers')) {
      return send(404, join(dir, '404.html'))
    }
    if (path.endsWith('/')) path += 'index.html'
    const direct = candidate(path)
    if (direct) return send(200, direct)
    if (!extname(path)) {
      const index = candidate(`${path}/index.html`)
      if (index) {
        response.writeHead(307, { location: `${url.pathname}/` })
        return response.end()
      }
    }
    return send(404, join(dir, '404.html'))
  })
  return new Promise((resolvePromise, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      const address = server.address()
      resolvePromise({ server, url: `http://${host}:${address.port}/` })
    })
  })
}
