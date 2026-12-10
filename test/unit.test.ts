import { readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MIND_TOOL_SLUGS, MindApiError, MindClient, createMindMemory, mindLocalTools, mindToolkit, titleFor } from '../src/index.js';

type Call = { method: string; url: string; body?: any; headers: Record<string, string> };

function mockFetch(routes: Record<string, (call: Call) => { status?: number; json?: unknown; type?: string }>) {
  const calls: Call[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    const call: Call = {
      method: init.method ?? 'GET',
      url,
      body: init.body ? JSON.parse(String(init.body)) : undefined,
      headers: init.headers as Record<string, string>,
    };
    calls.push(call);
    const path = new URL(url).pathname.replace('/developer/v1', '');
    const route = routes[`${call.method} ${path}`] ?? routes['* *'];
    if (!route) return new Response('not found', { status: 404 });
    const r = route(call);
    return new Response(r.json === undefined ? '' : JSON.stringify(r.json), {
      status: r.status ?? 200,
      headers: { 'content-type': r.type ?? 'application/json' },
    });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}

const KEY = 'mind_test';
const routes = {
  'POST /entries': () => ({ json: { entry_id: 'e1' } }),
  'GET /entries/search': () => ({ json: { entries: [{ title: 'User likes amber' }] } }),
  'POST /query': () => ({ json: { response: 'Graph context' } }),
};
const ctx = { userId: 'u1', execute: async () => ({}) as any, proxyExecute: async () => ({}) as any };

describe('memory core', () => {
  it('titleFor keeps short facts and cuts long ones', () => {
    expect(titleFor(' a  b ')).toBe('a b');
    expect(titleFor('word '.repeat(60)).length).toBeLessThanOrEqual(160);
  });
  it('client sends key and user agent', async () => {
    const { fetch, calls } = mockFetch(routes);
    await new MindClient({ apiKey: KEY, fetch }).searchEntries('x');
    expect(calls[0].headers['X-API-Key']).toBe(KEY);
    expect(calls[0].headers['User-Agent']).toBe('@astramindapp/composio');
  });
  it('recall throws only when both lookups fail', async () => {
    const none = mockFetch({ '* *': () => ({ status: 500 }) });
    await expect(createMindMemory({ apiKey: KEY, fetch: none.fetch }).recall('q')).rejects.toBeInstanceOf(MindApiError);
  });
});

describe('mindLocalTools', () => {
  it('creates three preloaded Composio local tools with JSON Schema inputs', () => {
    const tools = mindLocalTools({ apiKey: KEY });
    expect(tools.map((t) => t.slug)).toEqual(['MIND_RECALL', 'MIND_REMEMBER', 'MIND_QUERY']);
    expect(tools.every((t) => t.preload === true)).toBe(true);
    expect(tools[0].inputSchema).toMatchObject({ type: 'object', required: ['query'] });
    expect(tools[1].inputSchema).toMatchObject({ required: ['text'] });
  });

  it('execute runs against MIND and returns objects', async () => {
    const { fetch, calls } = mockFetch(routes);
    const [recall, remember, query] = mindLocalTools({ apiKey: KEY, fetch, tags: ['composio'] });
    expect(await recall.execute({ query: 'amber' }, ctx)).toEqual({ result: expect.stringContaining('User likes amber') });
    expect(await remember.execute({ text: 'User likes amber.' }, ctx)).toEqual({ saved: true, id: 'e1', title: 'User likes amber.' });
    expect(calls.find((c) => c.method === 'POST' && c.url.endsWith('/entries'))!.body.tags).toEqual(['composio']);
    expect(await query.execute({ question: 'colors' }, ctx)).toEqual({ result: 'Graph context' });
  });

  it('include and preload options', () => {
    const tools = mindLocalTools({ apiKey: KEY, include: ['RECALL'], preload: false });
    expect(tools.map((t) => t.slug)).toEqual(['MIND_RECALL']);
    expect(tools[0].preload).toBeUndefined();
  });
});

describe('mindToolkit', () => {
  it('groups the tools under the MIND toolkit', () => {
    const kit = mindToolkit({ apiKey: KEY });
    expect(kit.slug).toBe('MIND');
    expect(kit.preload).toBe(true);
    expect(kit.tools.map((t) => t.slug)).toEqual(['RECALL', 'REMEMBER', 'QUERY']);
  });

  it('Composio maps both forms to the same final slugs (LOCAL_MIND_*)', async () => {
    // buildCustomToolsMap is the SDK's own session-binding step; it lives in an internal chunk.
    const require = createRequire(import.meta.url);
    const dist = dirname(require.resolve('@composio/core'));
    const chunk = readdirSync(dist).find((f) => /^CustomTool-.*\.mjs$/.test(f));
    expect(chunk, 'CustomTool chunk in @composio/core').toBeTruthy();
    const mod = await import(pathToFileURL(join(dist, chunk!)).href);
    const build = Object.values(mod).find((f: any) => typeof f === 'function' && f.name === 'buildCustomToolsMap') as any;
    expect(build).toBeTypeOf('function');
    const fromKit = build([], [mindToolkit({ apiKey: KEY })]);
    const fromTools = build(mindLocalTools({ apiKey: KEY }), []);
    const finals = (m: any) => [...m.byFinalSlug.keys()].sort();
    expect(finals(fromKit)).toEqual(Object.values(MIND_TOOL_SLUGS).sort());
    expect(finals(fromTools)).toEqual(Object.values(MIND_TOOL_SLUGS).sort());
  });
});
