// TipTap JSON to HTML for Worm News: a pure function over the closed set of nodes and marks the essays use.
//
// Anything outside that set is refused, loudly, with the node's place in the document: a publish stops rather than
// put out a page that silently lost part of an essay. Comment marks (her private notes) and text styling marks are
// dropped on purpose, never rendered.
//
// Two conventions from the Markdown era survive as text the renderer recognises:
//   - a span in curly quotes, “like this”, becomes <span class="q">like this</span> (the stylesheet draws the quote
//     marks in the display face, as the old {{"..."}} syntax did);
//   - a paragraph that is only [a bracketed note] becomes <p class="fragment-note">.

export class RenderRefusal extends Error {
  constructor(message, where) {
    super(where ? `${message} (at ${where})` : message)
    this.name = 'RenderRefusal'
    this.where = where
  }
}

const BLOCK_NODES = new Set(['paragraph', 'heading', 'blockquote', 'horizontalRule'])
const INLINE_NODES = new Set(['text', 'hardBreak'])
/** Marks rendered, in the order they nest (outermost first). */
const MARK_TAGS = [
  ['link', null],
  ['bold', 'strong'],
  ['italic', 'em'],
  ['underline', 'u'],
  ['strike', 's'],
  ['code', 'code'],
  ['highlight', 'mark'],
]
const RENDERED_MARKS = new Set(MARK_TAGS.map(([name]) => name))
/** Marks dropped without a word: private comments and presentational text styling. */
const DROPPED_MARKS = new Set(['commentMark', 'comment', 'textStyle'])

