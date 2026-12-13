// The TipTap renderer's closed set: what it renders, what it drops on purpose, and what it refuses.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isVerse, renderBlock, renderEssayBody, RenderRefusal } from '../src/tiptap-html.mjs'
import { excerpt, planMint, slugify } from '../src/model.mjs'
import { parseEssay } from '../src/importer.mjs'

const p = (...content) => ({ type: 'paragraph', content })
const doc = (...content) => ({ type: 'doc', content })
const h = (level, text) => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text }] })
const t = (text, ...marks) => (marks.length ? { type: 'text', text, marks: marks.map(type => (typeof type === 'string' ? { type } : type)) } : { type: 'text', text })

test('paragraphs, emphasis, links, breaks and quotes', () => {
  assert.equal(renderBlock(p(t('a '), t('b', 'italic'), t(' c', 'bold', 'italic'))), '<p>a <em>b</em><strong><em> c</em></strong></p>')
  assert.equal(renderBlock(p(t('see '), t('this', { type: 'link', attrs: { href: 'https://example.org/x?a=1&b=2' } }))), '<p>see <a href="https://example.org/x?a=1&amp;b=2" rel="noopener">this</a></p>')
  assert.equal(renderBlock(p(t('one'), { type: 'hardBreak' }, t('two'))), '<p>one<br>two</p>')
  assert.equal(renderBlock(p(t('she said “go home,” and <left>'))), '<p>she said <span class="q">go home,</span> and &lt;left&gt;</p>')
  assert.equal(renderBlock(p(t("don't, the wife's, the 90's... but 'tis"))), "<p>don’t, the wife’s, the 90’s… but 'tis</p>")
  assert.equal(renderBlock(p(t('[to be continued]'))), '<p class="fragment-note">[to be continued]</p>')
  assert.equal(renderBlock({ type: 'blockquote', content: [p(t('q'))] }), '<blockquote><p>q</p></blockquote>')
})

test('a piece that knows only its year; verse keeps its lines', async () => {
  const essay = await parseEssay('---\nslug: old\ntitle: old\ndate: 2018\n---\n\none\\\ntwo\n')
  assert.equal(essay.date, '2018')
  assert.equal(renderBlock(essay.doc.content[0]), '<p>one<br>two</p>')
  await assert.rejects(parseEssay('---\nslug: x\ntitle: x\ndate: 2018-3\n---\n\nx\n'), /no date/)
})

test('a poem is set as verse: stanzas of lines, every fifth numbered through the poem; prose with a break is not one', () => {
  const br = { type: 'hardBreak' }
  const poem = doc(p(t('one'), br, t('two', 'italic'), br, t('three')), p(t('four'), br, t("five's")))
  assert.equal(isVerse(poem), true)
  const body = renderEssayBody(poem)
  assert.equal(body.verse, true)
  assert.deepEqual(body.sections, [])
  assert.equal(
    body.lede,
    '<p class="stanza"><span class="line">one</span><br>\n<span class="line"><em>two</em></span><br>\n<span class="line">three</span></p>\n' +
      '<p class="stanza"><span class="line">four</span><br>\n<span class="line" data-n="5">five’s</span></p>',
  )
  assert.equal(excerpt(poem), "one / two / three // four / five's")
  const prose = doc(p(t('a long paragraph')), p(t('an address,'), br, t('on two lines')), p(t('and another paragraph')))
  assert.equal(isVerse(prose), false)
  assert.equal(renderEssayBody(prose).verse, false)
  assert.equal(isVerse(doc(h(2, 'A section'), p(t('one'), br, t('two')))), false)
})

test('her comments and text styling never reach a page', () => {
  assert.equal(renderBlock(p(t('private', { type: 'commentMark', attrs: { commentId: 'c1' } }), t(' styled', { type: 'textStyle', attrs: { fontSize: '20px' } }))), '<p>private styled</p>')
})

test('anything else is refused, naming where it is', () => {
  assert.throws(() => renderBlock({ type: 'image', attrs: { src: 'x.png' } }, 'doc > image[3]'), error => error instanceof RenderRefusal && /image/.test(error.message) && /image\[3\]/.test(error.message))
  assert.throws(() => renderBlock(p(t('x', 'subscript'))), /the mark "subscript"/)
  assert.throws(() => renderBlock(p({ type: 'wikilink', attrs: {} })), /the inline node "wikilink"/)
  assert.throws(() => renderBlock(p(t('x', { type: 'link', attrs: { href: 'javascript:alert(1)' } }))), /not http/)
  assert.throws(() => renderEssayBody({ type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [t('T')] }] }), /level-1 heading/)
  assert.throws(() => renderEssayBody({ type: 'doc', content: [{ type: 'codeBlock', content: [] }] }), /codeBlock/)
  assert.throws(() => renderBlock({ type: 'bulletList', content: [p(t('loose'))] }), /not a list item/)
})

test('sections at level-2 headings, numbered; a lede before them; empty paragraphs dropped', () => {
  const body = renderEssayBody({ type: 'doc', content: [
    p(t('lede')),
    { type: 'heading', attrs: { level: 2.0 }, content: [t('first')] },
    p(t('a')),
    p(),
    { type: 'heading', attrs: { level: 2 }, content: [t('second '), t('part', 'italic')] },
    { type: 'heading', attrs: { level: 3 }, content: [t('sub')] },
    p(t('b')),
  ] })
  assert.equal(body.lede, '<p>lede</p>')
  assert.deepEqual(body.sections.map(s => [s.id, s.numeral, s.title, s.titleHtml, s.html]), [
    ['s1', 'I', 'first', 'first', '<p>a</p>'],
    ['s2', 'II', 'second part', 'second <em>part</em>', '<h3>sub</h3>\n<p>b</p>'],
  ])
})

