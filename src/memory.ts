/**
 * The three MIND memory operations every agent tool in this package wraps:
 * remember (save a private entry), recall (fast keyword + graph lookup) and query (graph context).
 */
import { MindClient, type EntrySummary, type MindClientOptions } from './client.js';

export interface MindMemoryOptions extends Partial<MindClientOptions> {
  /** Use an existing client instead of building one from apiKey/baseUrl. */
  client?: MindClient;
  /** Tags added to every remembered entry. Default ["agent-memory"]. */
  tags?: string[];
  /** Longest a recall may take before answering with what it has, in ms. Default 20000. */
  recallTimeoutMs?: number;
  /** Most characters a recall or query result may hold. Default 4000. */
  maxChars?: number;
}

export interface MindMemory {
  readonly client: MindClient;
  /** Save a fact. Returns the new entry id. */
  remember(text: string, opts?: { title?: string; tags?: string[] }): Promise<{ id: string; title: string }>;
  /** Look up memories (keyword search, sees new facts right away) plus graph context. */
  recall(query: string, opts?: { signal?: AbortSignal }): Promise<string>;
  /** Graph context only: people, projects and decisions related to the question. */
  query(question: string, opts?: { signal?: AbortSignal }): Promise<string>;
}

/** Collapse whitespace so the result reads as one block. */
export function flat(text: string): string {
  return text.replace(/\s*\n+\s*/g, ' | ').replace(/\s{2,}/g, ' ').trim();
}

/**
 * A title for a remembered fact: the whole fact when it fits, else cut at a word boundary.
 * Search results carry only the title, so it should hold the fact itself.
 */
export function titleFor(text: string, max = 160): string {
  const t = text.replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > max / 2 ? cut.slice(0, sp) : cut).trimEnd()}…`;
}

export function entryLine(e: EntrySummary): string {
  const title = e.title?.trim();
  const content = typeof e.content === 'string' && e.content !== 'None' ? e.content.trim() : '';
  const when = e.created_at ? ` (${String(e.created_at).slice(0, 10)})` : '';
  const body = content ? (title && !content.startsWith(title) ? `${title}: ${content}` : content) : (title ?? '');
  return `${body.slice(0, 600)}${when}`;
}

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)} [truncated]` : text;
}

function anySignal(signals: (AbortSignal | undefined)[]): AbortSignal {
  const list = signals.filter((s): s is AbortSignal => !!s);
  if (list.length === 1) return list[0];
  if (typeof AbortSignal.any === 'function') return AbortSignal.any(list);
  const ctrl = new AbortController();
  for (const s of list) {
    if (s.aborted) return AbortSignal.abort(s.reason);
    s.addEventListener('abort', () => ctrl.abort(s.reason), { once: true });
  }
  return ctrl.signal;
}

function env(name: string): string | undefined {
  return typeof process !== 'undefined' ? process.env?.[name] : undefined;
}

export function createMindMemory(options: MindMemoryOptions = {}): MindMemory {
  const client =
    options.client ??
    new MindClient({
      apiKey: options.apiKey ?? env('MIND_API_KEY') ?? '',
      baseUrl: options.baseUrl ?? env('MIND_BASE_URL'),
      fetch: options.fetch,
    });
  const baseTags = options.tags ?? ['agent-memory'];
  const timeoutMs = options.recallTimeoutMs ?? 20000;
  const maxChars = options.maxChars ?? 4000;

  return {
    client,

    async remember(text, opts = {}) {
      const fact = String(text ?? '').trim();
      if (!fact) throw new Error('Nothing to remember: text is empty.');
      const title = titleFor(opts.title?.trim() || fact);
      const tags = [...new Set([...baseTags, ...(opts.tags ?? [])])];
      const id = await client.createEntry({ content: fact, title, tags });
      return { id, title };
    },

    async recall(query, opts = {}) {
      const q = String(query ?? '').trim();
      if (!q) throw new Error('Nothing to recall: query is empty.');
      const signal = anySignal([AbortSignal.timeout(timeoutMs), opts.signal]);
      const [entries, graph] = await Promise.allSettled([
        client.searchEntries(q, 5, signal),
        client.query(q, { maxContextTokens: Math.max(500, Math.ceil(maxChars / 3)), signal }),
      ]);
      const parts: string[] = [];
      if (entries.status === 'fulfilled' && entries.value.length) {
        parts.push(`Memories: ${entries.value.map(entryLine).join('; ')}`);
      }
      if (graph.status === 'fulfilled' && graph.value?.response && graph.value.empty !== true) {
        parts.push(`Context: ${graph.value.response}`);
      }
      if (!parts.length && entries.status === 'rejected' && graph.status === 'rejected') {
        throw graph.reason instanceof Error ? graph.reason : new Error(String(graph.reason));
      }
      return parts.length ? clip(flat(parts.join('\n')), maxChars) : 'No memories found.';
    },

    async query(question, opts = {}) {
      const q = String(question ?? '').trim();
      if (!q) throw new Error('Nothing to query: question is empty.');
      const out = await client.query(q, { maxContextTokens: Math.max(500, Math.ceil(maxChars / 3)), signal: opts.signal });
      if (!out?.response || out.empty === true) return 'No related context found.';
      return clip(out.response, maxChars);
    },
  };
}
