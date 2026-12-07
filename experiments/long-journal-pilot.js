import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: { baseline: { type: 'string' } } });
if (!values.baseline) throw new Error('Pass --baseline with a checkout of commit 68a8454.');
if (!process.env.DEEPSEEK_API_KEY) throw new Error('Set DEEPSEEK_API_KEY in the process environment.');
const model = process.env.HARNESS_MODEL || 'deepseek-flash';

const notes = Array.from({ length: 20 }, (_, index) => {
  const id = index + 1;
  if (id === 18) {
    return '模拟旧提纲采用情况与面试复盘。' + '先核对岗位、预留时间和提问步骤。'.repeat(25)
      + '独有事实：一位主管用旧提纲面了两位候选人，最终录用结果未知。';
  }
  if (id === 20) return '模拟复盘，最新版评分口径只做过本人自检，打分不一致，仍无外部试用。每周最多3小时，现金预算0元。';
  return '模拟记录 ' + id + '：' + '行业观察和准备工作尚待验证。'.repeat(25);
});

const variants = [
  ['baseline', pathToFileURL(resolve(values.baseline) + '/')],
  ['on-demand', new URL('../', import.meta.url)],
];
for (const [variant, checkout] of variants) {
  const { compatibleProvider, createHarness } = await import(new URL('src/index.js', checkout));
  const { createSideHustle } = await import(new URL('src/side-hustle.js', checkout));
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-live-evidence-'));
  try {
    const journal = await createSideHustle(root);
    for (const text of notes) await journal.add({ type: 'experience', text });
    const { prompt, ...options } = await journal.prompt({
      brief: '本次将 #18 的旧提纲行为与 #20 的新口径自检分别作为判断依据，保留确切使用人数与未知业务结果。',
    });
    const provider = compatibleProvider({
      baseUrl: 'https://api.deepseek.com', apiKey: process.env.DEEPSEEK_API_KEY, model, thinking: { type: 'disabled' },
    });
    const harness = await createHarness({ root, provider, maxSteps: 6 });
    let session = await harness.run(prompt, options);
    if (session.status === 'model_error') session = await harness.resume(session.id);
    const inputTokens = session.events.filter(({ type }) => type === 'model.completed').map(({ usage }) => usage?.input ?? null);
    console.log(JSON.stringify({
      variant, model, status: session.status, promptCharacters: prompt.length, inputTokens,
      totalInputTokens: inputTokens.length && inputTokens.every(Number.isSafeInteger)
        ? inputTokens.reduce((sum, count) => sum + count, 0) : null,
      evidenceReads: session.events.filter(({ evidenceId }) => evidenceId).map(({ evidenceId, reused }) => ({ evidenceId, reused })),
      draft: session.pending?.after,
    }));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