export function escapeHtml(text) {
  return String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

/** The plain text of a node (for titles, comparisons and the feed). */
export function plainText(node) {
  if (!node) return ''
  if (node.type === 'text') return node.text ?? ''
  if (node.type === 'hardBreak') return '\n'
  return (node.content ?? []).map(plainText).join('')
}

function safeHref(href, where) {
  const value = String(href ?? '').trim()
  if (/^(https?:|mailto:)/i.test(value) || value.startsWith('/') || value.startsWith('#')) return value
  throw new RenderRefusal(`a link to "${value}" is not http(s), mailto or a site path`, where)
}

/**
 * The typewriter's marks set as type: an apostrophe after a letter or figure (don't, wife's, the 90's) and three full
 * stops. Nothing else is guessed at: a ' that opens a word stays as typed.
 */
export function typeset(text) {
  return String(text)
    .replace(/(?<=[\p{L}\p{N}])'/gu, '’')
    .replace(/\.\.\./g, '…')
}

function renderText(text) {
  // “…” within one text run: the display-face quote span. Unbalanced quotes stay as typed.
  return escapeHtml(typeset(text)).replace(/“([^“”]*)”/g, '<span class="q">$1</span>')
}

function renderInline(nodes, where) {
  let html = ''
  for (const [index, node] of (nodes ?? []).entries()) {
    const at = `${where} > ${node.type}[${index}]`
    if (!INLINE_NODES.has(node.type)) throw new RenderRefusal(`the inline node "${node.type}" is not one Worm News renders`, at)
    if (node.type === 'hardBreak') {
      html += '<br>'
      continue
    }
    let piece = renderText(node.text ?? '')
    const marks = node.marks ?? []
    for (const mark of marks) {
      if (!RENDERED_MARKS.has(mark.type) && !DROPPED_MARKS.has(mark.type)) {
        throw new RenderRefusal(`the mark "${mark.type}" is not one Worm News renders`, at)
      }
    }
    // Innermost first, so the outermost mark in MARK_TAGS wraps everything.
    for (const [name, tag] of [...MARK_TAGS].reverse()) {
      const mark = marks.find(m => m.type === name)
      if (!mark) continue
      if (name === 'link') {
        const href = safeHref(mark.attrs?.href, at)
        const external = /^https?:/i.test(href)
        piece = `<a href="${escapeHtml(href)}"${external ? ' rel="noopener"' : ''}>${piece}</a>`
      } else {
        piece = `<${tag}>${piece}</${tag}>`
      }
    }
    html += piece
  }
  return html
}

const FRAGMENT_NOTE = /^\[[^\[\]]+\]$/

/** One block node to HTML. `headingOffset` maps a document heading level to an HTML one. */
export function renderBlock(node, where = 'doc', { headingOffset = 0 } = {}) {
  if (!BLOCK_NODES.has(node.type)) throw new RenderRefusal(`the block "${node.type}" is not one Worm News renders`, where)
  switch (node.type) {
    case 'paragraph': {
      const text = plainText(node).trim()
      if (FRAGMENT_NOTE.test(text) && (node.content ?? []).every(child => child.type === 'text' && !(child.marks ?? []).some(m => RENDERED_MARKS.has(m.type)))) {
        return `<p class="fragment-note">${escapeHtml(text)}</p>`
      }
      return `<p>${renderInline(node.content, where)}</p>`
    }
    case 'heading': {
      const level = Math.round(Number(node.attrs?.level ?? 2))
      if (!(level >= 1 && level <= 6)) throw new RenderRefusal(`a heading of level ${node.attrs?.level}`, where)
      const tag = `h${Math.min(6, level + headingOffset)}`
      return `<${tag}>${renderInline(node.content, where)}</${tag}>`
    }
    case 'blockquote':
      return `<blockquote>${(node.content ?? []).map((child, i) => renderBlock(child, `${where} > blockquote[${i}]`, { headingOffset })).join('')}</blockquote>`
    case 'horizontalRule':
      return '<hr>'
  }
  throw new RenderRefusal(`the block "${node.type}"`, where)
}

const isEmptyParagraph = node => node.type === 'paragraph' && !(node.content ?? []).length

/**
 * A poem: nothing but paragraphs (its stanzas), with lines broken by hand, at least as many breaks as stanzas.
 * Prose with a stray line break in it is not one.
 */
export function isVerse(doc) {
  const blocks = (doc?.content ?? []).filter(node => !isEmptyParagraph(node))
  if (!blocks.length || !blocks.every(node => node.type === 'paragraph')) return false
  const breaks = blocks.reduce((count, node) => count + node.content.filter(child => child.type === 'hardBreak').length, 0)
  return breaks >= blocks.length
}

/**
 * A poem as stanzas of lines. Each line is its own element so that one too long for the page can turn over and be
 * indented; every fifth line carries its number (counted through the whole poem) for the margin. The <br>s are for
 * a reader without the stylesheet.
 */
function renderVerse(doc, label) {
  let number = 0
  return (doc.content ?? [])
    .filter(node => !isEmptyParagraph(node))
    .map((stanza, index) => {
      const lines = [[]]
      for (const child of stanza.content) {
        if (child.type === 'hardBreak') lines.push([])
        else lines[lines.length - 1].push(child)
      }
      const html = lines.map(nodes => {
        number += 1
        return `<span class="line"${number % 5 === 0 ? ` data-n="${number}"` : ''}>${renderInline(nodes, `${label} > paragraph[${index}]`)}</span>`
      })
      return `<p class="stanza">${html.join('<br>\n')}</p>`
    })
    .join('\n')
}

/**
 * An essay: its body cut into numbered sections at every level-2 heading, as the Markdown site cut it at `## `.
 * Text before the first such heading is an unnumbered lede. Headings of level 3 and below stay inside a section.
 * Returns { lede: html, sections: [{ id, numeral, titleHtml, title, html }], verse }. A poem (isVerse) is all lede,
 * set as verse.
 */
export function renderEssayBody(doc, label = 'document') {
  if (!doc || doc.type !== 'doc') throw new RenderRefusal('the body is not a TipTap document', label)
  if (isVerse(doc)) return { lede: renderVerse(doc, label), sections: [], verse: true }
  const sections = []
  const lede = []
  for (const [index, node] of (doc.content ?? []).entries()) {
    const where = `${label} > ${node.type}[${index}]`
    if (node.type === 'heading' && Math.round(Number(node.attrs?.level)) === 1) {
      throw new RenderRefusal('a level-1 heading (the essay title is the document title; sections are level-2 headings)', where)
    }
    if (node.type === 'heading' && Math.round(Number(node.attrs?.level)) === 2) {
      const n = sections.length + 1
      sections.push({ id: `s${n}`, numeral: toRomanNumeral(n), title: plainText(node).trim(), titleHtml: renderInline(node.content, where), parts: [] })
      continue
    }
    // An empty trailing paragraph (an editor leaves one) renders as nothing.
    if (node.type === 'paragraph' && !(node.content ?? []).length) continue
    const html = renderBlock(node, where, { headingOffset: 0 })
    if (sections.length) sections[sections.length - 1].parts.push(html)
    else lede.push(html)
  }
  return {
    lede: lede.join('\n'),
    sections: sections.map(({ parts, ...section }) => ({ ...section, html: parts.join('\n') })),
    verse: false,
  }
}

/** A plain page (no numbered sections): every block in order, level-2 headings as h2. */
export function renderPageBody(doc, label = 'document') {
  if (!doc || doc.type !== 'doc') throw new RenderRefusal('the body is not a TipTap document', label)
  return (doc.content ?? [])
    .filter(node => !(node.type === 'paragraph' && !(node.content ?? []).length))
    .map((node, index) => renderBlock(node, `${label} > ${node.type}[${index}]`))
    .join('\n')
}

export function toRomanNumeral(n) {
  const numerals = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]
  let result = ''
  for (const [value, numeral] of numerals) {
    while (n >= value) {
      result += numeral
      n -= value
    }
  }
  return result
}
