/**
 * The Worm News page in Sophia: what is on wormnews.net, what is a draft, and two buttons, Preview and Publish.
 *
 * Publish is two presses: the first asks the service what a publish would do (a dry run: the essays, the new
 * addresses it would fix) and shows it; "Publish now" does it. Preview renders on this Mac only and gives a link.
 * Settings (the Cloudflare account id and the Keychain item's name) are the service's own, saved through gardend.
 */

import { describeUnreachable, type Essay, type PublishResult, type Status, WormNewsClient } from './client.js'

const CSS = `
:host { display: block; height: 100%; overflow: auto; color: var(--mn-color-text-primary, #1f1d1a); background: var(--mn-color-surface-canvas, #faf9f7); font-family: var(--mn-font-sans, system-ui, sans-serif); }
.page { max-width: 760px; margin: 0 auto; padding: 40px 28px 80px; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; }
h1 { font-family: 'Cormorant Garamond', var(--mn-font-display, Georgia, serif); font-style: italic; font-weight: 400; font-size: 2.4rem; margin: 0; line-height: 1.1; }
.sub { color: var(--mn-color-text-secondary, #6b665f); font-size: 0.85rem; margin: 6px 0 0; }
.sub a { color: var(--mn-color-text-link, #6b2d23); }
.actions { display: flex; gap: 8px; }
button { font: inherit; font-size: 0.9rem; padding: 8px 16px; border-radius: var(--mn-radius-control, 6px); border: 1px solid var(--mn-color-border-default, #d8d3cc); background: var(--mn-color-surface-raised, #fff); color: inherit; cursor: pointer; }
button:hover:not(:disabled) { background: var(--mn-color-surface-hover, #f1eee9); }
button.primary { background: #6b2d23; border-color: #6b2d23; color: #fff; }
button.primary:hover:not(:disabled) { background: #57241c; }
button:disabled { opacity: 0.5; cursor: default; }
h2 { font-size: 0.72rem; font-weight: 600; letter-spacing: 0.14em; text-transform: uppercase; color: var(--mn-color-text-tertiary, #8a8580); margin: 32px 0 8px; }
ul { list-style: none; margin: 0; padding: 0; border-top: 1px solid var(--mn-color-border-subtle, #ebe7e1); }
li { display: grid; grid-template-columns: 1fr auto; gap: 4px 16px; padding: 10px 2px; border-bottom: 1px solid var(--mn-color-border-subtle, #ebe7e1); }
.title { font-family: 'Cormorant Garamond', var(--mn-font-serif, Georgia, serif); font-style: italic; font-size: 1.2rem; }
.desc { grid-column: 1; color: var(--mn-color-text-secondary, #6b665f); font-size: 0.82rem; }
.where { grid-row: 1 / span 2; grid-column: 2; text-align: right; font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 0.78rem; color: var(--mn-color-text-secondary, #6b665f); align-self: center; }
.tag { display: inline-block; font-family: var(--mn-font-sans, system-ui); font-style: normal; font-size: 0.68rem; letter-spacing: 0.08em; text-transform: uppercase; padding: 1px 6px; border-radius: 3px; margin-left: 8px; vertical-align: 2px; background: var(--mn-color-surface-accent-subtle, #f3e6e2); color: #6b2d23; }
.empty { color: var(--mn-color-text-tertiary, #8a8580); font-size: 0.85rem; padding: 10px 2px; border-bottom: 1px solid var(--mn-color-border-subtle, #ebe7e1); }
.note { margin: 24px 0 0; padding: 14px 16px; border-radius: 8px; background: var(--mn-color-surface-sunken, #f3f0eb); font-size: 0.88rem; line-height: 1.5; }
.note.error { background: var(--mn-color-danger-surface, #fbeceb); color: var(--mn-color-danger-text, #8a1f17); }
.note.ok { background: var(--mn-color-surface-accent-subtle, #f0f5ee); }
.note p { margin: 0 0 8px; }
.note p:last-child { margin: 0; }
.note .row { display: flex; gap: 8px; margin-top: 12px; }
details { margin-top: 40px; font-size: 0.85rem; color: var(--mn-color-text-secondary, #6b665f); }
summary { cursor: pointer; }
label { display: grid; gap: 4px; margin: 12px 0; }
label span { font-size: 0.78rem; }
input { font: inherit; padding: 6px 8px; border-radius: 4px; border: 1px solid var(--mn-color-border-default, #d8d3cc); background: var(--mn-color-surface-raised, #fff); color: inherit; max-width: 420px; }
code { font-family: var(--mn-font-mono, ui-monospace, monospace); font-size: 0.8rem; }
@media (max-width: 520px) { .page { padding: 24px 16px 60px; } li { grid-template-columns: 1fr; } .where { grid-row: auto; grid-column: 1; text-align: left; } }
`

const escape = (text: unknown) =>
  String(text ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch] as string)

function when(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
}

