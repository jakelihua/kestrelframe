import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHarness } from '../src/index.js';
import { createSideHustle, strategyPath } from '../src/side-hustle.js';

const root = await mkdtemp(join(tmpdir(), 'kestrelframe-context-'));
const reply = { role: 'assistant', content: 'A'.repeat(1800) };

try {
  let captured;
  const harness = await createHarness({
    root,
    provider: {
      async complete({ messages }) {
        captured = messages;
        return reply;
      },
    },
  });
  const prompt = (turn) => `Turn ${turn}: ` + 'U'.repeat(1800);
  let session = await harness.run(prompt(1));
  for (let turn = 2; turn <= 100; turn++) {
    session = await harness.resume(session.id, prompt(turn));
  }
  assert.equal(session.status, 'completed');
  const fullHistory = [
    ...session.system,
    ...session.turns.slice(0, -1).flatMap(({ messages }) => messages),
    session.turns.at(-1).messages[0],
  ];
  assert.deepEqual(captured.filter(({ role }) => role === 'user').map(({ content }) => content),
    [97, 98, 99, 100].map(prompt));
  const conversationCharacters = JSON.stringify(captured).length;

  const toolData = 'D'.repeat(60_000);
  const toolHarness = await createHarness({
    root,
    tools: {
      long_result: {
        description: 'Return a fixed-size fixture.',
        parameters: { type: 'object', properties: {} },
        run: () => toolData,
      },
    },
    provider: {
      async complete({ messages }) {
        if (messages.at(-1).role === 'tool') {
          captured = messages;
          return reply;
        }
        return {
          role: 'assistant',
          content: null,
          tool_calls: [{ type: 'function', id: 'fixture-call', function: { name: 'long_result', arguments: '{}' } }],
        };
      },
    },
  });
  assert.equal((await toolHarness.run('Run the fixture tool.')).status, 'completed');
  const toolMessage = captured.at(-1);
  assert.equal(toolMessage.tool_call_id, 'fixture-call');
  const toolResult = JSON.parse(toolMessage.content);
  assert.equal(toolResult.truncated, true);
  assert.equal(toolResult.preview.length, 8000);

  const journal = await createSideHustle(root);
  for (let id = 1; id <= 30; id++) {
    await journal.add({ type: 'experience', text: `Synthetic observation ${id}` });
  }
  const planExcerpt = 'Approved plan ' + 'P'.repeat(4586);
  await writeFile(join(root, strategyPath), `<!-- kestrelframe-journal:29 -->\n${planExcerpt}Beyond excerpt\n`);
  const reopened = await createSideHustle(root);
  const planning = await reopened.prompt();
  const ids = Array.from(planning.prompt.matchAll(/^{"id":(\d+),/gm), ([, id]) => Number(id));
  assert.deepEqual(ids, Array.from({ length: 20 }, (_, index) => index + 11));
  assert.ok(planning.prompt.includes(JSON.stringify(planExcerpt)));
  assert.ok(!planning.prompt.includes('Beyond excerpt'));
  assert.equal((await reopened.inspect()).entries.length, 30);

  console.log(JSON.stringify({
    conversation: {
      turn: 100,
      fullMessagesJsonCharacters: JSON.stringify(fullHistory).length,
      actualMessagesJsonCharacters: conversationCharacters,
    },
    tool: {
      fullContentCharacters: JSON.stringify({ ok: true, data: toolData }).length,
      actualContentCharacters: toolMessage.content.length,
    },
    memory: { savedEntries: 30, entriesInPrompt: ids.length, priorPlanCharacters: planExcerpt.length },
  }, null, 2));
} finally {
  await rm(root, { recursive: true, force: true });
}
