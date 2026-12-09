// The whole site as files: a pure function of the model (model.mjs) and the publisher's own assets.
//
//   renderSite(model, { mode: 'publish' | 'preview' }) -> { files: Map<path, { body, type }>, essays, drafts }
//
// Published essays live at /<slug>/ (today's addresses), the front page lists them newest first, and every page is
// complete HTML with one stylesheet and no script. A preview also renders the drafts at the address they would get,
// marked as drafts and as a preview; nothing of a preview is ever deployed.

import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { escapeHtml, renderEssayBody, RenderRefusal, typeset } from './tiptap-html.mjs'
import { excerpt, previewSlug } from './model.mjs'

const SITE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'site')
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=IBM+Plex+Mono&family=Newsreader:ital,opsz,wght@0,6..72,400..700;1,6..72,400..700&display=swap'
/** The one ornament: a worm, drawn inline (no request; its colour is the stylesheet's). */
const WORM = '<svg class="worm" viewBox="0 0 62 16" width="62" height="16" aria-hidden="true"><path d="M3 8c5-7 9-7 14 0s9 7 14 0 9-7 14 0 9 7 14 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const sha8 = body => createHash('sha256').update(body).digest('hex').slice(0, 10)

/** 2026-02-18 as "18 February 2026" (the date as written, no time zone in it); a year alone as itself. */
function longDate(iso) {
  const [year, month, day] = String(iso ?? '').split('-').map(Number)
  if (year && !month) return String(year)
  return year && month && day ? `${day} ${MONTHS[month - 1]} ${year}` : ''
}

/** A whole day for the places that need one (the feed): a year alone counts from its first day. */
const fullDay = iso => (/^\d{4}$/.test(iso) ? `${iso}-01-01` : iso)

function dateTag(iso) {
  const text = longDate(iso)
  return text ? `<time class="label" datetime="${escapeHtml(iso)}">${text}</time>` : ''
}

function siteAssets() {
  const css = readFileSync(join(SITE_DIR, 'site.css'), 'utf8')
  const binaries = ['favicon.ico', 'favicon-16x16.png', 'favicon-32x32.png', 'apple-touch-icon.png'].map(name => [
    `/${name}`,
    { body: readFileSync(join(SITE_DIR, name)), type: name.endsWith('.ico') ? 'image/x-icon' : 'image/png' },
  ])
  return {
    cssPath: `/assets/site.${sha8(css)}.css`,
    css,
    binaries,
    // The banner, drawn (tools/wordmark.py): it says "worm news" and nothing else.
    wordmark: readFileSync(join(SITE_DIR, 'wordmark.svg'), 'utf8').trim(),
  }
}

/** The Content-Security-Policy the published pages are served with (_headers), and the preview server too. */
export function contentSecurityPolicy() {
  return [
    "default-src 'self'",
    "script-src 'none'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data:",
    "connect-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
  ].join('; ')
}

function isoDate(ms) {
  return ms ? new Date(ms).toISOString() : null
}