export class WormNewsPage {
  private readonly root: ShadowRoot
  private status: Status | null = null
  private note: { kind: 'info' | 'ok' | 'error'; html: string } | null = null
  private working = false
  private confirm: PublishResult | null = null
  private unreachable: { words: string; canTurnOn: boolean } | null = null
  private readonly client: WormNewsClient

  constructor(host: HTMLElement, client: WormNewsClient) {
    this.client = client
    this.root = host.attachShadow({ mode: 'open' })
    this.root.addEventListener('click', event => this.onClick(event))
    this.root.addEventListener('submit', event => this.onSubmit(event))
  }

  async load(): Promise<void> {
    try {
      this.status = await this.client.status()
      this.unreachable = null
    } catch (error) {
      this.status = null
      this.unreachable = describeUnreachable(error)
    }
    this.render()
  }

  private async run(task: () => Promise<void>): Promise<void> {
    if (this.working) return
    this.working = true
    this.render()
    try {
      await task()
    } catch (error) {
      this.note = { kind: 'error', html: `<p>${escape(error instanceof Error ? error.message : String(error))}</p>` }
    } finally {
      this.working = false
      this.render()
    }
  }

  private onClick(event: Event): void {
    const button = (event.target as Element).closest('button[data-act]') as HTMLButtonElement | null
    if (!button || button.disabled) return
    const act = button.dataset.act
    if (act === 'preview') void this.run(() => this.doPreview())
    if (act === 'publish') void this.run(() => this.askPublish())
    if (act === 'publish-now') void this.run(() => this.doPublish())
    if (act === 'cancel') {
      this.confirm = null
      this.note = null
      this.render()
    }
    if (act === 'turn-on') void this.run(() => this.doTurnOn())
    if (act === 'refresh') void this.run(() => this.load())
  }

  private onSubmit(event: Event): void {
    event.preventDefault()
    const form = event.target as HTMLFormElement
    const data = new FormData(form)
    void this.run(async () => {
      const changes: [string, string][] = []
      for (const name of ['WORMNEWS_CF_ACCOUNT_ID', 'WORMNEWS_CF_TOKEN_ITEM', 'WORMNEWS_CF_TOKEN_ACCOUNT']) {
        const value = String(data.get(name) ?? '').trim()
        const current = this.status?.settings.find(s => s.name === name)?.value ?? ''
        if (value && value !== current) changes.push([name, value])
      }
      for (const [name, value] of changes) await this.client.saveSetting(name, value)
      this.note = { kind: 'ok', html: `<p>${changes.length ? `Saved ${changes.map(([n]) => `<code>${n}</code>`).join(', ')}. Worm News restarts to read them.` : 'Nothing changed.'}</p>` }
      await this.waitForService()
    })
  }

  private async waitForService(): Promise<void> {
    for (let i = 0; i < 40; i++) {
      try {
        this.status = await this.client.status()
        this.unreachable = null
        return
      } catch {
        await new Promise(resolve => setTimeout(resolve, 500))
      }
    }
    await this.load()
  }

  private async doTurnOn(): Promise<void> {
    const how = await this.client.turnOn()
    this.note = { kind: 'info', html: '<p>Worm News is starting…</p>' }
    this.render()
    await this.waitForService()
    this.note = how === 'enabled' ? null : { kind: 'info', html: '<p>Started for now. This Sophia cannot keep it on by itself yet: <code>gardend service enable wormnews</code> does.</p>' }
  }

  private async doPreview(): Promise<void> {
    this.note = { kind: 'info', html: '<p>Rendering the preview on this Mac…</p>' }
    this.render()
    const result = await this.client.preview()
    this.note = {
      kind: 'ok',
      html: `<p>The preview has ${result.essays.length} published ${result.essays.length === 1 ? 'essay' : 'essays'}${result.drafts.length ? ` and ${result.drafts.length} ${result.drafts.length === 1 ? 'draft' : 'drafts'} (marked as drafts)` : ''}. It is served on this Mac only; nothing has left it.</p>
<p><a href="${escape(result.url)}" target="_blank" rel="noopener">Open the preview: ${escape(result.url)}</a></p>`,
    }
    this.status = await this.client.status()
  }

  private async askPublish(): Promise<void> {
    const plan = await this.client.dryRun()
    this.confirm = plan
    const fresh = plan.mint.length
      ? `<p>New: ${plan.mint.map(m => `<strong>${escape(m.title)}</strong> will live at <code>/${escape(m.slug)}/</code>, dated ${escape(m.publishedAt)}`).join('; ')}. An address never changes once published.</p>`
      : ''
    this.note = {
      kind: 'info',
      html: `<p>Publish ${plan.essays.length} ${plan.essays.length === 1 ? 'essay' : 'essays'} to ${escape(this.status?.site.origin ?? 'wormnews.net')} (Worker <code>${escape(this.status?.settings.find(s => s.name === 'WORMNEWS_WORKER')?.value ?? 'wormnews')}</code>)? Drafts stay here.</p>${fresh}
<div class="row"><button class="primary" data-act="publish-now">Publish now</button><button data-act="cancel">Cancel</button></div>`,
    }
  }

