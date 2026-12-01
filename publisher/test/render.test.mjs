// The TipTap renderer's closed set: what it renders, what it drops on purpose, and what it refuses.

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { renderBlock, renderEssayBody, RenderRefusal } from '../src/tiptap-html.mjs'
import { planMint, slugify } from '../src/model.mjs'

const p = (...content) => ({ type: 'paragraph', content })
const t = (text, ...marks) => (marks.length ? { type: 'text', text, marks: marks.map(type => (typeof type === 'string' ? { type } : type)) } : { type: 'text', text })

test('paragraphs, emphasis, links, breaks and quotes', () => {
  assert.equal(renderBlock(p(t('a '), t('b', 'italic'), t(' c', 'bold', 'italic'))), '<p>a <em>b</em><strong><em> c</em></strong></p>')
  assert.equal(renderBlock(p(t('see '), t('this', { type: 'link', attrs: { href: 'https://example.org/x?a=1&b=2' } }))), '<p>see <a href="https://example.org/x?a=1&amp;b=2" rel="noopener">this</a></p>')
  assert.equal(renderBlock(p(t('one'), { type: 'hardBreak' }, t('two'))), '<p>one<br>two</p>')
  assert.equal(renderBlock(p(t('she said “go home,” and <left>'))), '<p>she said <span class="q">go home,</span> and &lt;left&gt;</p>')
  assert.equal(renderBlock(p(t('[to be continued]'))), '<p class="fragment-note">[to be continued]</p>')
  assert.equal(renderBlock({ type: 'blockquote', content: [p(t('q'))] }), '<blockquote><p>q</p></blockquote>')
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
  assert.throws(() => renderEssayBody({ type: 'doc', content: [{ type: 'bulletList', content: [] }] }), /bulletList/)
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