function head({ title, ogTitle = title, description, canonical, type, publishedAt, modifiedAt, assets, site, noindex }) {
  const t = escapeHtml(title)
  const og = escapeHtml(ogTitle)
  const d = escapeHtml(description ?? '')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${t}</title>
<meta name="description" content="${d}">
<meta name="theme-color" content="#ffffff">
${noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${escapeHtml(canonical)}">
<link rel="alternate" type="application/atom+xml" title="${escapeHtml(site.feedTitle)}" href="/feed.xml">
<link rel="icon" type="image/x-icon" href="/favicon.ico">
<link rel="icon" type="image/png" sizes="32x32" href="/favicon-32x32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/favicon-16x16.png">
<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">
<meta property="og:site_name" content="${escapeHtml(site.title)}">
<meta property="og:title" content="${og}">
<meta property="og:description" content="${d}">
<meta property="og:type" content="${type}">
<meta property="og:url" content="${escapeHtml(canonical)}">
${publishedAt ? `<meta property="article:published_time" content="${publishedAt}">\n` : ''}${modifiedAt ? `<meta property="article:modified_time" content="${modifiedAt}">\n` : ''}<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${og}">
<meta name="twitter:description" content="${d}">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS_CSS.replace(/&/g, '&amp;')}">
<link rel="stylesheet" href="${assets.cssPath}">
</head>
`
}

function chrome({ nav, preview, draft }) {
  return {
    before: `${nav ? '<header class="site-bar"><div class="wrap"><div class="site-bar-inner"><a class="nav-home" href="/">worm news</a></div></div></header>\n' : ''}<main>\n`,
    after: `</main>
${preview ? `<div class="preview-tag">${draft ? 'preview · draft, not published' : 'preview'}</div>\n` : ''}</body>
</html>
`,
  }
}

/** The other essays, offered under the one just read: the next newer, then the next older. */
function moreLinks(essay, published) {
  const at = published.findIndex(other => other.id === essay.id)
  if (at < 0) return ''
  const links = [
    ['newer', published[at - 1]],
    ['older', published[at + 1]],
  ].filter(([, other]) => other)
  if (!links.length) return ''
  return `<nav class="more" aria-label="More essays">
${links
  .map(
    ([label, other]) => `<a class="more-link" href="/${other.slug}/">
<span class="label">${label}</span>
<span><span class="more-title">${escapeHtml(typeset(other.title))}</span>${other.description ? `<span class="more-deck">${escapeHtml(typeset(other.description))}</span>` : ''}</span>
</a>`,
  )
  .join('\n')}
</nav>
`
}

function essayPage(essay, { site, assets, preview, published }) {
  const body = renderEssayBody(essay.body, `"${essay.title}"`)
  const canonical = `${site.origin}/${essay.slug}/`
  const description = essay.description || excerpt(essay.body, 160)
  const draft = essay.state !== 'published'
  const { before, after } = chrome({ nav: true, preview, draft, site })
  const sections = body.sections
    .map(section => `<section class="essay-section" data-section="${section.id}">
<header class="section-header">
<span class="section-numeral">${section.numeral}</span>
<h2 class="section-title">${section.titleHtml}</h2>
</header>
<div class="section-content">
${section.html}
</div>
</section>`)
    .join('\n')
  return (
    head({
      title: `${essay.title} — ${site.title}`,
      ogTitle: essay.title,
      description,
      canonical,
      type: 'article',
      publishedAt: essay.publishedAt,
      modifiedAt: isoDate(essay.updatedAt),
      assets,
      site,
      noindex: draft,
    }) +
    `<body>\n${before}<article class="essay wrap">
<header class="essay-header">
${draft ? '<span class="label">draft</span>' : dateTag(essay.publishedAt)}
<h1 class="essay-title">${escapeHtml(typeset(essay.title))}</h1>
${essay.description ? `<p class="essay-deck">${escapeHtml(typeset(essay.description))}</p>\n` : ''}</header>
<div class="essay-body${body.verse ? ' is-verse' : ''}">
${body.lede ? `<div class="essay-lede">\n${body.lede}\n</div>\n` : ''}${sections}
</div>
<div class="essay-end">${WORM}</div>
${moreLinks(essay, published)}</article>
${after}`
  )
}

function listItem(essay, { draft, number }) {
  return `<li class="entry${draft ? ' is-draft' : ''}">
<a class="entry-link" href="/${essay.slug}/">
<span class="label entry-number">${draft ? 'draft' : `No. ${number}`}</span>
<h2 class="entry-title">${escapeHtml(typeset(essay.title))}</h2>
${draft ? '<span></span>' : dateTag(essay.publishedAt)}
${essay.description ? `<p class="entry-deck">${escapeHtml(typeset(essay.description))}</p>\n` : ''}</a>
</li>`
}

function homePage(published, drafts, { site, assets, preview }) {
  const { before, after } = chrome({ nav: false, preview, draft: false, site })
  return (
    head({ title: site.title, description: site.description, canonical: `${site.origin}/`, type: 'website', assets, site }) +
    `<body>\n${before}<div class="wrap">
<header class="masthead">
<h1 class="wordmark">${site.title === 'worm news' ? assets.wordmark : escapeHtml(site.title)}</h1>
<p class="masthead-line">${escapeHtml(site.shortDescription || site.description)}</p>
</header>
<ol class="index" reversed>
${published.map((essay, i) => listItem(essay, { draft: false, number: published.length - i })).join('\n')}
</ol>
${drafts.length ? `<p class="drafts-heading label">drafts · preview only</p>\n<ul class="index">\n${drafts.map(essay => listItem(essay, { draft: true })).join('\n')}\n</ul>\n` : ''}</div>
${after}`
  )
}

function notFoundPage({ site, assets, preview }) {
  const { before, after } = chrome({ nav: true, preview, draft: false, site })
  return (
    head({ title: `Not found — ${site.title}`, description: site.description, canonical: `${site.origin}/404.html`, type: 'website', assets, site, noindex: true }) +
    `<body>\n${before}<div class="wrap error-page">\n<p class="error-message">Essay not found.</p>\n${WORM}\n</div>\n${after}`
  )
}

function xml(text) {
  return escapeHtml(text).replace(/'/g, '&apos;')
}

function atomFeed(published, site) {
  const updated = published.reduce((latest, essay) => Math.max(latest, essay.updatedAt ?? 0, Date.parse(essay.publishedAt) || 0), 0)
  const entries = published.map(essay => {
    const url = `${site.origin}/${essay.slug}/`
    const summary = essay.description || excerpt(essay.body)
    return `  <entry>
    <title>${xml(essay.title)}</title>
    <link rel="alternate" type="text/html" href="${xml(url)}"/>
    <id>${xml(url)}</id>
    <published>${fullDay(essay.publishedAt)}T00:00:00Z</published>
    <updated>${isoDate(Math.max(essay.updatedAt ?? 0, Date.parse(essay.publishedAt) || 0))}</updated>
    <summary>${xml(summary)}</summary>
  </entry>`
  })
  return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>${xml(site.feedTitle)}</title>
  <subtitle>${xml(site.description)}</subtitle>
  <link rel="alternate" type="text/html" href="${xml(site.origin)}/"/>
  <link rel="self" type="application/atom+xml" href="${xml(site.origin)}/feed.xml"/>
  <id>${xml(site.origin)}/</id>
  <updated>${isoDate(updated || Date.now())}</updated>
  <author><name>${xml(site.author)}</name></author>
${entries.join('\n')}
</feed>
`
}

