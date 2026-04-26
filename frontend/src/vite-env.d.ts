/// <reference types="vite/client" />

/**
 * Virtual module: Essay index
 */
declare module 'virtual:essays' {
  import type { EssayMeta } from '../../content/_schema'
  export const essays: EssayMeta[]
}

/**
 * Virtual module: Individual essays
 * Usage: import { essay } from 'content:prufrock-in-mexico-city'
 */
declare module 'content:*' {
  import type { EssayData } from '../../content/_schema'
  export const essay: EssayData
}
