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
//
// And a few she types that the page sets: a rule typed *** or ~~~ keeps its glyph (an asterism, a wriggle), a
// quotation ending in a line that starts with a dash is an epigraph, and a list item wholly (in parentheses) or
// [in brackets] is a direction or an aside.

export class RenderRefusal extends Error {
  constructor(message, where) {
    super(where ? `${message} (at ${where})` : message)
    this.name = 'RenderRefusal'
    this.where = where
  }
}

const BLOCK_NODES = new Set(['paragraph', 'heading', 'blockquote', 'horizontalRule', 'bulletList', 'orderedList'])
/** A footnote is an inline node holding its note's own inline content, at the place it is called. */
const INLINE_NODES = new Set(['text', 'hardBreak', 'footnote'])
/** The breaks she types between scenes, as the page sets them. Any other rule is a plain short rule. */
const BREAK_GLYPHS = new Set(['***', '~~~'])
/** The one ornament, small, for a ~~~ break (the same wriggle that ends every essay). */
const WRIGGLE = '<svg viewBox="0 0 62 16" width="40" height="10" aria-hidden="true"><path d="M3 8c5-7 9-7 14 0s9 7 14 0 9-7 14 0 9 7 14 0" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round"/></svg>'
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
  if (node.type === 'footnote') return ''
  return (node.content ?? []).map(plainText).join('')
}

/**
 * How many words the piece itself runs to: its text, blocks kept apart, notes left out (a note is commentary, and a
 * long one would swell a short poem). A word is a run of letters or figures, joined by an apostrophe or a hyphen.
 */
export function wordCount(doc) {
  const parts = []
  const walk = (node) => {
    if (!node || node.type === 'footnote') return
    if (node.type === 'text') parts.push(node.text ?? '')
    else {
      for (const child of node.content ?? []) walk(child)
      parts.push(' ')
    }
  }
  walk(doc)
  return (parts.join('').match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu) ?? []).length
}

function safeHref(href, where) {
  const value = String(href ?? '').trim()
  if (/^(https?:|mailto:)/i.test(value) || value.startsWith('/') || value.startsWith('#')) return value
  throw new RenderRefusal(`a link to "${value}" is not http(s), mailto or a site path`, where)
}

/**
 * The typewriter's marks set as type: an apostrophe after a letter, figure or stop (don't, wife's, the 90's, 'fucks.'),
 * straight double quotes (opening after a space or the start, closing otherwise), a double hyphen as a dash, and three
 * full stops. A ' that opens a word is guessed at only just inside a double quote; anywhere else it stays as typed.
 */