function sitemap(published, site) {
  const urls = [`  <url><loc>${xml(site.origin)}/</loc></url>`].concat(
    published.map(essay => `  <url><loc>${xml(`${site.origin}/${essay.slug}/`)}</loc>${essay.updatedAt ? `<lastmod>${isoDate(essay.updatedAt).slice(0, 10)}</lastmod>` : ''}</url>`),
  )
  return `<?xml version="1.0" encoding="utf-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`
}

/** Cloudflare's _headers: the security headers CloudFront sent, with a CSP that admits no script at all. */
export function headersFile() {
  return `/*
  Content-Security-Policy: ${contentSecurityPolicy()}
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()

/assets/*
  Cache-Control: public, max-age=31536000, immutable
`
}

/**
 * Render the site. Throws RenderRefusal (naming the essay and the place in it) for anything it cannot render, and
 * refuses a publish while any published essay lacks its minted slug or date (mint first).
 */
export function renderSite(model, { mode = 'publish' } = {}) {
  const preview = mode === 'preview'
  const site = model.site
  const assets = siteAssets()
  const files = new Map()
  const put = (path, body, type) => files.set(path, { body, type })

  const published = model.essays
    .filter(essay => essay.state === 'published')
    .map(essay => ({ ...essay }))
  const unminted = published.filter(essay => !essay.slug || !essay.publishedAt)
  if (unminted.length && !preview) {
    throw new RenderRefusal(`not minted yet: ${unminted.map(e => `"${e.title}"`).join(', ')} (publish mints a slug and a date first)`)
  }
  const taken = new Set(model.essays.filter(e => e.slug).map(e => e.slug))
  for (const essay of published) {
    if (!essay.slug) essay.slug = previewSlug(essay, taken)
    if (!essay.publishedAt) essay.publishedAt = new Date().toISOString().slice(0, 10)
  }
  published.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || a.title.localeCompare(b.title))
  const drafts = preview
    ? model.essays
        .filter(essay => essay.state === 'draft')
        .map(essay => ({ ...essay, slug: previewSlug(essay, taken) }))
        .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
    : []

  for (const essay of [...published, ...drafts]) {
    if (!essay.body) throw new RenderRefusal(`"${essay.title}" was read without its body`)
    put(`/${essay.slug}/index.html`, essayPage(essay, { site, assets, preview, published }), 'text/html; charset=utf-8')
  }
  put('/index.html', homePage(published, drafts, { site, assets, preview }), 'text/html; charset=utf-8')
  put('/404.html', notFoundPage({ site, assets, preview }), 'text/html; charset=utf-8')
  put(assets.cssPath, assets.css, 'text/css; charset=utf-8')
  for (const [path, file] of assets.binaries) put(path, file.body, file.type)
  put('/feed.xml', atomFeed(published, site), 'application/atom+xml; charset=utf-8')
  put('/sitemap.xml', sitemap(published, site), 'application/xml; charset=utf-8')
  put('/robots.txt', preview ? 'User-agent: *\nDisallow: /\n' : `User-agent: *\nAllow: /\n\nSitemap: ${site.origin}/sitemap.xml\n`, 'text/plain; charset=utf-8')
  if (!preview) put('/_headers', headersFile(), 'text/plain; charset=utf-8')

  return {
    files,
    essays: published.map(({ id, title, slug, publishedAt, description }) => ({ id, title, slug, publishedAt, description })),
    drafts: drafts.map(({ id, title, slug, description }) => ({ id, title, slug, description })),
  }
}
