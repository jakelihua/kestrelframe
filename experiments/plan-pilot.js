import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compatibleProvider, createHarness } from '../src/index.js';
import { createSideHustle, strategyPath } from '../src/side-hustle.js';
import { decisionBrief } from '../src/experiment-design.js';
import { strategySections } from '../web/strategy.js';

if (!process.env.DEEPSEEK_API_KEY) throw new Error('Set DEEPSEEK_API_KEY in the process environment.');
const model = process.env.HARNESS_MODEL || 'deepseek-flash';
const provider = compatibleProvider({
  baseUrl: 'https://api.deepseek.com',
  apiKey: process.env.DEEPSEEK_API_KEY,
  model,
  thinking: { type: 'disabled' },
});
const cases = JSON.parse(await readFile(new URL('./plan-cases.json', import.meta.url), 'utf8'));

async function trial(fixture, variant) {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-pilot-'));
  try {
    const dossier = await createSideHustle(root);
    for (const [type, text] of fixture.entries) await dossier.add({ type, text });
    if (fixture.prior) {
      await writeFile(join(root, strategyPath), '<!-- kestrelframe-journal:1 -->\n' + fixture.prior + '\n');
    }
    const harness = await createHarness({ root, provider, maxSteps: 12 });
    const { prompt, ...options } = await dossier.prompt({ brief: variant === 'B' ? decisionBrief : '' });
    const start = performance.now();
    const result = await harness.run(prompt, options);
    const after = result.pending?.after;
    return {
      case: fixture.id,
      variant,
      status: result.status,
      steps: result.turns[0].steps,
      durationMs: Math.round(performance.now() - start),
      characters: after?.length ?? null,
      experiment: after ? strategySections(after).find(({ id }) => id === 'experiment')?.text : null,
      proposal: after ?? null,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const results = [];
for (let index = 0; index < cases.length; index += 2) {
  const block = cases.slice(index, index + 2).flatMap((fixture, offset) => {
    const variants = offset === 0 ? ['A', 'B'] : ['B', 'A'];
    return variants.map((variant) => trial(fixture, variant));
  });
  results.push(...await Promise.all(block));
}
console.log(JSON.stringify({ model, results }, null, 2));
