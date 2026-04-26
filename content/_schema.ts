/**
 * Content Schema Types
 *
 * Shared types for essay content used by the Vite plugin,
 * essay renderer, and editor.
 */

export interface EssaySection {
  id: string           // "s1", "s2", etc.
  numeral: string      // "I", "II", "III"
  title: string        // "writing for you?"
  content: string      // Pre-rendered HTML
}

export interface EssayMeta {
  slug: string
  title: string
  status: 'draft' | 'published'
  date: string
  description?: string
}

export interface EssayData extends EssayMeta {
  sections: EssaySection[]
}

/**
 * Roman numeral converter for section numbers
 */
export function toRomanNumeral(n: number): string {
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
