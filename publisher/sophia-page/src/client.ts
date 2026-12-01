/**
 * The Worm News page's client: everything same-origin, through gardend.
 *
 *   /services/wormnews/g/<graph>/{status,preview,publish}   the service gardend supervises (admins only)
 *   /api/services/wormnews/{status,start}                    gardend's word on the service, and starting it
 *   /control/mcp  service_enable, service_env_set            the owner's settings for it (the profile key only)
 *   /mcp          sparql_update                              the one write a publish may need: a new essay's
 *                                                            address and date, made as the owner
 *
 * No framework, no shell import: the page (page.ts) draws what this answers, and tests can drive it in Node.
 */

export const SERVICE_ID = 'wormnews'
export const DEFAULT_GRAPH_ID = 'wormnews'

export interface Essay {
  readonly id: string
  readonly title: string
  readonly description: string
  readonly state: 'published' | 'draft'
  readonly slug: string | null
  readonly publishedAt: string | null
  readonly new: boolean
}

export interface Setting {
  readonly name: string
  readonly value: string | null
  readonly what: string
}

export interface LastPublish {
  readonly at: string
  readonly url: string | null
  readonly versionId: string | null
  readonly worker: string
}

export interface Status {
  readonly graphId: string
  readonly site: { readonly title: string; readonly origin: string }
  readonly folders: { readonly essays: string | null; readonly drafts: string | null }
  readonly essays: readonly Essay[]
  readonly settings: readonly Setting[]
  readonly canPublish: boolean
  readonly missingSettings: readonly string[]
  readonly lastPublish: LastPublish | null
  readonly preview: { readonly url: string; readonly builtAt: string } | null
  readonly busy: string | null
}

export interface PublishResult {
  readonly applied: boolean
  readonly essays: readonly { readonly title: string; readonly slug: string; readonly publishedAt: string }[]
  readonly mint: readonly { readonly title: string; readonly slug: string; readonly publishedAt: string }[]
  readonly deploy: { readonly url: string | null; readonly versionId: string | null; readonly dryRun: boolean } | null
  readonly lastPublish: LastPublish | null
}

export interface PreviewResult {
  readonly url: string
  readonly essays: readonly { readonly title: string; readonly slug: string }[]
  readonly drafts: readonly { readonly title: string; readonly slug: string }[]
}

/** Why the service cannot answer: not installed here, off, starting, or refused. */
export class ServiceError extends Error {
  readonly status: number
  readonly code: string
  readonly body: Record<string, unknown>
  constructor(message: string, status: number, code: string, body: Record<string, unknown>) {
    super(message)
    this.name = 'ServiceError'
    this.status = status
    this.code = code
    this.body = body
  }
}

type Fetch = typeof fetch

export class WormNewsClient {
  readonly origin: string
  readonly graphId: string
  private readonly token: () => string | undefined
  private readonly fetchImpl: Fetch

  constructor(origin: string, token: () => string | undefined, graphId: string = DEFAULT_GRAPH_ID, fetchImpl: Fetch = fetch.bind(globalThis)) {
    this.origin = origin.replace(/\/+$/, '')
    this.token = token
    this.graphId = graphId
    this.fetchImpl = fetchImpl
  }

  private headers(json: boolean): Record<string, string> {
    const token = this.token()
    return { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(json ? { 'content-type': 'application/json' } : {}), accept: 'application/json' }
  }

  private async request(path: string, init: { method?: string; body?: unknown } = {}): Promise<Record<string, unknown>> {
    const response = await this.fetchImpl(`${this.origin}${path}`, {
      method: init.method ?? 'GET',
      headers: this.headers(init.body !== undefined),
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'same-origin',
    })
    const text = await response.text()
    let body: Record<string, unknown> = {}
    try {
      body = text ? (JSON.parse(text) as Record<string, unknown>) : {}
    } catch {
      body = { error: text.slice(0, 300) }
    }
    if (!response.ok) {
      const code = typeof body.code === 'string' ? body.code : `http_${response.status}`
      const words = typeof body.error === 'string' ? body.error : typeof body.message === 'string' ? body.message : `${response.status} ${response.statusText}`
      throw new ServiceError(words, response.status, code, body)
    }
    return body
  }

  private servicePath(rest: string): string {
    return `/services/${SERVICE_ID}/g/${encodeURIComponent(this.graphId)}/${rest}`
  }

