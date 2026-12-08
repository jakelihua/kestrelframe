import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createHarness } from '../src/index.js';
import { createSideHustle } from '../src/side-hustle.js';
import { reviewDiff } from '../web/diff.js';
import { actionRoute, citedRecords, experimentSummary, experimentWarning, investmentSummary, resultFacts, strategySections } from '../web/strategy.js';

test('本周实验摘要保留获批计划中的目标、预算、动作和观察信号', () => {
  const experiment = [
    '- **实验目标**：确认一位读者能否用指南完成配置。',
    '- **时间预算（上限）**：40 分钟。',
    '- **下一步**：请一位读者试用。',
    '- **行动标题**：请一位读者试配置',
    '- **验证指标**：是否独立完成配置。',
  ].join('\n');
  const content = '## 7 天实验\n' + experiment + '\n## 30 天路线\n- **时间预算**：8 小时。';
  assert.deepEqual(experimentSummary(content), {
    text: experiment,
    title: '确认一位读者能否用指南完成配置。',
    budget: '40 分钟。',
    action: '请一位读者试用。',
    actionTitle: '请一位读者试配置',
    signal: '是否独立完成配置。',
  });
  assert.equal(experimentSummary('## 旧版规划\n请一位读者试用。'), null);
  assert.deepEqual(experimentSummary('## 本周实验\n请一位读者试用。'), { text: '请一位读者试用。' });
});

test('副业路线只展示原稿支持的阶段、优先动作和记录编号', () => {
  const content = [
    '## 方向排序', '**1. 新人上手指南**',
    '## 7 天验证', '- **交付物**：一页指南。', '- **第一步**：问一位负责人最常被新人问到的流程。',
    '- **继续**：对方能说出一个具体流程。',
    '## 30 天路线', '- 第三周：请试用过的人复用。', '- **第 2 周：**拿到流程原话后做样例。',
    '```', '- 第 4 周：示例。', '```',
    '## 优势画像', '把流程讲清楚 #1、#2，参考 #1。',
  ].join('\n');
  const route = actionRoute(content);
  assert.equal(route.direction, '新人上手指南');
  assert.deepEqual(route.weeks, [
    { week: 2, text: '拿到流程原话后做样例。' },
    { week: 3, text: '请试用过的人复用。' },
  ]);
  assert.equal(experimentSummary(content).action, '问一位负责人最常被新人问到的流程。');
  assert.equal(experimentSummary(content).condition, '对方能说出一个具体流程。');
  assert.deepEqual(citedRecords(route.sections.strengths), [1, 2]);
  const legacy = { text: '我实际做了什么：发出邀请。\n对方实际做了什么：零回复。' };
  assert.deepEqual(resultFacts(legacy), { action: '发出邀请。', outcome: '零回复。' });
  assert.deepEqual(resultFacts({ ...legacy, experiment: { action: '面谈', outcome: '确认了一个问题' } }),
    { action: '面谈', outcome: '确认了一个问题' });
});

test('行动卡保留有引号和冒号的多行第一步，以及继续和停止条件', () => {
  const content = [
    '## 7 天验证',
    '实验目标：确认是否有人照着卡片操作。',
    '- **交付物**：一张步骤卡。',
    '第一步：',
    '1. 加一句「花你 2 分钟：做到第几步就回我第几步」。',
    '2. 私发给原试用者，不索取客户资料。',
    '时间预算：分多次 10 分钟完成。',
    '观察信号：',
    '- 是否明确说已照做。',
    '- 是否指出一个具体卡点。',
    '- **判定范围**：确认实际试用，付费意愿仍待验证。',
    '继续：至少一人明确说照做。',
    '停止（证据不足时）：仍只有客套回复，就先暂停。',
    '## 30 天路线',
    '第 1 周：不扩量。',
    '## 下一次复盘',
    '- **为什么调整**：只有礼貌回复，没有人确认使用。',
  ].join('\n');
  const summary = experimentSummary(content);
  assert.equal(summary.action, [
    '1. 加一句「花你 2 分钟：做到第几步就回我第几步」。',
    '2. 私发给原试用者，不索取客户资料。',
  ].join('\n'));
  assert.equal(summary.signal, '- 是否明确说已照做。\n- 是否指出一个具体卡点。');
  assert.equal(summary.scope, '确认实际试用，付费意愿仍待验证。');
  assert.equal(summary.condition, '至少一人明确说照做。');
  assert.equal(summary.stop, '仍只有客套回复，就先暂停。');
  assert.equal(summary.reason, '只有礼貌回复，没有人确认使用。');
});