export function typeset(text) {
  return String(text)
    .replace(/(?<=[\p{L}\p{N}.,!?])'/gu, '’')
    .replace(/(?<=“)'(?=\p{L})/gu, '‘')
    .replace(/(?<=^|[\s(\[—–-])"(?=\S)/gu, '“')
    .replace(/"/g, '”')
    .replace(/ -- /g, ' — ')
    .replace(/(?<=\S)--(?=\S)/g, '—')
    .replace(/^-- /g, '— ')
    .replace(/\.\.\./g, '…')
}

function renderText(text) {
  // “…” within one text run: the display-face quote span. Unbalanced quotes stay as typed. A dash set close keeps to
  // the word before it (a word joiner), so a line may end on a dash but never begin with one.
  return escapeHtml(typeset(text))
    .replace(/“([^“”]*)”/g, '<span class="q">$1</span>')
    .replace(/(?<=[^\s])—/g, '\u2060—')
}

/**
 * The notes of one essay, numbered in the order they are called. Each note is drawn twice: beside its call, as a
 * sidenote in the right margin of a wide page, and in the list of notes at the end, which a narrower page shows
 * instead (the stylesheet shows one or the other, never both).
 */
export function noteBook() {
  const notes = []
  return {
    notes,
    add(html) {
      const n = notes.length + 1
      notes.push({ n, html })
      return n
    },
  }
}

function renderInline(nodes, where, context = {}) {
  let html = ''
  for (const [index, node] of (nodes ?? []).entries()) {
    const at = `${where} > ${node.type}[${index}]`
    if (!INLINE_NODES.has(node.type)) throw new RenderRefusal(`the inline node "${node.type}" is not one Worm News renders`, at)
    if (node.type === 'hardBreak') {
      html += '<br>'
      continue
    }
    if (node.type === 'footnote') {
      if (!context.notes) throw new RenderRefusal('a footnote outside an essay body', at)
      if ((node.content ?? []).some(child => child.type === 'footnote')) throw new RenderRefusal('a footnote inside a footnote', at)
      const note = renderInline(node.content, at, {})
      const n = context.notes.add(note)
      html += `<a class="fn-ref" id="fnref-${n}" href="#fn-${n}" aria-label="note ${n}">${n}</a><small class="sidenote"><span class="sidenote-n">${n}</span> ${note}</small>`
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

const WHOLLY = (open, close) => text => text.length > 2 && text.startsWith(open) && text.endsWith(close) && !text.slice(1, -1).includes(close)
const IN_PARENS = WHOLLY('(', ')')
const IN_BRACKETS = WHOLLY('[', ']')
/** The line that gives an epigraph its source: it starts with a dash. */
const ATTRIBUTION = /^\s*(—|--|–)/

/** The inside of a list item: a lone paragraph is set bare in the <li>, anything more as blocks. */
function renderListItem(item, where, options) {
  const blocks = (item.content ?? []).filter(node => !isEmptyParagraph(node))
  const text = plainText(item).trim()
  // In a list, a line wholly in parentheses is a direction and one wholly in brackets an aside (a shot list, a script).
  const kind = IN_PARENS(text) ? ' class="direction"' : IN_BRACKETS(text) ? ' class="aside"' : ''
  const html = blocks
    .map((node, i) => {
      const at = `${where} > ${node.type}[${i}]`
      return i === 0 && node.type === 'paragraph' ? renderInline(node.content, at, options.context) : renderBlock(node, at, options)
    })
    .join('')
  return `<li${kind}>${html}</li>`
}

/** One block node to HTML. `headingOffset` maps a document heading level to an HTML one. */
export function renderBlock(node, where = 'doc', options = {}) {
  const { headingOffset = 0, context = {} } = options
  if (!BLOCK_NODES.has(node.type)) throw new RenderRefusal(`the block "${node.type}" is not one Worm News renders`, where)
  switch (node.type) {
    case 'paragraph': {
      const text = plainText(node).trim()
      if (FRAGMENT_NOTE.test(text) && (node.content ?? []).every(child => child.type === 'text' && !(child.marks ?? []).some(m => RENDERED_MARKS.has(m.type)))) {
        return `<p class="fragment-note">${escapeHtml(text)}</p>`
      }
      return `<p>${renderInline(node.content, where, context)}</p>`
    }
    case 'heading': {
      const level = Math.round(Number(node.attrs?.level ?? 2))
      if (!(level >= 1 && level <= 6)) throw new RenderRefusal(`a heading of level ${node.attrs?.level}`, where)
      const tag = `h${Math.min(6, level + headingOffset)}`
      return `<${tag}>${renderInline(node.content, where, context)}</${tag}>`
    }
    case 'blockquote': {
      // A quotation whose last paragraph begins with a dash is an epigraph, and that paragraph is its source.
      const children = (node.content ?? []).filter(child => !isEmptyParagraph(child))
      const last = children[children.length - 1]
      const epigraph = children.length > 1 && last.type === 'paragraph' && ATTRIBUTION.test(plainText(last))
      const html = children.map((child, i) => {
        const at = `${where} > blockquote[${i}]`
        if (epigraph && child === last) {
          const source = renderInline(trimDash(child.content), at, context)
          return `<p class="epigraph-source">${source}</p>`
        }
        return renderBlock(child, at, options)
      })
      return `<blockquote${epigraph ? ' class="epigraph"' : ''}>${html.join('')}</blockquote>`
    }
    case 'horizontalRule': {
      const glyph = node.attrs?.glyph
      if (glyph === '***') return '<hr class="asterism">'
      if (glyph === '~~~') return `<div class="wriggle" role="separator">${WRIGGLE}</div>`
      return '<hr>'
    }
    case 'bulletList':
    case 'orderedList': {
      const start = Math.round(Number(node.attrs?.start ?? 1))
      const tag = node.type === 'orderedList' ? 'ol' : 'ul'
      const items = (node.content ?? []).map((item, i) => {
        const at = `${where} > ${tag}[${i}]`
        if (item.type !== 'listItem') throw new RenderRefusal(`the list member "${item.type}" is not a list item`, at)
        return renderListItem(item, at, options)
      })
      return `<${tag}${tag === 'ol' && start !== 1 ? ` start="${start}"` : ''}>\n${items.join('\n')}\n</${tag}>`
    }
  }
  throw new RenderRefusal(`the block "${node.type}"`, where)
}

/** An epigraph's source line without the dash it was typed with (the stylesheet sets the dash). */
function trimDash(content) {
  const [first, ...rest] = content ?? []
  if (first?.type !== 'text') return content
  return [{ ...first, text: first.text.replace(ATTRIBUTION, '').trimStart() }, ...rest]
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
function renderVerse(doc, label, context) {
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
        return `<span class="line"${number % 5 === 0 ? ` data-n="${number}"` : ''}>${renderInline(nodes, `${label} > paragraph[${index}]`, context)}</span>`
      })
      return `<p class="stanza">${html.join('<br>\n')}</p>`
    })
    .join('\n')
}

/**
 * An essay: its body cut into numbered sections at every level-2 heading, as the Markdown site cut it at `## `.
 * Text before the first such heading is an unnumbered lede. Headings of level 3 and below stay inside a section.
 * Returns { lede: html, sections: [{ id, numeral, titleHtml, title, html }], verse, notes: [{ n, html }] }. A poem
 * (isVerse) is all lede, set as verse.
 */
export function renderEssayBody(doc, label = 'document') {
  if (!doc || doc.type !== 'doc') throw new RenderRefusal('the body is not a TipTap document', label)
  const book = noteBook()
  const context = { notes: book }
  if (isVerse(doc)) return { lede: renderVerse(doc, label, context), sections: [], verse: true, notes: book.notes }
  const sections = []
  const lede = []
  for (const [index, node] of (doc.content ?? []).entries()) {
    const where = `${label} > ${node.type}[${index}]`
    if (node.type === 'heading' && Math.round(Number(node.attrs?.level)) === 1) {
      throw new RenderRefusal('a level-1 heading (the essay title is the document title; sections are level-2 headings)', where)
    }
    if (node.type === 'heading' && Math.round(Number(node.attrs?.level)) === 2) {
      const n = sections.length + 1
      sections.push({ id: `s${n}`, numeral: toRomanNumeral(n), title: plainText(node).trim(), titleHtml: renderInline(node.content, where, context), parts: [] })
      continue
    }
    // An empty trailing paragraph (an editor leaves one) renders as nothing.
    if (node.type === 'paragraph' && !(node.content ?? []).length) continue
    const html = renderBlock(node, where, { headingOffset: 0, context })
    if (sections.length) sections[sections.length - 1].parts.push(html)
    else lede.push(html)
  }
  return {
    lede: lede.join('\n'),
    sections: sections.map(({ parts, ...section }) => ({ ...section, html: parts.join('\n') })),
    verse: false,
    notes: book.notes,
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
