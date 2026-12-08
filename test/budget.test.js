import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { budgetFromRecords, parseBudget, withProposalBudget } from '../src/budget.js';
import { createHarness } from '../src/index.js';
import { createSideHustle, strategyPath } from '../src/side-hustle.js';
import { experimentSummary } from '../web/strategy.js';

const plan = '## 7 天验证\n第一步：花 30 分钟整理问卷。\n观察信号：看是否有人提交。';
const itemized = { steps: [
  { action: '整理问卷', weeklyMinutes: 30, cashCents: 0 },
  { action: '收集提交结果', weeklyMinutes: 10, cashCents: 0 },
] };

test('明确的零预算、人民币小数与每周时间都能从档案读取', () => {
  const text = (value) => ({ text: value });
  assert.deepEqual(budgetFromRecords([text('模拟复盘。每周可投入两小时，预算零元。')]), {
    weeklyMinutes: 120, cashCents: 0,
  });
  assert.deepEqual(budgetFromRecords([
    text('我每周最多半小时，现金预算为50.15元。'),
    text('客户预算200元。对方每周可以投入两小时。'),
    text('本周预算３０．０９元。'),
  ]), { weeklyMinutes: 30, cashCents: 3009 });
  assert.deepEqual(parseBudget({ weeklyMinutes: null, cashCents: 0 }), { cashCents: 0 });
  assert.throws(() => parseBudget({ cashCents: -1 }), /非负整数/);
  assert.throws(() => parseBudget({ weeklyMinutes: 10081 }), /非负整数/);
});

test('预算与正文一致时才生成可显示的本周投入', () => {
  const caps = { weeklyMinutes: 120, cashCents: 0 };
  const proposed = { weeklyMinutes: 30, cashCents: 0 };
  assert.throws(() => withProposalBudget(plan, undefined, caps), /budget 参数/);
  assert.throws(() => withProposalBudget(plan, { ...proposed, weeklyMinutes: 121 }, caps), /超过上限/);
  assert.throws(() => withProposalBudget(plan, { ...proposed, cashCents: 1 }, caps), /超过上限/);
  assert.throws(() => withProposalBudget(plan + '\n## 下一次复盘\n无任何付费、市场、收入或预算数据。', proposed, caps), /正文称现金预算未知/);
  assert.throws(() => withProposalBudget(plan + '\n时间预算：90分钟。', proposed, caps), /预算不一致/);
  assert.throws(() => withProposalBudget(plan + '\n行动：支付10元推广费。', proposed, caps), /累计投入超过/);
  const valid = withProposalBudget(plan + '\n时间预算（上限）：最多2小时。\n不需要支付10元。\n客户的预算未知。\n观察试用者实际支付10元的意愿。', proposed, caps);
  assert.match(experimentSummary(valid).budget, /计划每周时间 30 分钟（上限 每周时间 120 分钟）.*计划现金预算 0 元/);
});

test('核算本周动作的明示花费和累计时间，未来的周次不计入本周', () => {
  const caps = { weeklyMinutes: 30, cashCents: 1000 };
  assert.throws(() => withProposalBudget('## 7 天验证\n第一步：用10元购买材料。', { ...caps, cashCents: 0 }, caps), /累计投入超过.*现金/);
  assert.throws(() => withProposalBudget('## 7 天验证\n第一天花20分钟写问卷。第二天花20分钟汇总。', caps, caps), /累计投入超过.*时间/);
  assert.throws(() => withProposalBudget('## 7 天验证\n第一天支付6元。第二天支出¥6。', caps, caps), /累计投入超过.*现金/);
  assert.throws(() => withProposalBudget('## 7 天验证\n第一步耗时15至35分钟。', caps, caps), /累计投入超过.*时间/);
  assert.throws(() => withProposalBudget(plan + '\n## 30 天路线\n- **第 1 周：**用60分钟准备素材。', caps, caps), /累计投入超过.*时间/);
  assert.match(withProposalBudget(plan + '\n## 30 天路线\n第 1 周：用30分钟完成同一个问卷。\n第 2 周：花60分钟迭代。', caps, caps), /计划每周时间 30 分钟/);
  assert.throws(() => withProposalBudget('## 7 天验证\n连续7天每天花10分钟记录反馈。', caps, caps), /累计投入超过.*时间/);
  assert.throws(() => withProposalBudget('## 7 天验证\n整理问卷需要45分钟。', caps, caps), /累计投入超过.*时间/);
  const noCash = { ...caps, cashCents: 0 };
  assert.throws(() => withProposalBudget('## 7 天验证\n推广费：10元。', noCash, noCash), /累计投入超过.*现金/);
  assert.throws(() => withProposalBudget(plan + '\n## 30 天路线\n| 第1周 | 支付10元印刷 |', noCash, noCash), /累计投入超过.*现金/);
  assert.match(withProposalBudget(plan + '\n客户自行支付10元。\n## 30 天路线\n| 第1周 | 发问卷 |\n| 第2周 | 支付10元印刷 |', noCash, noCash), /计划现金预算 0 元/);
});

