import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { compatibleProvider, createHarness, demoProvider } from '../src/index.js';

const exec = promisify(execFile);
const cli = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const answer = (content = '完成') => ({ role: 'assistant', content });
const call = (id, name, args) => ({
  id, type: 'function', function: { name, arguments: JSON.stringify(args) },
});
const calls = (...tool_calls) => ({ role: 'assistant', content: null, tool_calls });

async function temp(t) {
  const root = await mkdtemp(join(tmpdir(), 'local-harness-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}

test('CLI 跨进程暂停、查看、批准并继续', async (t) => {
  const root = await temp(t);
  const run = (...args) => exec(process.execPath, [cli, '--root', root, '--demo', ...args]);
  const { stdout } = await run('run', '演示');
  const sessionId = stdout.match(/会话 ([0-9a-f-]+)/)[1];
  const approvalId = stdout.match(/审批 ([0-9a-f-]+)/)[1];
  const file = join(root, 'harness-demo.md');
  await assert.rejects(readFile(file), { code: 'ENOENT' });
  assert.match((await run('show', sessionId)).stdout, /拟写入/);
  assert.match((await run('approve', sessionId, approvalId)).stdout, /completed/);
  assert.match(await readFile(file, 'utf8'), /人工审批/);
  const trace = JSON.parse((await run('trace', sessionId)).stdout);
  assert.ok(trace.some(({ type, ok }) => type === 'approval.resolved' && ok));
  await assert.rejects(run('approve', sessionId, approvalId), /已处理/);
});

test('进程中断后回收旧锁，原会话只由一个执行者继续', { timeout: 10000 }, async (t) => {
  const root = await temp(t);
  const entry = new URL('../src/index.js', import.meta.url).href;
  const script = `
    import { createHarness } from ${JSON.stringify(entry)};
    import { setTimeout } from 'node:timers/promises';
    let id;
    const harness = await createHarness({
      root: process.argv[1],
      onCheckpoint: (session) => { id = session.id; },
      provider: { async complete() { process.send(id); await setTimeout(30000); } },
    });
    await harness.run('中断前保存的消息', { mode: 'coach' });
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, root], {
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const stopped = once(child, 'exit');
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL');
    await stopped;
  });
  const [id] = await Promise.race([
    once(child, 'message'),
    stopped.then(() => { throw new Error('未收到检查点'); }),
  ]);
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const harness = await createHarness({
    root,
    provider: {
      async complete() {
        entered.resolve();
        await gate.promise;
        return answer('同一任务已继续');
      },
    },
  });
  assert.equal((await harness.inspect(id)).status, 'running');
  await assert.rejects(harness.resume(id), /正在运行/);
  child.kill('SIGKILL');
  await stopped;

  const first = harness.resume(id);
  await Promise.race([entered.promise, first]);
  try {
    await assert.rejects(harness.resume(id), /正在运行/);
  } finally {
    gate.resolve();
  }
  const resumed = await first;
  assert.equal(resumed.status, 'completed');
  assert.equal(resumed.id, id);
  assert.equal(resumed.turns.length, 1);

  await mkdir(join(root, '.harness', id + '.json.lock'));
  const legacy = await harness.resume(id, '升级前遗留空锁的会话继续');
  assert.equal(legacy.turns.length, 2);
});

test('拒绝变更或目标内容变化时保留原文件', async (t) => {
  const root = await temp(t);
  const file = join(root, 'harness-demo.md');
  await writeFile(file, '原文');
  const harness = await createHarness({ root, provider: demoProvider() });
  const first = await harness.run('演示');
  const rejected = await harness.decide(first.id, first.pending.id, 'reject');
  assert.equal(rejected.status, 'completed');
  assert.equal(await readFile(file, 'utf8'), '原文');
  const second = await harness.run('演示');
  await writeFile(file, '外部修改');
  const stale = await harness.decide(second.id, second.pending.id, 'approve');
  assert.equal(stale.events.find(({ type }) => type === 'approval.resolved').ok, false);
  assert.equal(await readFile(file, 'utf8'), '外部修改');
});

test('只读子代理与主模型隔离，主调用按顺序续跑', async (t) => {
  const root = await temp(t);
  await writeFile(join(root, 'notes.md'), 'original');
  const provider = {
    async complete({ messages, tools }) {
      const last = messages.at(-1);
      const helper = messages.some(({ content }) => content === 'inspect notes');
      if (helper) {
        assert.deepEqual(tools.map(({ function: fn }) => fn.name), ['list_files', 'read_file']);
        assert.ok(!messages.some(({ content }) => content === 'parent task'));
        if (last.role === 'user') {
          return calls(call('unsafe', 'propose_file', { path: 'notes.md', content: 'overwrite' }),
            call('read', 'read_file', { path: 'notes.md' }));
        }
        assert.equal(JSON.parse(messages.at(-2).content).ok, false);
        assert.equal(JSON.parse(last.content).data, 'original');
        return answer('notes.md reviewed');
      }
      if (last.role === 'user') {
        return calls(call('edit', 'propose_file', { path: 'generated.md', content: 'approved\n' }),
          call('child', 'delegate_readonly', { task: 'inspect notes' }));
      }
      assert.equal(last.tool_call_id, 'child');
      assert.equal(JSON.parse(last.content).data, 'notes.md reviewed');
      assert.equal(JSON.parse(messages.at(-2).content).ok, true);
      return answer();
    },
  };
  const harness = await createHarness({ root, provider });
  const run = await harness.run('parent task');
  assert.equal(run.status, 'waiting_approval');
  assert.equal(run.events.some(({ type }) => type === 'helper.tool'), false);
  const resumed = await harness.decide(run.id, run.pending.id, 'approve');
  assert.equal(resumed.status, 'completed');
  assert.equal(await readFile(join(root, 'notes.md'), 'utf8'), 'original');
});

test('拒绝越界路径、保留路径和符号链接', async (t) => {
  const root = await temp(t);
  const external = await temp(t);
  await writeFile(join(external, 'outside.md'), '外部内容');
  await symlink(join(external, 'outside.md'), join(root, 'shortcut.md'));
  const paths = ['../outside.md', '.harness', '.env', 'shortcut.md'];
  const harness = await createHarness({
    root,
    provider: {
      complete({ messages }) {
        if (messages.at(-1).role === 'user') {
          return calls(...paths.map((path, index) => call(String(index), 'read_file', { path })));
        }
        assert.ok(messages.slice(-paths.length).every(({ content }) => JSON.parse(content).ok === false));
        return answer();
      },
    },
  });
  assert.equal((await harness.run('检查边界')).status, 'completed');
});

test('兼容 API 转换请求并可从模型错误续跑', async (t) => {
  const root = await temp(t);
  await writeFile(join(root, 'AGENTS.md'), 'Document the public interface.');
  let count = 0;
  const provider = compatibleProvider({
    baseUrl: 'https://model.example/v1/',
    model: 'example-model',
    apiKey: 'test-token',
    fetch: async (url, options) => {
      assert.equal(url.pathname, '/v1/chat/completions');
      assert.equal(options.headers.Authorization, 'Bearer test-token');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'example-model');
      assert.match(body.messages[1].content, /Document the public interface/);
      assert.ok(body.tools.some(({ function: fn }) => fn.name === 'update_plan'));
      count++;
      if (count === 1) return new Response(null, { status: 503 });
      if (count === 2) {
        return Response.json({ usage: {
          prompt_tokens: 34, completion_tokens: 9, prompt_cache_hit_tokens: 24, prompt_cache_miss_tokens: 10,
        }, choices: [{ message: {
          ...calls(call('plan', 'update_plan', { items: [{ title: 'Read project', status: 'done' }] })),
          reasoning_content: 'provider context',
        } }] });
      }
      assert.equal(body.messages.at(-2).reasoning_content, 'provider context');
      assert.equal(body.messages.at(-2).usage, undefined);
      assert.equal(body.messages.at(-2).tool_calls[0].id, body.messages.at(-1).tool_call_id);
      assert.equal(JSON.parse(body.messages.at(-1).content).ok, true);
      return Response.json({ choices: [{ message: answer('成功') }] });
    },
  });
  const harness = await createHarness({ root, provider });
  const failed = await harness.run('测试模型重试');
  assert.equal(failed.status, 'model_error');
  const resumed = await harness.resume(failed.id);
  assert.equal(resumed.status, 'completed', resumed.error);
  assert.deepEqual(resumed.events.find(({ usage }) => usage)?.usage, {
    input: 34, output: 9, cacheHit: 24, cacheMiss: 10,
  });
  assert.equal(resumed.plan[0].status, 'done');
});

test('持续任务的步数上限可续跑并开始下一轮', async (t) => {
  const root = await temp(t);
  const provider = {
    async complete({ messages }) {
      const latest = messages.at(-1);
      if (latest.content === '第一轮') return calls(call('list', 'list_files', { path: '.' }));
      if (latest.content === '第二轮') assert.ok(messages.some(({ content }) => content === '第一轮'));
      return answer();
    },
  };
  const harness = await createHarness({ root, provider, maxSteps: 1 });
  const first = await harness.run('第一轮');
  assert.equal(first.status, 'step_limit');
  assert.equal((await harness.resume(first.id)).status, 'completed');
  const second = await harness.resume(first.id, '第二轮');
  assert.equal(second.status, 'completed');
  assert.equal(second.turns.length, 2);
});
