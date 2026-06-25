/**
 * Vite Plugin: Worm Content
 *
 * Transforms markdown essays into importable TypeScript modules.
 *
 * Usage:
 *   import { essay } from 'content:prufrock-in-mexico-city'
 *   import { essays } from 'virtual:essays'
 */

import type { Plugin } from 'vite'
import { readFileSync, readdirSync, existsSync, mkdirSync, writeFileSync } from 'fs'
import { join, resolve } from 'path'
import matter from 'gray-matter'
import { marked } from 'marked'

interface EssaySection {
  id: string
  numeral: string
  title: string
  content: string
}

interface EssayMeta {
  slug: string
  title: string
  status: 'draft' | 'published'
  date: string
  description?: string
}

interface EssayData extends EssayMeta {
  sections: EssaySection[]
}

/**
 * Roman numeral converter for section numbers
 */
function toRomanNumeral(n: number): string {
  const numerals: [number, string][] = [
    [10, 'X'],
    [9, 'IX'],
    [5, 'V'],
    [4, 'IV'],
    [1, 'I']
  ]

  let result = ''
  for (const [value, numeral] of numerals) {
    while (n >= value) {
      result += numeral
      n -= value
    }
  }
  return result
}

/**
 * Parse markdown content into sections
 */
function parseMarkdown(content: string): { title: string; content: string }[] {
  const sections: { title: string; content: string }[] = []

  // Split on ## headers
  const parts = content.split(/^## /m)

  for (let i = 1; i < parts.length; i++) {
    const part = parts[i]
    const newlineIndex = part.indexOf('\n')
    const title = part.slice(0, newlineIndex).trim()
    const body = part.slice(newlineIndex + 1).trim()
    sections.push({ title, content: body })
  }

  return sections
}

/**
 * Process custom markdown syntax and convert to HTML
 */
function renderMarkdown(markdown: string): string {
  // Custom inline quote syntax: {{"text"}} -> <span class="q">text</span>
  let processed = markdown.replace(
    /\{\{"([^"]+)"\}\}/g,
    '<span class="q">$1</span>'
  )

  // Fragment notes: [to be continued] at end of section
  processed = processed.replace(
    /^\[([^\]]+)\]\s*$/gm,
    '<p class="fragment-note">[$1]</p>'
  )

  // Use marked for standard markdown
  const html = marked.parse(processed, {
    gfm: true,
    breaks: false
  }) as string

  return html
}

/**
 * Parse a single essay file
 */
function parseEssayFile(filePath: string): { meta: EssayMeta; sections: EssaySection[] } {
  const raw = readFileSync(filePath, 'utf-8')
  const { data, content } = matter(raw)

  const rawSections = parseMarkdown(content)
  const sections: EssaySection[] = rawSections.map((section, index) => ({
    id: `s${index + 1}`,
    numeral: toRomanNumeral(index + 1),
    title: section.title,
    content: renderMarkdown(section.content)
  }))

  return {
    meta: {
      slug: data.slug || '',
      title: data.title || '',
      status: data.status || 'draft',
      date: data.date || '',
      description: data.description
    },
    sections
  }
}

/**
 * Get all essay metadata (for index)
 */
function getAllEssays(contentDir: string): EssayMeta[] {
  if (!existsSync(contentDir)) return []

  const files = readdirSync(contentDir)
    .filter(f => f.endsWith('.md') && !f.startsWith('_'))

  return files.map(file => {
    const filePath = join(contentDir, file)
    const raw = readFileSync(filePath, 'utf-8')
    const { data } = matter(raw)

    return {
      slug: data.slug || file.replace('.md', ''),
      title: data.title || '',
      status: data.status || 'draft',
      date: data.date || '',
      description: data.description
    }
  })
}

/**
 * Generate module code for an essay
 */
function generateEssayModule(slug: string, contentDir: string): string {
  const filePath = join(contentDir, `${slug}.md`)

  if (!existsSync(filePath)) {
    throw new Error(`Essay not found: ${slug} (looked in ${filePath})`)
  }

  const { meta, sections } = parseEssayFile(filePath)

  const essayData: EssayData = {
    ...meta,
    sections
  }

  return `export const essay = ${JSON.stringify(essayData, null, 2)};`
}

/**
 * Generate module code for essay index
 */
function generateIndexModule(contentDir: string): string {
  const essays = getAllEssays(contentDir)
  return `export const essays = ${JSON.stringify(essays, null, 2)};`
}