test('审批标记改前改后与同版复测不同，同时允许用同一测试方法', () => {
  const title = '补写打分锚点前后各打一次';
  assert.match(experimentWarning({ title, signal: '在 v2 上打两次' }), /实验步骤待澄清/);
  assert.match(experimentWarning({ title: '用同一版新版评分表，在补写打分锚点前后各打一次分，确认两次分数是否一致', signal: '在 v2 上两次打分' }), /实验步骤待澄清/);
  assert.equal(experimentWarning({ title, signal: '补写评分标准前后各打一次' }), '');
  assert.equal(experimentWarning({ title: '用同一版评分表打两次', signal: '用新版打两次' }), '');
});

test('逐行审查展示行号、增删和末尾换行变化', () => {
  assert.deepEqual(reviewDiff('one\nold\nlast\n', 'one\nnew\nlast'), {
    added: 2,
    removed: 2,
    rows: [
      { type: 'same', text: 'one\n', before: 1, after: 1 },
      { type: 'remove', text: 'old\n', before: 2 },
      { type: 'remove', text: 'last\n', before: 3 },
      { type: 'add', text: 'new\n', after: 2 },
      { type: 'add', text: 'last', after: 3 },
    ],
  });
  assert.equal(reviewDiff('a\n'.repeat(501), 'b\n'.repeat(501)), null);
  assert.equal(reviewDiff(null, 'new\n').rows[0].after, 1);
});

test('档案并发时防止丢数据，并从上次批准的规划出发', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-journal-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  const results = await Promise.allSettled([
    dossier.add({ type: 'idea', text: '用工作流模板解决重复填报' }),
    dossier.add({ type: 'feedback', text: '两位同事问我能否把模板分享给他们' }),
  ]);
  assert.ok(results.some(({ status }) => status === 'fulfilled'));
  for (const [index, item] of results.entries()) {
    if (item.status === 'rejected') {
      assert.match(item.reason.message, /正在运行/);
      await dossier.add({ type: 'review', text: '补记 #' + index });
    }
  }
  const persisted = await (await createSideHustle(root)).inspect();
  assert.deepEqual(persisted.entries.map(({ id }) => id), [1, 2]);
  const prompt = await dossier.prompt();
  assert.equal(prompt.strategyRevision, 2);
  assert.match(prompt.prompt, /不要编造市场数据/);
  assert.match(prompt.prompt, /kestrelframe-journal:2/);
});