  /** gardend's word on the service: configured, state (running, stopped, needs_owner, ...), reason. */
  async serviceState(): Promise<{ configured: boolean; state: string; reason: string | null; enabled: boolean | null }> {
    const body = await this.request(`/api/services/${SERVICE_ID}/status`)
    return {
      configured: body.configured === true,
      state: typeof body.state === 'string' ? body.state : 'unknown',
      reason: typeof body.reason === 'string' ? body.reason : typeof body.lastError === 'string' ? body.lastError : null,
      enabled: typeof body.enabled === 'boolean' ? body.enabled : null,
    }
  }

  async status(): Promise<Status> {
    return (await this.request(this.servicePath('status'))) as unknown as Status
  }

  async preview(): Promise<PreviewResult> {
    return (await this.request(this.servicePath('preview'), { method: 'POST', body: {} })) as unknown as PreviewResult
  }

  /** What a publish would do (nothing is written or deployed). */
  async dryRun(): Promise<PublishResult> {
    return (await this.request(this.servicePath('publish'), { method: 'POST', body: { apply: false } })) as unknown as PublishResult
  }

  /**
   * Publish. When a new essay needs its address and date written and the service may not write them, the service
   * answers needs_owner_write with the update; this page is the owner, so it runs that update through gardend's
   * own /mcp and publishes again (once).
   */
  async publish(onStep: (words: string) => void = () => {}): Promise<PublishResult> {
    try {
      onStep('Rendering and deploying…')
      return (await this.request(this.servicePath('publish'), { method: 'POST', body: { apply: true } })) as unknown as PublishResult
    } catch (error) {
      if (!(error instanceof ServiceError) || error.code !== 'needs_owner_write' || typeof error.body.update !== 'string') throw error
      const mint = Array.isArray(error.body.mint) ? (error.body.mint as { slug: string }[]) : []
      onStep(`Fixing the address of ${mint.map(m => `/${m.slug}/`).join(', ') || 'the new essays'}…`)
      await this.mcp('/mcp', 'sparql_update', { graphId: this.graphId, update: error.body.update })
      onStep('Rendering and deploying…')
      return (await this.request(this.servicePath('publish'), { method: 'POST', body: { apply: true } })) as unknown as PublishResult
    }
  }

  /**
   * Turn the service on, and on at every start, through the control plane (service_enable). A gardend older than
   * that tool (before 2026-11-28) only starts it, for this run: `gardend service enable wormnews` keeps it on.
   */
  async turnOn(): Promise<'enabled' | 'started'> {
    try {
      await this.mcp('/control/mcp', 'service_enable', { serviceId: SERVICE_ID })
      return 'enabled'
    } catch (error) {
      if (!(error instanceof ServiceError)) throw error
      await this.request(`/api/services/${SERVICE_ID}/start`, { method: 'POST' })
      return 'started'
    }
  }

  /** Save one of the service's settings (a name such as WORMNEWS_CF_ACCOUNT_ID); gardend restarts the service. */
  async saveSetting(name: string, value: string): Promise<void> {
    await this.mcp('/control/mcp', 'service_env_set', { serviceId: SERVICE_ID, name, value })
  }

  private async mcp(path: string, name: string, args: Record<string, unknown>): Promise<unknown> {
    const body = await this.request(path, { method: 'POST', body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } } })
    const error = body.error as { code?: number; message?: string } | undefined
    if (error) throw new ServiceError(error.message ?? `${name} failed`, 200, String(error.code ?? 'mcp_error'), body)
    const result = body.result as { isError?: boolean; content?: { text?: string }[]; structuredContent?: unknown } | undefined
    if (result?.isError) throw new ServiceError(result.content?.map(part => part.text ?? '').join(' ') || `${name} failed`, 200, 'tool_error', body)
    return result?.structuredContent ?? result
  }
}

/** The words for a service that cannot answer, and whether the page can turn it on. */
export function describeUnreachable(error: unknown): { words: string; canTurnOn: boolean } {
  if (!(error instanceof ServiceError)) return { words: error instanceof Error ? error.message : String(error), canTurnOn: false }
  switch (error.code) {
    case 'service_not_installed':
      return { words: 'Worm News is not installed in this Sophia (no services/wormnews).', canTurnOn: false }
    case 'service_not_ready':
      return { words: 'Worm News is off or still starting.', canTurnOn: true }
    case 'service_unavailable':
      return { words: error.message, canTurnOn: false }
  }
  if (error.status === 401 || error.status === 403) return { words: 'This key may not reach Worm News: it needs the owner’s key.', canTurnOn: false }
  return { words: error.message, canTurnOn: error.status === 503 }
}
