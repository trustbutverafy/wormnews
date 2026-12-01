// node test/sophia-page-check.mjs <gardend-url> <out-dir> [--publish]
//
// The Worm News page in Sophia's own UI, in a real headless Chrome: sign in with the profile's key (read from
// WORMNEWS_CHECK_KEY_FILE, a selfhost-key.json; never printed), open /wormnews, see the essays, press Preview and
// open the preview it links to, press Publish and see the dry run's question. With --publish it also presses
// "Publish now" and waits for the deploy (a real one). Screenshots of each step go to <out-dir>.
// Chrome runs with ViewTransitionOnNavigation off (organism's navigation transition never ends headless).

import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const [base, out, flag] = process.argv.slice(2)
const keyFile = process.env.WORMNEWS_CHECK_KEY_FILE
if (!base || !out || !keyFile) {
  console.error('usage: WORMNEWS_CHECK_KEY_FILE=<profile>/selfhost-key.json node test/sophia-page-check.mjs <gardend-url> <out-dir> [--publish]')
  process.exit(2)
}
const key = JSON.parse(readFileSync(keyFile, 'utf8')).key
mkdirSync(out, { recursive: true })
const CHROME = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const port = 9800 + Math.floor(Math.random() * 150)
const profileDir = join(out, '.chrome-profile')
const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profileDir}`, '--no-first-run', '--disable-extensions', '--disable-features=ViewTransitionOnNavigation', '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' })
const sleep = ms => new Promise(r => setTimeout(r, ms))
const failures = []
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failures.push(what)
}
let ws
let id = 0
const pending = new Map()
const logs = []
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const i = ++id
  pending.set(i, m => (m.error ? reject(new Error(`${method}: ${m.error.message}`)) : resolve(m.result)))
  ws.send(JSON.stringify({ id: i, method, params }))
})
const evaluate = async expression => {
  const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true })
  if (r.exceptionDetails) throw new Error(`evaluate: ${r.exceptionDetails.exception?.description ?? r.exceptionDetails.text}`)
  return r.result.value
}
const shot = async name => {
  const { data } = await cdp('Page.captureScreenshot', { format: 'png' })
  await writeFile(join(out, `${name}.png`), Buffer.from(data, 'base64'))
}
// The page lives in a shadow root inside the shell's frame: find things through every shadow root.
const DEEP = `window.__deep = (sel, root = document) => { const hit = root.querySelector(sel); if (hit) return hit; for (const el of root.querySelectorAll('*')) if (el.shadowRoot) { const f = window.__deep(sel, el.shadowRoot); if (f) return f } return null }`
const until = async (expression, what, ms = 30_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    try {
      const value = await evaluate(`(${DEEP}, ${expression})`)
      if (value) return value
    } catch {}
    await sleep(300)
  }
  throw new Error(`timed out waiting for ${what}`)
}
const noteText = `(window.__deep('.note')?.textContent ?? '').replace(/\\s+/g, ' ').trim()`
const click = label => evaluate(`(${DEEP}, (() => { const root = window.__deep('.page').getRootNode(); const b = [...root.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); if (!b || b.disabled) return false; b.click(); return true })())`)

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
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`)
  }
  await cdp('Page.enable')
  await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })

  await cdp('Page.navigate', { url: `${base.replace(/\/$/, '')}/#key=${key}` })
  await sleep(4000)
  await cdp('Page.navigate', { url: `${base.replace(/\/$/, '')}/wormnews` })
  // A service that is off offers to turn itself on (the owner's control plane).
  const first = await until(`(window.__deep('.page li .title') && 'list') || (window.__deep('.note.error') && ${noteText})`, 'the page', 60_000)
  if (first !== 'list') {
    await shot('0-off')
    check(/off/.test(first), `the page says: ${first}`)
    check(await click('Turn Worm News on'), 'Turn Worm News on pressed')
  }
  const essays = await until(`window.__deep('.page li .title') && [...window.__deep('.page').querySelectorAll('li .title')].map(t => t.textContent)`, 'the essay list', 60_000)
  check(essays.length >= 2, `the page lists ${essays.join('; ')}`)
  await sleep(500)
  await shot('1-page')

  check(await click('Preview'), 'Preview pressed')
  const previewNote = await until(`(${noteText}).includes('Open the preview') && ${noteText}`, 'the preview link', 60_000)
  check(/served on this Mac only/.test(previewNote), `preview: ${previewNote}`)
  const previewUrl = await evaluate(`(${DEEP}, window.__deep('.note a').href)`)
  const previewHome = await (await fetch(previewUrl)).text()
  check(previewHome.includes('worm news') && previewHome.includes('essay-list'), `the preview answers at ${previewUrl}`)
  await shot('2-preview')

  check(await click('Publish'), 'Publish pressed')
  const question = await until(`(${noteText}).startsWith('Publish ') && ${noteText}`, 'the publish question', 60_000)
  check(/Drafts stay here/.test(question), `asks: ${question}`)
  await shot('3-publish-question')

  if (flag === '--publish') {
    check(await click('Publish now'), 'Publish now pressed')
    const done = await until(`((${noteText}).startsWith('Published') || window.__deep('.note.error')) && ${noteText}`, 'the publish to end', 300_000)
    check(/^Published/.test(done), `publish: ${done}`)
    await shot('4-published')
  } else {
    check(await click('Cancel'), 'Cancel pressed (no deploy)')
  }
  check(logs.length === 0, `no exceptions${logs.length ? `: ${logs.join(' / ')}` : ''}`)
} catch (error) {
  check(false, `the check ran: ${error.message}`)
  try { await shot('failure') } catch {}
} finally {
  ws?.close()
  chrome.kill('SIGTERM')
  await sleep(500)
  rmSync(profileDir, { recursive: true, force: true })
}
console.log(failures.length ? `${failures.length} failed` : 'all checks passed')
process.exit(failures.length ? 1 : 0)