test('Web 实时发送存档检查点，规划受限并在审批后才可读', { timeout: 10000 }, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-web-'));
  const gate = Promise.withResolvers();
  let requests = 0;
  let completion;
  const model = createServer(async (req, res) => {
    let payload = '';
    for await (const chunk of req) payload += chunk;
    const body = JSON.parse(payload);
    requests++;
    if (!body.tools) {
      assert.match(body.messages[0].content, /interview coach/);
      completion = { content: '别人最近一次是为了什么来找你？' };
    } else if (requests === 1) {
      res.destroy();
      return;
    } else if (requests === 2) {
      assert.deepEqual(body.tools.map((tool) => tool.function.name), ['update_plan', 'propose_file']);
      assert.match(body.messages.at(-1).content, /PRIVATE_EVIDENCE/);
      assert.match(body.messages.at(-1).content, /用户选择从记录 #1 开始/);
      await gate.promise;
      completion = {
        content: null,
        tool_calls: [{
          id: 'proposal', type: 'function',
          function: { name: 'propose_file', arguments: JSON.stringify({ path: 'side-hustle-strategy.md', content: '## 优势画像\n见记录 #1' }) },
        }],
        reasoning_content: 'PRIVATE_REASONING',
      };
    } else {
      assert.equal(JSON.parse(body.messages.at(-1).content).data.status, 'written');
      completion = { content: '已写入规划。' };
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: completion }] }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  const child = spawn(process.execPath, [fileURLToPath(new URL('../src/web.js', import.meta.url)), '--root', root, '--port', '0'], {
    env: { ...process.env, HARNESS_BASE_URL: 'http://127.0.0.1:' + model.address().port, HARNESS_API_KEY: '', HARNESS_MODEL: 'mock-portfolio' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  t.after(async () => {
    gate.resolve();
    child.kill();
    model.close();
    model.closeAllConnections();
    await rm(root, { recursive: true, force: true });
  });
  const [ready] = await once(child.stdout, 'data');
  const base = String(ready).match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  const headers = { 'X-Local-Harness': '1', 'Content-Type': 'application/json' };
  const saved = await fetch(base + '/api/side-hustle', { method: 'POST', headers, body: JSON.stringify({ type: 'experience', text: 'PRIVATE_EVIDENCE' }) });
  assert.equal(saved.status, 201);
  const run = await fetch(base + '/api/side-hustle/plan?focus=1', { method: 'POST', headers: { ...headers, Accept: 'application/x-ndjson' } });
  const reader = run.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /"type":"checkpoint"/);
  assert.match(first, /"status":"running"/);
  assert.doesNotMatch(first, /PRIVATE_EVIDENCE/);
  gate.resolve();
  let stream = first;
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    stream += new TextDecoder().decode(value);
  }
  assert.doesNotMatch(stream, /PRIVATE_EVIDENCE|PRIVATE_REASONING/);
  const stopped = JSON.parse(stream.trimEnd().split('\n').at(-1)).session;
  assert.equal(stopped.status, 'model_error');
  assert.match(stopped.error, /fetch failed/);
  assert.equal((await (await fetch(base + '/api/side-hustle', { headers })).json()).entries[0].text, 'PRIVATE_EVIDENCE');
  const resumed = await fetch(base + '/api/sessions/' + stopped.id + '/resume', { method: 'POST', headers, body: '{}' });
  const done = await resumed.json();
  assert.equal(done.id, stopped.id);
  assert.equal(done.status, 'waiting_approval');
  assert.match(done.pending.after, /^<!-- kestrelframe-journal:1 -->/);
  assert.equal((await (await fetch(base + '/api/side-hustle', { headers })).json()).strategy, null);
  const resolved = await fetch(base + '/api/sessions/' + done.id + '/decision', {
    method: 'POST', headers, body: JSON.stringify({ approvalId: done.pending.id, decision: 'approve' }),
  });
  assert.equal((await resolved.json()).status, 'completed');
  assert.match(await readFile(join(root, 'side-hustle-strategy.md'), 'utf8'), /优势画像/);
  const final = await (await fetch(base + '/api/side-hustle', { headers })).json();
  assert.equal(final.strategy.revision, 1);
  assert.equal(final.strategy.content, '## 优势画像\n见记录 #1');
  assert.match(final.strategy.hash, /^[a-f0-9]{64}$/);
  const coach = await fetch(base + '/api/sessions', {
    method: 'POST', headers, body: JSON.stringify({ prompt: '我想从我的经历找一个副业方向', mode: 'coach' }),
  });
  const interview = await coach.json();
  assert.equal(interview.mode, 'coach');
  assert.equal(interview.messages.at(-1).content, '别人最近一次是为了什么来找你？');
  const source = { sessionId: interview.id, turn: 0 };
  for (let index = 0; index < 2; index++) {
    const response = await fetch(base + '/api/side-hustle', {
      method: 'POST', headers, body: JSON.stringify({ type: 'experience', text: '手动确认的访谈摘录', source }),
    });
    assert.equal(response.status, 201);
    assert.deepEqual((await response.json()).source, source);
  }
  const journal = (await (await fetch(base + '/api/side-hustle', { headers })).json()).entries;
  assert.equal(journal.length, 2);
  assert.deepEqual(journal.at(-1).source, source);
  for (let index = 1; index <= 3; index++) {
    const response = await fetch(base + '/api/sessions/' + interview.id + '/resume', {
      method: 'POST', headers, body: JSON.stringify({ prompt: '访谈补充 ' + index }),
    });
    assert.equal((await response.json()).status, 'completed');
  }
  const capture = (turn, turns) => fetch(base + '/api/side-hustle', {
    method: 'POST', headers, body: JSON.stringify({
      type: 'experience', text: '手动确认的更多摘录', source: { sessionId: interview.id, turn, turns },
    }),
  });
  const batch = await capture(3, [1, 3]);
  assert.equal(batch.status, 201);
  const batchEntry = await batch.json();
  assert.deepEqual(batchEntry.source, { sessionId: interview.id, turn: 3, turns: [1, 3] });
  assert.equal((await (await capture(3, [1, 3])).json()).id, batchEntry.id);
  assert.match((await (await capture(1)).json()).error, /有发言已存档/);
  assert.match((await (await capture(8, [2, 8])).json()).error, /未找到这条访谈记录的来源/);
  assert.equal((await capture(2)).status, 201);
  const result = await fetch(base + '/api/side-hustle/result', {
    method: 'POST', headers, body: JSON.stringify({
      requestId: randomUUID(), planHash: final.strategy.hash,
      action: '发出三份试用邀请', outcome: '没有收到回复',
    }),
  });
  assert.equal(result.status, 201);
  const savedResult = await result.json();
  assert.equal(savedResult.type, 'review');
  assert.equal(savedResult.experiment.planHash, final.strategy.hash);
  assert.equal(savedResult.experiment.planRevision, 1);
  assert.equal(savedResult.experiment.action, '发出三份试用邀请');
  assert.equal(savedResult.experiment.outcome, '没有收到回复');
  const refreshed = await (await fetch(base + '/api/side-hustle', { headers })).json();
  assert.equal(refreshed.strategy.revision, 1);
  assert.equal(refreshed.entries.at(-1).id, savedResult.id);
  assert.deepEqual(resultFacts(refreshed.entries.at(-1)), { action: '发出三份试用邀请', outcome: '没有收到回复' });


});

test('策略默认把本周计划放在首位，并保留原始完整稿', () => {
  const content = '# 策略\n## 优势画像\n拆解流程 #1\n\`\`\`\n## 30 天路线\n\`\`\`\n## 7 天验证\n联系一位用户\n## 下一次复盘\n记录对方是否试用';
  const tabs = strategySections(content);
  assert.deepEqual(tabs.map(({ id }) => id), ['experiment', 'strengths', 'review', 'full']);
  assert.equal(tabs[0].text, '联系一位用户');
  assert.equal(tabs.at(-1).text, content);
  assert.deepEqual(strategySections('旧稿没有标准标题'), [{ id: 'full', label: '完整规划', text: '旧稿没有标准标题' }]);
});

test('副业访谈跨轮保持单问指导和无工具权限', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-coach-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  let calls = 0;
  const harness = await createHarness({
    root,
    provider: {
      async complete({ messages, tools }) {
        assert.deepEqual(tools, []);
        assert.match(messages[0].content, /ask one useful question/);
        assert.equal(messages.filter(({ role }) => role === 'user').length, ++calls);
        return { role: 'assistant', content: '是哪一次？' };
      },
    },
  });
  const started = await harness.run('我想做副业', { mode: 'coach' });
  const resumed = await harness.resume(started.id, '我曾帮同事做使用指南');
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.mode, 'coach');
  assert.equal(calls, 2);
});

