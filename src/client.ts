/**
 * Minimal client for the MIND Developer REST API (https://m-i-n-d.ai/developer).
 * Same shape as the client in @astramindapp/plugin-mind and @astramindapp/mastra.
 */

export const DEFAULT_BASE_URL = 'https://m-i-n-d.ai';

export interface MindClientOptions {
  /** MIND API key (starts with `mind_`). Create one at m-i-n-d.ai → Settings → Developer → API Keys. */
  apiKey: string;
  /** Base URL of the MIND API. Defaults to https://m-i-n-d.ai. */
  baseUrl?: string;
  /** Custom fetch implementation (for tests, proxies or edge runtimes). */
  fetch?: typeof globalThis.fetch;
}

export interface QueryResponse {
  response: string;
  sources?: string[] | null;
  [key: string]: unknown;
}

export interface EntrySummary {
  id?: string;
  entry_id?: string;
  title?: string;
  content?: string;
  created_at?: string;
  [key: string]: unknown;
}

export class MindApiError extends Error {
  constructor(
    readonly status: number,
    readonly body: string,
  ) {
    super(`MIND API error ${status}: ${body.slice(0, 500)}`);
    this.name = 'MindApiError';
  }
}

export class MindClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof globalThis.fetch;

  constructor(options: MindClientOptions) {
    if (!options?.apiKey) {
      throw new Error('MIND_API_KEY is required. Create one at https://m-i-n-d.ai → Settings → Developer → API Keys');
    }
    this.apiKey = options.apiKey;
    this.baseUrl = (options.baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.fetchImpl = options.fetch ?? globalThis.fetch;
  }

  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    params?: Record<string, string | number | undefined>,
    signal?: AbortSignal,
  ): Promise<T> {
    let url = `${this.baseUrl}/developer/v1${path}`;
    if (params) {
      const qs = new URLSearchParams();
      for (const [k, v] of Object.entries(params)) if (v !== undefined) qs.set(k, String(v));
      const s = qs.toString();
      if (s) url += `?${s}`;
    }
    const res = await this.fetchImpl(url, {
      method,
      headers: {
        'X-API-Key': this.apiKey,
        'Content-Type': 'application/json',
        'User-Agent': '@astramindapp/composio',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
    const text = await res.text();
    if (!res.ok) throw new MindApiError(res.status, text);
    if (!text) return undefined as T;
    // A mis-routed path can return the web app's HTML with a 200. Treat that as an error.
    const type = res.headers?.get?.('content-type') ?? 'application/json';
    if (!type.includes('json')) throw new MindApiError(res.status, `expected JSON, got ${type}`);
    return JSON.parse(text) as T;
  }

  /** Retrieve graph context for a question (retrieve_only: MIND's LLM is not used, 0 credits). */
  query(query: string, opts: { maxContextTokens?: number; signal?: AbortSignal } = {}): Promise<QueryResponse> {
    return this.request<QueryResponse>(
      'POST',
      '/query',
      { query, retrieve_only: true, max_context_tokens: opts.maxContextTokens ?? 4000 },
      undefined,
      opts.signal,
    );
  }

  /** Keyword search over entries. Sees brand-new entries right away, before graph indexing. */
  async searchEntries(query: string, limit = 5, signal?: AbortSignal): Promise<EntrySummary[]> {
    const out = await this.request<{ entries?: EntrySummary[] }>('GET', '/entries/search', undefined, { query, limit }, signal);
    return out?.entries ?? [];
  }

  /** Store a private entry. Returns its id. */
  async createEntry(entry: { content: string; title?: string; tags?: string[] }): Promise<string> {
    const out = await this.request<EntrySummary>('POST', '/entries', entry);
    const id = out?.entry_id ?? out?.id;
    if (!id) throw new MindApiError(200, `MIND did not return an entry id: ${JSON.stringify(out).slice(0, 200)}`);
    return String(id);
  }

  getEntry(id: string): Promise<EntrySummary> {
    return this.request<EntrySummary>('GET', `/entries/${encodeURIComponent(id)}`);
  }

  deleteEntry(id: string): Promise<unknown> {
    return this.request('DELETE', `/entries/${encodeURIComponent(id)}`);
  }
}
