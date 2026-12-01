/**
 * Worm News in Sophia: the `/wormnews` route (a shell extension; see ../shrubbery-extension.mjs).
 *
 * The page reads and publishes through gardend on this page's own origin, with the shell's key (the owner's, on
 * this Mac): the `wormnews` service gardend supervises does the rendering, previewing and deploying.
 */

import { WormNewsClient } from './client.js'
import { WormNewsPage } from './page.js'

/** The parts of the shell's extension API this route uses (organism's src/cell/shell-extensions.ts). */
interface RouteContext {
  readonly url: URL
  readonly graphId: string
  readonly contract: { readonly auth?: { token(): string | undefined } } | null
}
interface ShellExtensionHost {
  addRoute(route: {
    id: string
    label: string
    icon: string
    description?: string
    stage?: string
    mount(host: HTMLElement, context: RouteContext): () => void
  }): void
}

export const ROUTE_ID = 'wormnews'

function mountWormNews(host: HTMLElement, context: RouteContext): () => void {
  // The site's graph is `wormnews` unless the address names another (?graph=), never the shell's open workspace.
  const graphId = context.url.searchParams.get('graph')?.trim() || 'wormnews'
  const frame = document.createElement('div')
  frame.style.cssText = 'display:block;width:100%;height:100%'
  host.replaceChildren(frame)
  const client = new WormNewsClient(window.location.origin, () => context.contract?.auth?.token() ?? undefined, graphId)
  const page = new WormNewsPage(frame, client)
  void page.load()
  return () => host.replaceChildren()
}

export function register(shell: ShellExtensionHost): void {
  shell.addRoute({
    id: ROUTE_ID,
    label: 'Worm News',
    icon: 'book-open',
    description: 'wormnews.net: preview and publish the essays in the wormnews graph',
    stage: 'experimental',
    mount: mountWormNews,
  })
}
