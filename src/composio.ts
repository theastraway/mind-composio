/**
 * MIND memory as Composio local tools.
 *
 *  - `mindToolkit()`    → one local toolkit "MIND" with RECALL, REMEMBER and QUERY
 *                         (the agent sees LOCAL_MIND_RECALL, LOCAL_MIND_REMEMBER, LOCAL_MIND_QUERY).
 *  - `mindLocalTools()` → the same three tools as standalone local tools (same final slugs).
 *
 * Bind either to a session:
 *   composio.create(userId, { experimental: { localToolkits: [mindToolkit()] } })
 *   composio.create(userId, { experimental: { localTools: mindLocalTools() } })
 *
 * Local tools run in your process. The MIND API key never leaves your server.
 */
import { experimental_createTool, experimental_createToolkit, type LocalTool, type LocalToolkit } from '@composio/core';
import { z } from 'zod';
import { createMindMemory, type MindMemory, type MindMemoryOptions } from './memory.js';

export type MindToolKey = 'RECALL' | 'REMEMBER' | 'QUERY';

export interface MindComposioOptions extends MindMemoryOptions {
  /** Use an existing memory instead of building one. */
  memory?: MindMemory;
  /** Which tools to include. Default: all three. */
  include?: MindToolKey[];
  /** Include the tools in session.tools() without a search step. Default true. */
  preload?: boolean;
}

/** Final slugs the agent sees, for routing or allow-lists. */
export const MIND_TOOL_SLUGS = {
  RECALL: 'LOCAL_MIND_RECALL',
  REMEMBER: 'LOCAL_MIND_REMEMBER',
  QUERY: 'LOCAL_MIND_QUERY',
} as const;

const recallParams = z.object({
  query: z.string().min(1).describe('What to look up, as a short question or keywords.'),
});
const rememberParams = z.object({
  text: z.string().min(1).describe('The fact to remember, as one complete sentence.'),
  title: z.string().optional().describe('Optional short title. Defaults to the fact itself.'),
});
const queryParams = z.object({
  question: z.string().min(1).describe('The topic or question to get context for.'),
});

function specs(memory: MindMemory) {
  return {
    RECALL: {
      name: 'Recall from MIND memory',
      description:
        "Look up the user's long-term memory (MIND): saved facts, preferences, people, projects and past decisions. Use it before answering anything the user expects you to already know.",
      inputParams: recallParams,
      execute: async ({ query }: z.infer<typeof recallParams>, ctx?: { signal?: AbortSignal }) => ({
        result: await memory.recall(query, { signal: ctx?.signal }),
      }),
    },
    REMEMBER: {
      name: 'Remember in MIND memory',
      description:
        "Save a fact to the user's long-term memory (MIND): a preference, a decision, a detail about a person or project, or a follow-up. Use it when the user asks you to remember something or shares something worth keeping. Write one complete, self-contained sentence.",
      inputParams: rememberParams,
      execute: async ({ text, title }: z.infer<typeof rememberParams>) => {
        const saved = await memory.remember(text, { title });
        return { saved: true, id: saved.id, title: saved.title };
      },
    },
    QUERY: {
      name: 'Query MIND knowledge graph',
      description:
        "Ask the user's MIND knowledge graph for context on a topic: related people, projects, documents and decisions. Use it for broader background than a single remembered fact.",
      inputParams: queryParams,
      execute: async ({ question }: z.infer<typeof queryParams>, ctx?: { signal?: AbortSignal }) => ({
        result: await memory.query(question, { signal: ctx?.signal }),
      }),
    },
  };
}

const ORDER: MindToolKey[] = ['RECALL', 'REMEMBER', 'QUERY'];

function build(options: MindComposioOptions, slugPrefix: string): LocalTool[] {
  const memory = options.memory ?? createMindMemory(options);
  const all = specs(memory);
  const keys = options.include?.length ? ORDER.filter((k) => options.include!.includes(k)) : ORDER;
  return keys.map((key) => {
    const s = all[key];
    return experimental_createTool(`${slugPrefix}${key}`, {
      name: s.name,
      description: s.description,
      inputParams: s.inputParams as z.ZodObject<any>,
      execute: s.execute as any,
      ...(options.preload === false ? {} : { preload: true }),
    });
  });
}

/** The three MIND tools as standalone Composio local tools (LOCAL_MIND_RECALL, ...). */
export function mindLocalTools(options: MindComposioOptions = {}): LocalTool[] {
  return build(options, 'MIND_');
}

/** A Composio local toolkit "MIND" holding the three tools (LOCAL_MIND_RECALL, ...). */
export function mindToolkit(options: MindComposioOptions = {}): LocalToolkit {
  const { preload, ...rest } = options;
  return experimental_createToolkit('MIND', {
    name: 'MIND memory',
    description: "Long-term memory and knowledge graph for the user (MIND, m-i-n-d.ai): recall, remember and query.",
    tools: build({ ...rest, preload: false }, ''),
    ...(preload === false ? {} : { preload: true }),
  });
}