test('slugs: lowercase ASCII, hyphens, unique, never a reserved path', () => {
  assert.equal(slugify('[draft] Prufrock in Mexico City!'), 'draft-prufrock-in-mexico-city')
  assert.equal(slugify('Ñandú’s  night — Aiguá'), 'nandus-night-aigua')
  const model = {
    graphId: 'g',
    essays: [
      { id: 'a', iri: 'urn:a', title: 'Bees', state: 'published', slug: 'bees', publishedAt: '2026-01-01', order: 1 },
      { id: 'b', iri: 'urn:b', title: 'Bees', state: 'published', slug: null, publishedAt: null, order: 2 },
      { id: 'c', iri: 'urn:c', title: 'Assets', state: 'published', slug: null, publishedAt: null, order: 3 },
      { id: 'd', iri: 'urn:d', title: 'later', state: 'draft', slug: null, publishedAt: null, order: 4 },
    ],
  }
  const plan = planMint(model, { today: '2026-11-30' })
  assert.deepEqual(plan.mint.map(m => [m.id, m.slug, m.publishedAt]), [['b', 'bees-2', '2026-11-30'], ['c', 'assets-essay', '2026-11-30']])
  assert.match(plan.update, /<urn:b> wn:slug "bees-2" \./)
  assert.match(plan.update, /<urn:b> wn:publishedAt "2026-11-30"\^\^<http:\/\/www.w3.org\/2001\/XMLSchema#date> \./)
})

test('what she types, set: straight quotes, double hyphens, and the glyph a break was typed in', async () => {
  assert.equal(renderBlock(p(t('he said "golazo" -- alive--vibrantly'))), '<p>he said <span class="q">golazo</span> — alive\u2060—vibrantly</p>')
  const essay = await parseEssay('---\nslug: b\ntitle: b\ndate: 2020\n---\n\none\n\n***\n\ntwo\n\n~~~\n\nthree\n\n---\n\nfour\n')
  assert.deepEqual(essay.doc.content.map(node => node.attrs?.glyph ?? node.type), ['paragraph', '***', 'paragraph', '~~~', 'paragraph', 'horizontalRule', 'paragraph'])
  const html = renderEssayBody(essay.doc).lede
  assert.match(html, /<hr class="asterism">/)
  assert.match(html, /<div class="wriggle" role="separator"><svg/)
  assert.match(html, /<p>three<\/p>\n<hr>\n<p>four<\/p>/)
})

test('footnotes: called in the text, numbered in order, set beside it and listed at the end', async () => {
  const essay = await parseEssay('---\nslug: f\ntitle: f\ndate: 2026-07-07\n---\n\nLoss.[^a] More.[^b]\n\n[^b]: Yale *specifically*.\n[^a]: "Although" -- Joan Didion\n')
  const body = renderEssayBody(essay.doc)
  assert.equal(
    body.lede,
    '<p>Loss.<a class="fn-ref" id="fnref-1" href="#fn-1" aria-label="note 1">1</a><small class="sidenote"><span class="sidenote-n">1</span> <span class="q">Although</span> — Joan Didion</small>' +
      ' More.<a class="fn-ref" id="fnref-2" href="#fn-2" aria-label="note 2">2</a><small class="sidenote"><span class="sidenote-n">2</span> Yale <em>specifically</em>.</small></p>',
  )
  assert.deepEqual(body.notes.map(note => note.n), [1, 2])
  assert.equal(excerpt(essay.doc), 'Loss. More.')
  await assert.rejects(parseEssay('---\nslug: f\ntitle: f\ndate: 2020\n---\n\nx[^1]\n'), /called but never written/)
  await assert.rejects(parseEssay('---\nslug: f\ntitle: f\ndate: 2020\n---\n\nx\n\n[^1]: never called\n'), /never calls it/)
})

test('lists: no bullets, directions and asides; numbered with a lettered list inside', async () => {
  const essay = await parseEssay('---\nslug: l\ntitle: l\ndate: 2017\n---\n\n- "A ranch."\n- (kills Nazi with biscotti)\n- [three beats]\n\n1. one\n2. two\n    1. sub\n')
  assert.equal(
    renderEssayBody(essay.doc).lede,
    '<ul>\n<li><span class="q">A ranch.</span></li>\n<li class="direction">(kills Nazi with biscotti)</li>\n<li class="aside">[three beats]</li>\n</ul>\n' +
      '<ol>\n<li>one</li>\n<li>two<ol>\n<li>sub</li>\n</ol></li>\n</ol>',
  )
})

test('an epigraph is a quotation whose last line starts with a dash', () => {
  const quote = { type: 'blockquote', content: [p(t('“Why are we still here?”')), p(t('—Emil Cioran, '), t('Anathemas', 'italic'))] }
  assert.equal(renderBlock(quote), '<blockquote class="epigraph"><p><span class="q">Why are we still here?</span></p><p class="epigraph-source">Emil Cioran, <em>Anathemas</em></p></blockquote>')
  assert.equal(renderBlock({ type: 'blockquote', content: [p(t('just a quotation'))] }), '<blockquote><p>just a quotation</p></blockquote>')
})

test('a word count keeps blocks apart, joins contractions and hyphens, and leaves notes out', async () => {
  const { wordCount } = await import('../src/tiptap-html.mjs')
  const doc = {
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'She didn’t want a long-ago porch' }, { type: 'footnote', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'four words of note' }] }] }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'on 9/11.' }] },
    ],
  }
  assert.equal(wordCount(doc), 9)
})
