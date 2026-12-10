# mind-composio

Long-term memory for [Composio](https://composio.dev) agents, backed by [MIND](https://m-i-n-d.ai).

`@astramindapp/composio` adds MIND to a Composio session as a **local toolkit**. Your agent gets three tools next to Gmail, GitHub, Slack and the rest:

| Tool the agent sees | What it does |
| --- | --- |
| `LOCAL_MIND_RECALL` | Looks up saved facts, preferences, people, projects and past decisions before answering. |
| `LOCAL_MIND_REMEMBER` | Saves a fact the user asks it to keep, as a private MIND entry. |
| `LOCAL_MIND_QUERY` | Pulls broader context from the user's MIND knowledge graph. |

Memories go into your MIND knowledge graph. Your other agents that use MIND, such as Claude, Cursor, CopilotKit, Mastra, Vapi and Retell, can read the same facts.

Local tools run in your own process, so the MIND API key never goes to Composio. They work with every Composio provider: OpenAI, Anthropic, Vercel AI SDK, LangChain, Mastra and the rest.

## Install

```bash
npm install @astramindapp/composio @composio/core zod
```

Get a MIND API key at [m-i-n-d.ai](https://m-i-n-d.ai) → Settings → Developer → API Keys:

```bash
MIND_API_KEY=mind_...
COMPOSIO_API_KEY=...
```

## Use

```ts
import { Composio } from '@composio/core';
import { mindToolkit, MIND_TOOL_SLUGS } from '@astramindapp/composio';

const composio = new Composio();

const session = await composio.create('user_123', {
  toolkits: ['gmail'],
  experimental: { localToolkits: [mindToolkit()] },
});

const tools = await session.tools(); // MIND tools included, in your provider's format

// Or run one directly
await session.execute(MIND_TOOL_SLUGS.REMEMBER, { text: 'The user prefers morning meetings.' });
const { data } = await session.execute(MIND_TOOL_SLUGS.RECALL, { query: 'meeting preferences' });
```

Prefer standalone tools over a toolkit? `mindLocalTools()` returns the same three tools, with the same final slugs:

```ts
const session = await composio.create('user_123', {
  experimental: { localTools: mindLocalTools() },
});
```

Tell the agent when to use them, for example in its system prompt:

> You have long-term memory. Call LOCAL_MIND_RECALL before answering anything the user expects you to know. When the user shares something worth keeping, call LOCAL_MIND_REMEMBER with one complete sentence.

## Options

`mindToolkit(options)` and `mindLocalTools(options)` take the same options:

| Option | Default | What it does |
| --- | --- | --- |
| `apiKey` | `MIND_API_KEY` env | MIND API key. |
| `baseUrl` | `MIND_BASE_URL` env, else `https://m-i-n-d.ai` | MIND API base URL. |
| `include` | all three | Pick tools, for example `['RECALL']` for a read-only agent. |
| `preload` | `true` | Include the tools in `session.tools()` directly, without a search step. |
| `tags` | `['agent-memory']` | Tags added to every remembered entry. |
| `recallTimeoutMs` | 20000 | Recall answers with whatever has arrived by this time. |
| `maxChars` | 4000 | Longest recall or query result the model sees. |
| `client` / `memory` | | Pass your own `MindClient` or `createMindMemory()` instance. |

### Per-user memory

Each MIND API key is one person's memory. Composio sessions are per user, so build the toolkit with that user's MIND key when you create their session:

```ts
composio.create(userId, { experimental: { localToolkits: [mindToolkit({ apiKey: mindKeyFor(userId) })] } });
```

## How it works

- **remember**: `POST /developer/v1/entries`. The whole fact is used as the title (up to 160 characters) so search results carry it.
- **recall**: keyword search over entries (sees a new fact right away) and graph retrieval, in parallel. It returns whatever arrives before the timeout.
- **query**: `POST /developer/v1/query` with `retrieve_only: true`. This returns graph context without running MIND's own LLM, so it costs 0 credits.

Composio local tools are still marked `experimental_` in `@composio/core` (0.34). This package follows that API and pins the peer range to `>=0.34.0 <1`.

## Develop

```bash
npm install
npm test                                      # unit tests, incl. Composio's own session-binding step
MIND_TEST_API_KEY=mind_... npm run test:live  # live round trip against MIND; deletes what it writes
npm run build
```

## License

MIT