test('预算在检查点后续跑时仍生效，审批拒绝使用已经改掉的上限', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-budget-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const journal = await createSideHustle(root);
  await journal.add({ type: 'experience', text: '我把表格整理成了一页模板。每周可投入两小时，预算零元。' });
  const { prompt, ...options } = await journal.prompt();
  assert.deepEqual(options.limits, { weeklyMinutes: 120, cashCents: 0 });
  const propose = (id, content, budget) => ({
    role: 'assistant', content: null, tool_calls: [{
      id, type: 'function', function: {
        name: 'propose_file', arguments: JSON.stringify({ path: strategyPath, content, budget }),
      },
    }],
  });
  const proposed = itemized;
  const first = await createHarness({ root, provider: {
    async complete({ messages, tools }) {
      const schema = tools.find(({ function: fn }) => fn.name === 'propose_file').function.parameters;
      assert.deepEqual(schema.properties.budget.properties.steps.items.required, ['action', 'weeklyMinutes', 'cashCents']);
      if (messages.at(-1).role === 'user') return propose('bad', plan + '\n预算信息未提供。', proposed);
      assert.match(JSON.parse(messages.at(-1).content).error, /正文称现金预算未知/);
      throw new Error('测试中断');
    },
  } });
  const paused = await first.run(prompt, options);
  assert.equal(paused.status, 'model_error');
  assert.deepEqual(paused.turns[0].limits, options.limits);
  assert.equal(paused.turns[0].planContract, 2);
  const resumed = await createHarness({ root, provider: {
    async complete({ messages }) {
      const last = messages.at(-1);
      if (last.tool_call_id === 'bad') return propose('over', plan + '\n第二天用10元购买材料。依据 #1。', proposed);
      if (last.tool_call_id === 'over') {
        assert.match(JSON.parse(last.content).error, /累计投入超过/);
        return propose('safe', plan + '\n依据 #1。', proposed);
      }
      assert.match(JSON.parse(last.content).error, /投入上限已变化/);
      return { role: 'assistant', content: '本周上限已修改，请生成新的草案。' };
    },
  } });
  const draft = await resumed.resume(paused.id);
  assert.equal(draft.status, 'waiting_approval');
  assert.match(draft.pending.after, /计划现金预算 0 元/);
  assert.deepEqual(experimentSummary(draft.pending.after).investment.split('\n'), [
    '整理问卷 · 每周时间 30 分钟 · 现金预算 0 元', '收集提交结果 · 每周时间 10 分钟 · 现金预算 0 元',
  ]);
  await journal.setLimits({ cashCents: 0, weeklyMinutes: 15 });
  const stale = await resumed.decide(draft.id, draft.pending.id, 'approve');
  assert.equal(stale.events.find(({ type }) => type === 'approval.resolved').ok, false);
  await assert.rejects(readFile(join(root, strategyPath)), { code: 'ENOENT' });
  const updated = await journal.prompt();
  assert.deepEqual(updated.limits, { weeklyMinutes: 15, cashCents: 0 });
});

test('按动作生成明细，分段投入相加后核对上限及正文', () => {
  const caps = { weeklyMinutes: 50, cashCents: 0 };
  const valid = withProposalBudget(plan, itemized, caps, true);
  assert.match(experimentSummary(valid).budget, /计划每周时间 40 分钟.*上限 每周时间 50 分钟.*计划现金预算 0 元/);
  assert.match(experimentSummary(valid).action, /30 分钟整理问卷/);
  assert.throws(() => withProposalBudget(plan, itemized, { ...caps, weeklyMinutes: 35 }, true), /超过上限/);
  assert.throws(() => withProposalBudget(plan, { weeklyMinutes: 30, cashCents: 0 }, caps, true), /budget\.steps/);
  assert.throws(() => withProposalBudget(plan, { steps: [{ action: '整理问卷', weeklyMinutes: 30 }] }, caps, true), /投入维度/);
  assert.throws(() => withProposalBudget(plan, { steps: [{ action: '用10元购买材料', weeklyMinutes: 30, cashCents: 0 }] }, caps, true), /累计投入超过/);
  assert.throws(() => withProposalBudget(plan + '\n投入明细：猜测数据。', itemized, caps, true), /省略正文/);
  assert.throws(() => withProposalBudget(plan + '\n- **时间与成本：**预计总用时 50 分钟。', itemized, caps, true), /省略正文/);
  const cashOnly = withProposalBudget('## 7 天验证\n第一步：发送已有指南。', { steps: [{ action: '发送已有指南', cashCents: 0 }] }, { cashCents: 0 }, true);
  assert.equal(experimentSummary(cashOnly).investment, '发送已有指南 · 现金预算 0 元');
});

test('旧规划检查点仍接受当时的预算总额格式', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-legacy-budget-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const interrupted = await createHarness({ root, provider: { async complete() { throw new Error('测试中断'); } } });
  const paused = await interrupted.run('旧版的规划输入', { strategyRevision: 1, limits: { weeklyMinutes: 60 } });
  assert.equal(paused.status, 'model_error');
  const harness = await createHarness({ root, provider: {
    async complete({ tools }) {
      const schema = tools.find(({ function: fn }) => fn.name === 'propose_file').function.parameters;
      assert.deepEqual(schema.properties.budget.required, ['weeklyMinutes']);
      return { role: 'assistant', content: null, tool_calls: [{ id: 'legacy', type: 'function', function: {
        name: 'propose_file', arguments: JSON.stringify({ path: strategyPath, content: plan, budget: { weeklyMinutes: 30 } }),
      } }] };
    },
  } });
  const draft = await harness.resume(paused.id);
  assert.equal(draft.status, 'waiting_approval', draft.error);
  assert.match(experimentSummary(draft.pending.after).budget, /30 分钟/);
  assert.equal(experimentSummary(draft.pending.after).investment, undefined);
});
