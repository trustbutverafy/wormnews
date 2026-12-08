// node test/browser-check.mjs <new-site-url> <out-dir> [<old-site-url>]
//
// A real headless Chrome over CDP (its own profile; no extensions). For the home page and each essay of the new
// site, at 1440 and 390 px: the console stays clean (CSP refusals included), there is no horizontal scroll, the
// page carries no script and no canvas, and every section is there to read. With <old-site-url> (the Lit site) it
// also compares, essay by essay, the text a reader sees, and screenshots both for a side-by-side look. Exits 1 if a
// check fails.

import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [base, out, oldBase] = process.argv.slice(2)
if (!base || !out) {
  console.error('usage: node test/browser-check.mjs <new-site-url> <out-dir> [<old-site-url>]')
  process.exit(2)
}
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = 9400 + Math.floor(Math.random() * 400)
const profileDir = join(out, '.chrome-profile')
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--disable-extensions', '--mute-audio', '--enable-unsafe-swiftshader', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}

let ws
let id = 0
const pending = new Map()
let logs = []
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id
  pending.set(i, m => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
  ws.send(JSON.stringify({ id: i, method, params }))
})
const evaluate = async expression => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
  if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value
}

async function open(url, width, { reducedMotion = false } = {}) {
  await cdp('Emulation.setDeviceMetricsOverride', { width, height: width < 600 ? 844 : 900, deviceScaleFactor: width < 600 ? 3 : 2, mobile: width < 600 })
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reducedMotion ? 'reduce' : 'no-preference' }] })
  logs = []
  await cdp('Page.navigate', { url })
  for (let i = 0; i < 80; i++) {
    await sleep(100)
    if ((await evaluate('document.readyState')) === 'complete') break
  }
  await evaluate('document.fonts.ready.then(() => true)')
  await sleep(1600) // the page's own fade-in and title animation
}

async function shot(name) {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(out, `${name}.png`), Buffer.from(data, 'base64'))
}

/** What a reader sees of an essay: the visible text of its article, whitespace collapsed. Works in either site. */
const ARTICLE_TEXT = `(() => {
  const deep = (root, sel) => { const found = root.querySelector(sel); if (found) return found; for (const el of root.querySelectorAll('*')) { if (el.shadowRoot) { const f = deep(el.shadowRoot, sel); if (f) return f } } return null }
  const article = deep(document, 'article')
  if (!article) return null
  const parts = [...article.querySelectorAll('h1, .section-numeral, .section-title, p:not(.essay-deck)')]
    .map(el => (el.textContent || '').replace(/\\s+/g, ' ').trim())
  return parts.join(' | ')
})()`

try {
  let target
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(200)
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page') } catch {}
  }
  ws = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise(r => (ws.onopen = r))
  ws.onmessage = e => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method === 'Runtime.consoleAPICalled') logs.push(`console.${m.params.type}: ${m.params.args.map(a => a.value ?? a.description).join(' ')}`)
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`)
    if (m.method === 'Log.entryAdded') logs.push(`log.${m.params.entry.level}: ${m.params.entry.text} ${m.params.entry.url ?? ''}`)
  }
  await cdp('Page.enable')
  await cdp('Runtime.enable')
  await cdp('Log.enable')

  await open(base, 1440)
  const essays = await evaluate(`[...document.querySelectorAll('.index a.entry-link')].map(a => ({ href: a.getAttribute('href'), title: a.querySelector('.entry-title').textContent.trim() }))`)
  check(essays.length > 0, `the front page lists ${essays.length} essays: ${essays.map(e => e.title).join('; ')}`)
  const pages = [{ name: 'home', path: '/' }, ...essays.map(e => ({ name: e.href.replace(/\//g, ''), path: e.href }))]

  for (const page of pages) {
    for (const width of [1440, 390]) {
      await open(new URL(page.path, base).href, width)
      const errors = logs.filter(l => /error|exception|refused|violat/i.test(l))
      check(errors.length === 0, `${page.name} @${width}: console clean${errors.length ? `: ${errors.join(' / ')}` : ''}`)
      const overflow = await evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth')
      check(overflow <= 0, `${page.name} @${width}: no horizontal scroll (${overflow})`)
      const plain = await evaluate(`document.querySelectorAll('script, canvas').length`)
      check(plain === 0, `${page.name} @${width}: no script and no canvas (${plain})`)
      await shot(`new-${page.name}-${width}`)
      if (page.path !== '/') {
        const hidden = await evaluate(`[...document.querySelectorAll('.essay-section')].filter(s => getComputedStyle(s).opacity !== '1' || s.getBoundingClientRect().height === 0).length`)
        check(hidden === 0, `${page.name} @${width}: every section is there to read (${hidden} hidden)`)
        await evaluate('window.scrollTo(0, document.body.scrollHeight)')
        await sleep(300)
        await shot(`new-${page.name}-${width}-end`)
      }
    }
  }

  // The page without its script: the text is all there and visible.
  await cdp('Emulation.setScriptExecutionDisabled', { value: true })
  for (const essay of essays) {
    await open(new URL(essay.href, base).href, 1440)
    const hidden = await evaluate(`[...document.querySelectorAll('.essay-section')].filter(s => getComputedStyle(s).opacity !== '1').length`)
    const words = await evaluate(`document.querySelector('article').innerText.split(/\\s+/).length`)
    check(hidden === 0 && words > 100, `${essay.href} without JavaScript: ${words} words, every section visible`)
  }
  await shot('new-noscript-essay-1440')
  await cdp('Emulation.setScriptExecutionDisabled', { value: false })

  if (oldBase) {
    for (const essay of essays) {
      const slug = essay.href.replace(/\//g, '')
      await open(new URL(essay.href, base).href, 1440)
      const now = await evaluate(ARTICLE_TEXT)
      await open(new URL(`/${slug}`, oldBase).href, 1440)
      const was = await evaluate(ARTICLE_TEXT)
      await shot(`old-${slug}-1440`)
      await open(new URL(`/${slug}`, oldBase).href, 390)
      await shot(`old-${slug}-390`)
      if (!was) {
        check(false, `${slug}: the old site has no article at /${slug}`)
        continue
      }
      const norm = s => s.replace(/\[draft\] /g, '')
      check(norm(was) === now, `${slug}: the text a reader sees is the old site's (titles without "[draft] ")${norm(was) === now ? '' : `\n  old: ${norm(was).slice(0, 300)}\n  new: ${now.slice(0, 300)}`}`)
    }
    await open(oldBase, 1440)
    await shot('old-home-1440')
    await open(oldBase, 390)
    await shot('old-home-390')
  }
} catch (error) {
  check(false, `the check ran: ${error.message}`)
} finally {
  ws?.close()
  chrome.kill('SIGTERM')
  await sleep(500)
  rmSync(profileDir, { recursive: true, force: true })
}
console.log(failures.length ? `${failures.length} failed` : 'all checks passed')
process.exit(failures.length ? 1 : 0)
