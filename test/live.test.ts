/**
 * Live round trip against real MIND through the Composio local tools' execute functions
 * (the same functions Composio calls in your process during a session).
 * Skipped unless MIND_TEST_API_KEY is set. Deletes everything it wrote.
 *
 *   MIND_TEST_API_KEY=mind_... npm run test:live
 */
import { afterAll, describe, expect, it } from 'vitest';
import { MindApiError, MindClient, mindToolkit } from '../src/index.js';

const KEY = process.env.MIND_TEST_API_KEY;
const BASE = process.env.MIND_BASE_URL;
const marker = `composiomind${Date.now().toString(36)}`;
const ctx = { userId: 'live-test', execute: async () => ({}) as any, proxyExecute: async () => ({}) as any };

describe.skipIf(!KEY)('live MIND round trip via Composio local toolkit', () => {
  const client = new MindClient({ apiKey: KEY ?? 'unused', baseUrl: BASE });
  const kit = mindToolkit({ client, recallTimeoutMs: 90_000 });
  const tool = Object.fromEntries(kit.tools.map((t) => [t.slug, t]));

  afterAll(async () => {
    const found = await client.searchEntries(marker, 20);
    const ids = found.map((e) => String(e.entry_id ?? e.id)).filter(Boolean);
    for (const id of ids) await client.deleteEntry(id);
    for (const id of ids) {
      const gone = await client.getEntry(id).then(
        () => false,
        (err) => err instanceof MindApiError && (err.status === 404 || err.status === 410),
      );
      expect(gone, `entry ${id} should be deleted`).toBe(true);
    }
    expect(await client.searchEntries(marker, 20)).toHaveLength(0);
  });

  it('REMEMBER saves a fact', async () => {
    const out = await tool.REMEMBER.execute({ text: `Composio MIND check ${marker}: the user's favorite color is amber.` }, ctx);
    expect(out).toMatchObject({ saved: true, id: expect.any(String) });
  });

  it('RECALL finds it right away', async () => {
    const out = (await tool.RECALL.execute({ query: marker }, ctx)) as { result: string };
    expect(out.result).toContain('amber');
  });

  it('QUERY returns graph context', async () => {
    const out = (await tool.QUERY.execute({ question: 'What does MIND know about the user?' }, ctx)) as { result: string };
    expect(out.result.length).toBeGreaterThan(0);
  });
});