  private async doPublish(): Promise<void> {
    this.confirm = null
    const result = await this.client.publish(words => {
      this.note = { kind: 'info', html: `<p>${escape(words)}</p>` }
      this.render()
    })
    const url = result.deploy?.url ?? result.lastPublish?.url
    this.note = {
      kind: 'ok',
      html: `<p>Published ${result.essays.length} ${result.essays.length === 1 ? 'essay' : 'essays'}${result.mint.length ? `; new: ${result.mint.map(m => `<code>/${escape(m.slug)}/</code>`).join(', ')}` : ''}.</p>
${url ? `<p><a href="${escape(url)}" target="_blank" rel="noopener">${escape(url)}</a>${result.deploy?.versionId ? ` · version <code>${escape(result.deploy.versionId.slice(0, 8))}</code>` : ''}</p>` : ''}`,
    }
    this.status = await this.client.status()
  }

  private essayRow(essay: Essay): string {
    const where = essay.state === 'published' ? `/${escape(essay.slug)}/<br>${essay.new ? 'on publish' : escape(essay.publishedAt)}` : 'draft'
    return `<li><div class="title">${escape(essay.title)}${essay.new ? '<span class="tag">new</span>' : ''}</div>${essay.description ? `<div class="desc">${escape(essay.description)}</div>` : ''}<div class="where">${where}</div></li>`
  }

  private render(): void {
    const s = this.status
    const busy = this.working || Boolean(s?.busy)
    const published = s?.essays.filter(e => e.state === 'published') ?? []
    const drafts = s?.essays.filter(e => e.state === 'draft') ?? []
    const setting = (name: string) => s?.settings.find(x => x.name === name)?.value ?? ''
    const last = s?.lastPublish
    const blocked = s && !s.canPublish ? `<div class="note error"><p>Publishing needs ${s.missingSettings.map(n => `<code>${escape(n)}</code>`).join(', ')}: set it under Settings below.</p></div>` : ''
    const body = this.unreachable
      ? `<div class="note error"><p>${escape(this.unreachable.words)}</p>${this.unreachable.canTurnOn ? '<div class="row"><button class="primary" data-act="turn-on"' + (busy ? ' disabled' : '') + '>Turn Worm News on</button><button data-act="refresh">Try again</button></div>' : ''}</div>`
      : s
        ? `${blocked}
<h2>On the site · folder Essays</h2>
<ul>${published.length ? published.map(e => this.essayRow(e)).join('') : '<li class="empty">Nothing yet: move a document into the folder Essays.</li>'}</ul>
<h2>Drafts · folder Drafts (preview only)</h2>
<ul>${drafts.length ? drafts.map(e => this.essayRow(e)).join('') : '<li class="empty">No drafts.</li>'}</ul>`
        : '<p class="sub">Reading the graph…</p>'
    const note = this.note ? `<div class="note ${this.note.kind === 'error' ? 'error' : this.note.kind === 'ok' ? 'ok' : ''}">${this.note.html}</div>` : ''
    this.root.innerHTML = `<style>${CSS}</style>
<div class="page">
<header>
  <div>
    <h1>worm news</h1>
    <p class="sub">${s ? `${escape(s.site.origin.replace(/^https?:\/\//, ''))} · from the graph <code>${escape(s.graphId)}</code>` : 'wormnews.net'}${last ? ` · last published ${escape(when(last.at))}${last.url ? ` at <a href="${escape(last.url)}" target="_blank" rel="noopener">${escape(last.url.replace(/^https:\/\//, ''))}</a>` : ''}` : ''}</p>
  </div>
  <div class="actions">
    <button data-act="preview"${busy || !s ? ' disabled' : ''}>Preview</button>
    <button class="primary" data-act="publish"${busy || !s || !s.canPublish || this.confirm ? ' disabled' : ''}>Publish</button>
  </div>
</header>
${note}
${body}
${s ? `<details>
  <summary>Settings</summary>
  <form>
    <label><span>Cloudflare account id</span><input name="WORMNEWS_CF_ACCOUNT_ID" value="${escape(setting('WORMNEWS_CF_ACCOUNT_ID'))}" autocomplete="off" spellcheck="false"></label>
    <label><span>Keychain item holding the Cloudflare API token (its name; the token is read at publish time and never stored)</span><input name="WORMNEWS_CF_TOKEN_ITEM" value="${escape(setting('WORMNEWS_CF_TOKEN_ITEM'))}" autocomplete="off" spellcheck="false"></label>
    <label><span>Keychain account</span><input name="WORMNEWS_CF_TOKEN_ACCOUNT" value="${escape(setting('WORMNEWS_CF_TOKEN_ACCOUNT'))}" autocomplete="off" spellcheck="false"></label>
    <button type="submit"${busy ? ' disabled' : ''}>Save</button>
  </form>
  <p>Worker <code>${escape(setting('WORMNEWS_WORKER'))}</code> · preview port <code>${escape(setting('WORMNEWS_PREVIEW_PORT'))}</code> · In chat, “preview worm news” works; publishing is this page’s.</p>
</details>` : ''}
</div>`
  }
}