test('更新规划把上一版引用的历史证据和新实验结果放进同一提示词', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  await dossier.add({ type: 'experience', text: '模拟经历：主管已经拿旧提纲面了两人，随后回来问怎么评分。录用结果未知。' });
  for (let index = 0; index < 24; index++) {
    await dossier.add({ type: 'idea', text: '补记 ' + index });
  }
  const file = join(root, 'side-hustle-strategy.md');
  const plan = '<!-- kestrelframe-journal:25 -->\n## 优势画像\n主管使用过旧提纲 #1。\n';
  await writeFile(file, plan);
  const { strategy } = await dossier.inspect();
  await dossier.recordResult({
    requestId: randomUUID(), planHash: strategy.hash,
    action: '用虚构回答自测新版评分表', outcome: '两次评分不一致，新版没有第三方试用',
  });
  const { prompt, evidenceIds } = await dossier.prompt();
  assert.match(prompt, /"id":1,.*主管已经拿旧提纲面了两人/);
  assert.match(prompt, /"id":26,.*新版没有第三方试用/);
  assert.match(prompt, /不得把新版尚未试用写成旧提纲从未使用/);
  assert.deepEqual(Array.from(prompt.matchAll(/^{"id":(\d+),/gm), ([, id]) => Number(id)), [1, 26]);
  assert.equal(evidenceIds, undefined);
  await writeFile(file, plan + '\n这份文件在复盘后曾被编辑。\n');
  const edited = await dossier.prompt();
  assert.equal([...edited.prompt.matchAll(/^{"id":/gm)].length, 20);
  await writeFile(file, plan);
  await dossier.add({ type: 'feedback', text: '复盘后又出现了需要纳入规划的新反馈。' });
  const followUp = await dossier.prompt();
  assert.match(followUp.prompt, /"id":27,.*复盘后又出现/);
  assert.match(followUp.prompt, /"id":1,.*主管已经拿旧提纲面了两人/);
});

test('档案条数多但近期原文够短时直接读取，并补入明确指定的早期证据', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-compact-read-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  for (let index = 1; index <= 52; index++) {
    await dossier.add({ type: 'experience', text: '简短档案 ' + index });
  }
  const { prompt, evidenceIds } = await dossier.prompt({ brief: '结合 #2 和 #41。' });
  assert.equal(evidenceIds, undefined);
  assert.match(prompt, /^{"id":2,.*简短档案 2/gm);
  assert.match(prompt, /^{"id":41,.*简短档案 41/gm);
  assert.match(prompt, /^{"id":52,.*简短档案 52/gm);
  const focused = await dossier.prompt({ focusId: 2 });
  assert.match(focused.prompt, /用户选择从记录 #2 开始拟定一项本周实验/);
  assert.match(focused.prompt, /^{"id":2,.*简短档案 2/gm);
  await assert.rejects(dossier.prompt({ focusId: 999 }), /这条档案记录无法读取/);
  await writeFile(join(root, 'side-hustle-strategy.md'),
    '<!-- kestrelframe-journal:51 -->\n## 优势画像\n档案 #2、#3 与 #4 提供不同证据。\n');
  const update = await dossier.prompt();
  assert.match(update.prompt, /^#4 经验 "简短档案 4"/m);
  assert.ok(update.evidenceIds.includes(4));
});

test('只使用直接提供的记录，旧检查点从原提示词恢复内嵌编号', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-inline-evidence-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  for (let id = 1; id <= 25; id++) {
    await dossier.add({ type: 'experience', text: '第 ' + id + ' 条短记录。' });
  }
  const { prompt, ...options } = await dossier.prompt();
  assert.equal(options.evidenceIds, undefined);
  assert.deepEqual(options.inlineEvidenceIds, Array.from({ length: 20 }, (_, i) => i + 6));
  const proposal = (id, citations) => ({
    role: 'assistant', content: null, tool_calls: [{
      id, type: 'function', function: {
        name: 'propose_file', arguments: JSON.stringify({
          path: 'side-hustle-strategy.md', content: '## 优势画像\n依据 ' + citations,
        }),
      },
    }],
  });

  for (const legacy of [false, true]) {
    const before = await createHarness({ root, provider: {
      async complete({ messages }) {
        if (messages.at(-1).role === 'user') return proposal('bad', '#25#1、#88');
        assert.match(JSON.parse(messages.at(-1).content).error, /未核对的引用：#1、#88$/);
        throw new Error('暂停后恢复');
      },
    } });
    const paused = await before.run(prompt, options);
    assert.equal(paused.status, 'model_error');
    assert.equal(paused.pending, undefined);
    assert.deepEqual(paused.turns[0].inlineEvidenceIds, options.inlineEvidenceIds);
    assert.equal((await dossier.inspect()).strategy, null);
    if (legacy) {
      delete paused.turns[0].inlineEvidenceIds;
      await writeFile(join(root, '.harness', paused.id + '.json'), JSON.stringify(paused));
    }
    const after = await createHarness({ root, provider: {
      async complete({ messages }) {
        const last = messages.at(-1).tool_call_id;
        if (last === 'bad') return proposal('still-bad', '#1');
        assert.match(JSON.parse(messages.at(-1).content).error, /未核对的引用：#1$/);
        return proposal('corrected', '#25');
      },
    } });
    const resumed = await after.resume(paused.id);
    assert.equal(resumed.id, paused.id);
    assert.equal(resumed.status, 'waiting_approval', resumed.error);
    assert.match(resumed.pending.after, /依据 #25$/m);
    assert.equal((await dossier.inspect()).strategy, null);
  }
});

test('规划不会把未参与测试的同行改称陌生同行，也不会把别条记录当作关系证据', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-participants-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  await dossier.add({ type: 'experience', text: '有一位同行按指南完成了配置。本周想请另一位未参与过测试的同行独立配置。' });
  await dossier.add({ type: 'experience', text: '另一个项目里，我在活动上见过一位陌生客户。' });
  const proposal = (id, content) => ({
    role: 'assistant', content: null, tool_calls: [{
      id, type: 'function', function: {
        name: 'propose_file', arguments: JSON.stringify({ path: 'side-hustle-strategy.md', content }),
      },
    }],
  });
  const harness = await createHarness({ root, provider: {
    async complete({ messages }) {
      const last = messages.at(-1);
      if (last.role === 'user') return proposal('wrong-relationship', '## 优势画像\n一位陌生同行完成了配置。#1');
      if (last.tool_call_id === 'wrong-relationship') {
        assert.match(JSON.parse(last.content).error, /档案未确认「陌生同行」/);
        return proposal('wrong-action', '## 7 天验证\n行动标题：向熟人发指南。\n依据 #1。');
      }
      if (last.tool_call_id === 'wrong-action') {
        assert.match(JSON.parse(last.content).error, /档案未确认「熟人」/);
        return proposal('corrected', '## 优势画像\n一位同行完成了配置。#1\n另一个项目曾接触一位陌生客户。#2\n'
          + '## 7 天验证\n第一步：请未参与过测试的同行试用。\n## 30 天路线\n第 2 周：若需扩样，可招募陌生同行。');
      }
      return { role: 'assistant', content: '已采用。' };
    },
  } });
  const { prompt, ...options } = await dossier.prompt();
  const draft = await harness.run(prompt, options);
  assert.equal(draft.status, 'waiting_approval', draft.error);
  assert.equal((await dossier.inspect()).strategy, null);
  const approved = await harness.decide(draft.id, draft.pending.id, 'approve');
  assert.equal(approved.status, 'completed', approved.error);
  assert.match((await dossier.inspect()).strategy.content, /第一步：请未参与过测试的同行试用/);
});

test('长档案续跑后只允许引用直接提供和已读取原文的记录', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-evidence-read-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  for (let id = 1; id <= 20; id++) {
    await dossier.add({ type: 'experience', text: '记录 ' + id + '，' + '背景材料。'.repeat(75) + '核对结果 ' + id });
  }
  const { prompt, ...options } = await dossier.prompt();
  assert.ok(options.evidenceIds.includes(18));
  assert.deepEqual(options.inlineEvidenceIds, [20]);
  assert.match(prompt, /^#18 经验/gm);
  assert.doesNotMatch(prompt, /核对结果 18/);
  assert.match(prompt, /核对结果 20/);
  const read = (callId, id) => ({
    id: callId, type: 'function', function: { name: 'read_evidence', arguments: JSON.stringify({ id }) },
  });
  const call = (...tool_calls) => ({ role: 'assistant', content: null, tool_calls });
  const propose = (id, citations) => call({
    id, type: 'function', function: {
      name: 'propose_file', arguments: JSON.stringify({ path: 'side-hustle-strategy.md', content: '## 优势画像\n见记录 ' + citations }),
    },
  });
  const first = await createHarness({ root, provider: {
    async complete({ messages, tools }) {
      assert.ok(tools.some(({ function: fn }) => fn.name === 'read_evidence'));
      if (messages.at(-1).role === 'user') return call(read('first', 18));
      throw new Error('受控断线');
    },
  } });
  const paused = await first.run(prompt, options);
  assert.equal(paused.status, 'model_error');
  assert.deepEqual(paused.turns[0].inlineEvidenceIds, [20]);
  const newer = await dossier.add({ type: 'idea', text: 'NEXT_RUN_ONLY' });
  const resumedHarness = await createHarness({ root, provider: {
    async complete({ messages }) {
      assert.ok(messages.some(({ tool_call_id, content }) => tool_call_id === 'first' && /核对结果 18/.test(content)));
      if (messages.at(-1).tool_call_id === 'first') return call(read('duplicate', 18), read('out-of-catalog', newer.id));
      const results = new Map(messages.filter(({ role }) => role === 'tool').map((message) => [
        message.tool_call_id, JSON.parse(message.content),
      ]));
      assert.deepEqual(results.get('duplicate').data.reference, '#18');
      assert.equal(results.get('duplicate').data.text, undefined);
      assert.equal(results.get('out-of-catalog').ok, false);
      assert.doesNotMatch(JSON.stringify(messages), /NEXT_RUN_ONLY/);
      if (!results.has('unread-proposal')) return propose('unread-proposal', '#20、#18、#17、#' + newer.id);
      assert.match(results.get('unread-proposal').error, /未核对的引用：#17、#21$/);
      return propose('read-proposal', '#20、#18');
    },
  } });
  const resumed = await resumedHarness.resume(paused.id);
  assert.equal(resumed.status, 'waiting_approval', resumed.error);
  assert.match(resumed.pending.after, /见记录 #20、#18/);
  assert.equal((await dossier.inspect()).strategy, null);
  assert.deepEqual(resumed.events.filter(({ evidenceId }) => evidenceId === 18).map(({ reused }) => reused), [false, true]);
});

test('实验结果关联已批准快照，避免重复记录，并作为新证据进入规划', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-result-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  const file = join(root, 'side-hustle-strategy.md');
  await dossier.add({ type: 'idea', text: '测试一页上手指南' });
  assert.doesNotMatch((await dossier.prompt()).prompt, /触达证据不足/);
  const payload = { requestId: randomUUID(), action: '给三人发了邀请', outcome: '一周后零回复' };
  await assert.rejects(dossier.recordResult({ ...payload, planHash: 'a'.repeat(64) }), /规划已经更新/);
  await writeFile(file, '<!-- kestrelframe-journal:1 -->\n## 7 天验证\n发出三份邀请。\n');
  const original = (await dossier.inspect()).strategy;
  const saved = await dossier.recordResult({ ...payload, planHash: original.hash });
  assert.equal(saved.experiment.planRevision, 1);
  assert.equal(saved.id, 2);
  const proposal = await dossier.prompt();
  assert.equal(proposal.strategyRevision, 2);
  assert.match(proposal.prompt, /触达证据不足，不能判定需求不成立/);
  assert.match(proposal.prompt, /不能断言渠道无效/);
  assert.match(proposal.prompt, /询价、同意报价和实际付款分开记录/);
  assert.match(proposal.prompt, /仅当新记录明确写了本人自检及其差异时，才报告自检不一致/);
  assert.match(proposal.prompt, /旧档案中的自检属于旧事实/);
  assert.match(proposal.prompt, /本周第一步应修订产生分歧的标准，主要信号应是用同一材料复测的结果/);
  assert.match(proposal.prompt, /一次自检差异不足以判定整个交付物、需求或副业方向不成立/);
  assert.match(proposal.prompt, /「打算用」「愿意用」「会按建议使用」都只是意向/);
  assert.match(proposal.prompt, /对方复述、追问又说下周愿试，准确结论是「已理解、有试用意向、尚未试用」/);
  assert.match(proposal.prompt, /原始反馈若明确记载对方已完成实际操作，可按该操作记录试用范围/);
  assert.match(proposal.prompt, /用复述或追问当门槛时，目标只能验证理解；目标要验证试用时，门槛必须是实际使用/);
  assert.match(proposal.prompt, /一周后零回复/);

  await writeFile(file, '<!-- kestrelframe-journal:2 -->\n## 7 天验证\n先验证触达。\n');
  assert.deepEqual(await dossier.recordResult({ ...payload, planHash: original.hash }), saved);
  await assert.rejects(dossier.recordResult({ ...payload, outcome: '另一条结果', planHash: original.hash }), /已经保存/);
  await assert.rejects(dossier.recordResult({ ...payload, requestId: randomUUID(), planHash: original.hash }), /规划已经更新/);
  assert.equal((await dossier.inspect()).entries.length, 2);
});

test('复盘保留实际投入和对应的旧估算，空白不补零，超支不改变上限', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'kestrelframe-actual-investment-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const dossier = await createSideHustle(root);
  const file = join(root, 'side-hustle-strategy.md');
  await dossier.add({ type: 'idea', text: '测试一页上手指南' });
  await dossier.setLimits({ weeklyMinutes: 60, cashCents: 0 });
  await writeFile(file, '<!-- kestrelframe-journal:1 -->\r\n## 7 天验证\r\n'
    + '时间与成本：计划每周时间 45 分钟（上限 每周时间 60 分钟）、计划现金预算 0 元（上限 现金预算 0 元）。\r\n'
    + '第一步：发指南请同行试用。');
  const { strategy } = await dossier.inspect();
  const result = { planHash: strategy.hash, requestId: randomUUID(), action: '发了指南并整理反馈', outcome: '收到配置成功的截图' };
  for (const actual of [{ minutes: -1 }, { cashCents: 1.2 }, { cashCents: '0' }, { budget: 1 }]) {
    await assert.rejects(dossier.recordResult({ ...result, actual }), /实际/);
  }
  const saved = await dossier.recordResult({ ...result, actual: { cashCents: 1250, minutes: 75 } });
  const investment = { actual: { minutes: 75, cashCents: 1250 }, planned: { minutes: 45, cashCents: 0 } };
  assert.deepEqual(saved.experiment.investment, investment);
  assert.equal(investmentSummary(resultFacts(saved).investment), '75 分钟（原计划 45 分钟） · 12.5 元（原计划 0 元）');

  const update = await dossier.prompt();
  assert.deepEqual(update.limits, { weeklyMinutes: 60, cashCents: 0 });
  assert.match(update.prompt, /实际数字不改变用户设置的上限/);
  assert.ok(update.prompt.includes(JSON.stringify({ planRevision: 1, investment })));

  const partial = await dossier.recordResult({ ...result, requestId: randomUUID(), actual: { minutes: null, cashCents: 0 } });
  assert.deepEqual(partial.experiment.investment.actual, { cashCents: 0 });
  assert.equal(investmentSummary(resultFacts(partial).investment), '0 元（原计划 0 元）');

  await writeFile(file, '<!-- kestrelframe-journal:3 -->\n## 7 天验证\n第一步：访谈一位同行。');
  const retried = await dossier.recordResult({ ...result, actual: { minutes: 75, cashCents: 1250 } });
  assert.deepEqual(retried, saved);
  await assert.rejects(dossier.recordResult({ ...result, actual: { minutes: 75, cashCents: 0 } }), /已经保存/);
  const withoutBaseline = await dossier.recordResult({
    ...result, planHash: (await dossier.inspect()).strategy.hash, requestId: randomUUID(), actual: { minutes: 15 },
  });
  assert.deepEqual(withoutBaseline.experiment.investment, { actual: { minutes: 15 }, planned: {} });
  assert.equal(investmentSummary(resultFacts(withoutBaseline).investment), '15 分钟');

  const harness = await createHarness({ root, provider: {
    async complete({ messages }) {
      if (messages.at(-1).role === 'user') return { role: 'assistant', content: null, tool_calls: [{
        id: 'actual-evidence', type: 'function', function: { name: 'read_evidence', arguments: '{"id":2}' },
      }] };
      const { data } = JSON.parse(messages.at(-1).content);
      assert.equal(data.planRevision, 1);
      assert.deepEqual(data.investment, investment);
      return { role: 'assistant', content: '已读到原计划与实际投入。' };
    },
  } });
  const run = await harness.run(update.prompt, { ...update, evidenceIds: [saved.id] });
  assert.equal(run.status, 'completed', run.error);
});
