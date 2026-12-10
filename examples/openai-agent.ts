// A Composio session with MIND memory next to your other Composio toolkits.
// Needs COMPOSIO_API_KEY, MIND_API_KEY and OPENAI_API_KEY.
import { Composio } from '@composio/core';
import { mindToolkit, MIND_TOOL_SLUGS } from '@astramindapp/composio';

const composio = new Composio();

export async function main(userId = 'user_123') {
  const session = await composio.create(userId, {
    toolkits: ['gmail'],
    experimental: { localToolkits: [mindToolkit()] },
  });

  // Tools in your provider's format (OpenAI by default). Hand them to your model as usual.
  const tools = await session.tools();

  // Or run one directly; local tools execute in this process.
  const remembered = await session.execute(MIND_TOOL_SLUGS.REMEMBER, { text: 'The user prefers morning meetings.' });
  const recalled = await session.execute(MIND_TOOL_SLUGS.RECALL, { query: 'meeting preferences' });
  return { tools, remembered, recalled };
}