/**
 * Generate module with all essay content keyed by slug
 */
function generateContentMapModule(contentDir: string): string {
  if (!existsSync(contentDir)) return 'export const essayContent = {};'

  const files = readdirSync(contentDir)
    .filter(f => f.endsWith('.md') && !f.startsWith('_'))

  const map: Record<string, EssayData> = {}
  for (const file of files) {
    const filePath = join(contentDir, file)
    const { meta, sections } = parseEssayFile(filePath)
    map[meta.slug || file.replace('.md', '')] = { ...meta, sections }
  }

  return `export const essayContent = ${JSON.stringify(map)};`
}

const CONTENT_PREFIX = '/@content/'

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

export default function wormContent(): Plugin {
  let contentDir: string
  let rootDir: string
  let outDir: string

  return {
    name: 'vite-plugin-worm-content',

    configResolved(config) {
      rootDir = config.root
      outDir = config.build.outDir
      contentDir = join(config.root, '..', 'content', 'essays')
    },

    resolveId(id) {
      if (id === 'virtual:essays') return '\0virtual:essays'
      if (id === 'virtual:essay-content') return '\0virtual:essay-content'
      if (id.startsWith(CONTENT_PREFIX)) {
        return '\0content:' + id.slice(CONTENT_PREFIX.length)
      }
      if (id.startsWith('content:')) return '\0' + id
      return null
    },

    load(id) {
      if (id === '\0virtual:essays') return generateIndexModule(contentDir)
      if (id === '\0virtual:essay-content') return generateContentMapModule(contentDir)

      if (id.startsWith('\0content:')) {
        const slug = id.replace('\0content:', '')
        return generateEssayModule(slug, contentDir)
      }

      return null
    },

    // Dev server: serve /@content/slug requests as JS modules
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith(CONTENT_PREFIX)) return next()

        const slug = req.url.slice(CONTENT_PREFIX.length).replace(/\.js$/, '')
        try {
          const code = generateEssayModule(slug, contentDir)
          res.setHeader('Content-Type', 'application/javascript')
          res.end(code)
        } catch {
          next()
        }
      })
    },

    // Generate per-essay HTML files with correct meta tags
    closeBundle() {
      const distDir = resolve(rootDir, outDir)
      const indexPath = join(distDir, 'index.html')
      if (!existsSync(indexPath)) return

      const indexHtml = readFileSync(indexPath, 'utf-8')
      const essays = getAllEssays(contentDir)

      for (const essay of essays) {
        const title = escapeHtml(essay.title)
        const desc = escapeHtml(essay.description || '')
        const url = `https://wormnews.net/${essay.slug}`

        let html = indexHtml
        html = html.replace('<title>worm news</title>', `<title>${title} — worm news</title>`)
        html = html.replace(/"og:title" content="[^"]*"/, `"og:title" content="${title}"`)
        html = html.replace(/"og:description" content="[^"]*"/, `"og:description" content="${desc}"`)
        html = html.replace(/"og:type" content="[^"]*"/, `"og:type" content="article"`)
        html = html.replace(/"og:url" content="[^"]*"/, `"og:url" content="${url}"`)
        html = html.replace(/"twitter:title" content="[^"]*"/, `"twitter:title" content="${title}"`)
        html = html.replace(/"twitter:description" content="[^"]*"/, `"twitter:description" content="${desc}"`)

        const essayDir = join(distDir, essay.slug)
        mkdirSync(essayDir, { recursive: true })
        writeFileSync(join(essayDir, 'index.html'), html)
      }
    },

    // Hot reload when content files change
    handleHotUpdate({ file, server }) {
      if (file.includes('/content/essays/') && file.endsWith('.md')) {
        // Invalidate virtual modules
        const mod = server.moduleGraph.getModuleById('\0virtual:essays')
        if (mod) {
          server.moduleGraph.invalidateModule(mod)
        }

        // Invalidate specific essay module
        const slug = file.split('/').pop()?.replace('.md', '')
        if (slug) {
          const essayMod = server.moduleGraph.getModuleById(`\0content:${slug}`)
          if (essayMod) {
            server.moduleGraph.invalidateModule(essayMod)
          }
        }

        // Trigger full reload for now (can be optimized later)
        server.ws.send({ type: 'full-reload' })
      }
    }
  }
}
