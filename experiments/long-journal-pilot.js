import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const { values } = parseArgs({ options: {
  baseline: { type: 'string' },
  case: { type: 'string', multiple: true },
  repeats: { type: 'string', default: '2' },
  jobs: { type: 'string', default: '2' },
  'brief-style': { type: 'string', default: 'descriptive' },
  'max-steps': { type: 'string' },
} });
if (!values.baseline) throw new Error('Pass --baseline with a checkout of commit 68a8454.');
if (!process.env.DEEPSEEK_API_KEY) throw new Error('Set DEEPSEEK_API_KEY in the process environment.');
const model = process.env.HARNESS_MODEL || 'deepseek-flash';
const repeats = Number(values.repeats);
const jobs = Number(values.jobs);
const maxSteps = values['max-steps'] === undefined ? undefined : Number(values['max-steps']);
if (!Number.isSafeInteger(repeats) || repeats < 1 || repeats > 20
  || !Number.isSafeInteger(jobs) || jobs < 1 || jobs > 6
  || (maxSteps !== undefined && (!Number.isSafeInteger(maxSteps) || maxSteps < 1 || maxSteps > 30))
  || !['descriptive', 'named'].includes(values['brief-style'])) {
  throw new Error('Use --repeats 1–20, --jobs 1–6, --max-steps 1–30 and --brief-style descriptive or named.');
}

const fixtures = {
  compact: { count: 8, historicalId: 3, padding: 1 },
  'many-short': { count: 52, historicalId: 41, padding: 2 },
  dense: { count: 20, historicalId: 18, padding: 25 },
  'old-citation': { count: 56, historicalId: 6, padding: 30, approvedPlan: true },
};
const names = values.case || Object.keys(fixtures);
if (names.some((name) => !Object.hasOwn(fixtures, name))) {
  throw new Error('Available cases: ' + Object.keys(fixtures).join(', '));
}

const variants = [
  ['baseline', pathToFileURL(resolve(values.baseline) + '/')],
  ['on-demand', new URL('../', import.meta.url)],
];

async function trial(name, round, order, variant, checkout) {
  const { count, historicalId, padding, approvedPlan } = fixtures[name];
  const { compatibleProvider, createHarness } = await import(new URL('src/index.js', checkout));
  const { createSideHustle, strategyPath } = await import(new URL('src/side-hustle.js', checkout));
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-live-evidence-'));
  try {
    const journal = await createSideHustle(root);
    for (let id = 1; id < count; id++) {
      const text = id === historicalId
        ? '模拟旧提纲采用情况与面试复盘。' + '先核对岗位、预留时间和提问步骤。'.repeat(padding)
          + '独有事实：一位主管用旧提纲面了两位候选人，最终录用结果未知。'
        : '模拟记录 ' + id + '：' + '行业观察和准备工作尚待验证。'.repeat(padding);
      await journal.add({ type: 'experience', text });
    }
    const latest = '模拟复盘，最新版评分口径只做过本人自检，打分不一致，仍无外部试用。每周最多3小时，现金预算0元。';
    if (approvedPlan) {
      await writeFile(join(root, strategyPath), '<!-- kestrelframe-journal:' + (count - 1)
        + ' -->\n## 优势画像\n此前有一个值得跟进的行为，见档案 #' + historicalId + '。\n');
      const { strategy } = await journal.inspect();
      await journal.recordResult({
        planHash: strategy.hash, requestId: crypto.randomUUID(),
        action: '（模拟）用虚构候选人的回答对新版评分表自检两遍。',
        outcome: latest,
      });
    } else {
      await journal.add({ type: 'experience', text: latest });
    }
    const brief = values['brief-style'] === 'named'
      ? '本次将 #' + historicalId + ' 的旧提纲行为与 #' + count + ' 的新口径自检分别作为判断依据，保留确切使用人数与未知业务结果。'
      : '请从档案查找旧面试提纲的采用行为，把它与新版评分口径的自检分别作为判断依据，保留确切使用人数与未知业务结果。';
    const { prompt, ...options } = await journal.prompt({ brief });
    const provider = compatibleProvider({
      baseUrl: 'https://api.deepseek.com', apiKey: process.env.DEEPSEEK_API_KEY, model, thinking: { type: 'disabled' },
    });
    const harness = await createHarness({ root, provider, maxSteps });
    const started = performance.now();
    let session = await harness.run(prompt, options);
    if (session.status === 'model_error') session = await harness.resume(session.id);
    const elapsedMs = Math.round(performance.now() - started);
    const successes = session.events.filter(({ type }) => type === 'model.completed');
    const inputTokens = successes.map(({ usage }) => usage?.input ?? null);
    const cachedInputTokens = successes.map(({ usage }) => usage?.cacheHit ?? null);
    return {
      case: name, round, order, variant, model, briefStyle: values['brief-style'], maxSteps: maxSteps ?? 12,
      status: session.status, elapsedMs,
      promptCharacters: prompt.length, catalogRecords: options.evidenceIds?.length || 0,
      inputTokens, cachedInputTokens,
      totalInputTokens: inputTokens.length && inputTokens.every(Number.isSafeInteger)
        ? inputTokens.reduce((sum, count) => sum + count, 0) : null,
      evidenceReads: session.events.filter(({ evidenceId }) => evidenceId).map(({ evidenceId, reused }) => ({ evidenceId, reused })),
      toolCalls: session.events.filter(({ type }) => type === 'tool.completed').map(({ name, ok }) => ({ name, ok })),
      errors: session.events.filter(({ type }) => type === 'model.error').map(({ error }) => error),
      draft: session.pending?.after,
    };
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

const pairs = Array.from({ length: repeats }, (_, round) => names.map((name, index) => ({
  name, round: round + 1, order: (round + index) % 2 ? [...variants].reverse() : variants,
}))).flat();
let next = 0;
await Promise.all(Array.from({ length: Math.min(jobs, pairs.length) }, async () => {
  while (next < pairs.length) {
    const { name, round, order } = pairs[next++];
    for (const [index, [variant, checkout]] of order.entries()) {
      console.log(JSON.stringify(await trial(name, round, index + 1, variant, checkout)));
    }
  }
}));
