import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openAccounts } from '../src/accounts.js';

const password = 'a disposable test phrase';
const noModel = { DEEPSEEK_API_KEY: '', HARNESS_BASE_URL: '', HARNESS_API_KEY: '', HARNESS_MODEL: '' };
const accountTests = {
  timeout: 20_000,
  skip: await import('node:sqlite').then(() => false, () => 'requires node:sqlite'),
};

async function serverFor(t, directory, options = [], env = {}) {
  const child = spawn(process.execPath, [
    fileURLToPath(new URL('../src/web.js', import.meta.url)), '--accounts', directory, '--port', '0', ...options,
  ], { env: { ...process.env, ...noModel, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => {
    if (child.exitCode !== null) return;
    const exited = once(child, 'exit');
    child.kill();
    await exited;
  });
  return new Promise((resolve, reject) => {
    let output = '';
    child.stderr.setEncoding('utf8').on('data', (chunk) => { output += chunk; });
    child.stdout.setEncoding('utf8').on('data', (chunk) => {
      const url = /http:\/\/127\.0\.0\.1:\d+/.exec(chunk)?.[0];
      if (url) resolve(url);
    });
    child.once('error', reject);
    child.once('exit', () => reject(new Error('Web server did not start: ' + output)));
  });
}

function client(url) {
  let cookie;
  let work;
  async function send(path, { data, cookieValue = cookie, workspace = work, headers = {}, expected = 200 } = {}) {
    const response = await fetch(url + path, {
      method: data === undefined ? 'GET' : 'POST',
      headers: {
        'X-Local-Harness': '1',
        ...(data !== undefined && { 'Content-Type': 'application/json', Origin: url }),
        ...(cookieValue && { Cookie: cookieValue }),
        ...(workspace && { 'X-Kestrel-Workspace': workspace }),
        ...headers,
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
    const json = await response.json();
    assert.equal(response.status, expected, JSON.stringify(json));
    const setCookie = response.headers.get('set-cookie');
    if (setCookie) {
      assert.match(setCookie, /HttpOnly; SameSite=Strict/);
      cookie = setCookie.split(';', 1)[0];
    }
    return json;
  }
  return {
    send,
    async auth(operation, body) {
      await send('/api/account/' + operation, { data: body });
      const info = await send('/api/account');
      work = info.account.id;
      return info.account;
    },
    get cookie() { return cookie; },
  };
}

async function modelFor(t) {
  const prompts = [];
  const model = createServer(async (req, res) => {
    let data = '';
    for await (const chunk of req) data += chunk;
    const { tools, messages } = JSON.parse(data);
    prompts.push(messages.map(({ content }) => content || '').join('\n'));
    let message = { content: '这一条经历的反馈是什么？' };
    if (tools && messages.at(-1).role !== 'tool') {
      const plan = '## 优势画像\n- 整理资料（#1）。\n\n## 本周实验\n- 第一行动：整理一份模板。';
      message = { tool_calls: [{ id: 'proposal', type: 'function', function: {
        name: 'propose_file', arguments: JSON.stringify({ path: 'side-hustle-strategy.md', content: plan }),
      } }] };
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message }] }));
  });
  model.listen(0, '127.0.0.1');
  await once(model, 'listening');
  t.after(() => model.close());
  return { prompts, env: { HARNESS_BASE_URL: 'http://127.0.0.1:' + model.address().port, HARNESS_MODEL: 'test-model', HARNESS_API_KEY: '' } };
}

test('自助账号的对话、证据、审批、续跑和结果只落在自己的工作区', accountTests, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kestrelframe-accounts-'));
  const { prompts, env } = await modelFor(t);
  const url = await serverFor(t, directory, [], env);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const alice = client(url);
  const bob = client(url);
  assert.deepEqual(await alice.send('/api/account'), { mode: 'accounts', signup: true, account: null });
  await alice.send('/api/side-hustle', { expected: 401 });
  await alice.send('/api/sessions', { expected: 401 });
  await alice.send('/api/account/register', {
    data: { username: 'alice', password }, headers: { Origin: 'https://elsewhere.example' }, expected: 403,
  });
  const a = await alice.auth('register', { username: 'Alice', password });
  assert.equal(a.name, 'alice');
  const b = await bob.auth('register', { username: 'bob', password });
  assert.notEqual(a.id, b.id);
  await bob.send('/api/account/register', { data: { username: 'ALICE', password }, expected: 409 });
  await bob.send('/api/side-hustle', { workspace: a.id, expected: 409 });

  const chat = await alice.send('/api/sessions', { data: { mode: 'coach', prompt: 'ALICE_PRIVATE：帮同行重写一页培训资料。' }, expected: 201 });
  assert.equal(chat.mode, 'coach');
  await bob.send('/api/sessions/' + chat.id, { expected: 404 });
  await bob.send('/api/sessions/' + chat.id + '/resume', { data: {}, expected: 404 });
  const source = { sessionId: chat.id, turn: 0 };
  await bob.send('/api/side-hustle', { data: { type: 'experience', text: 'wrong source', source }, expected: 404 });
  const first = await alice.send('/api/side-hustle', {
    data: { type: 'experience', text: 'ALICE_PRIVATE：反馈更快看懂新人手册。', source }, expected: 201,
  });
  const second = await bob.send('/api/side-hustle', {
    data: { type: 'experience', text: 'BOB_PRIVATE：给同行做了一份报价清单。' }, expected: 201,
  });
  assert.equal(first.id, 1);
  assert.equal(second.id, 1);
  assert.equal((await bob.send('/api/sessions')).sessions.length, 0);

  const draft = await alice.send('/api/side-hustle/plan?focus=1', { data: {}, expected: 201 });
  assert.equal(draft.status, 'waiting_approval');
  assert.match(prompts.at(-1), /ALICE_PRIVATE/);
  assert.doesNotMatch(prompts.at(-1), /BOB_PRIVATE/);
  const decision = { approvalId: draft.pending.id, decision: 'approve' };
  const decisionPath = '/api/sessions/' + draft.id + '/decision';
  await bob.send(decisionPath, { data: decision, expected: 404 });
  assert.equal((await alice.send('/api/side-hustle')).strategy, null);
  assert.equal((await alice.send(decisionPath, { data: decision })).status, 'completed');
  const { strategy } = await alice.send('/api/side-hustle');
  const outcome = {
    planHash: strategy.hash, requestId: '8da8b985-5644-4057-b323-110d5070b24f', action: '做了一份样稿。', outcome: '尚未有人试用。',
  };
  await bob.send('/api/side-hustle/result', { data: outcome, expected: 400 });
  await alice.send('/api/side-hustle/result', { data: outcome, expected: 201 });
  assert.equal((await alice.send('/api/side-hustle')).entries.length, 2);
  const bJournal = await bob.send('/api/side-hustle');
  assert.equal(bJournal.strategy, null);
  assert.deepEqual(bJournal.entries.map(({ text }) => text), ['BOB_PRIVATE：给同行做了一份报价清单。']);
  await bob.send('/api/side-hustle/plan?focus=1', { data: {}, expected: 201 });
  assert.match(prompts.at(-1), /BOB_PRIVATE/);
  assert.doesNotMatch(prompts.at(-1), /ALICE_PRIVATE/);
  const aLimits = { weeklyMinutes: 40, cashCents: 0 };
  const bLimits = { weeklyMinutes: 90, cashCents: 1250 };
  await bob.send('/api/side-hustle/limits', { data: aLimits, workspace: a.id, expected: 409 });
  assert.deepEqual(await alice.send('/api/side-hustle/limits', { data: aLimits }), aLimits);
  assert.equal((await bob.send('/api/side-hustle')).limits, undefined);
  assert.deepEqual(await bob.send('/api/side-hustle/limits', { data: bLimits }), bLimits);
  assert.deepEqual((await alice.send('/api/side-hustle')).limits, aLimits);

  const revoked = alice.cookie;
  await alice.send('/api/account/logout', { data: {} });
  await alice.send('/api/side-hustle', { cookieValue: revoked, expected: 401 });
  await alice.send('/api/account/login', { data: { username: 'alice', password: 'incorrect' }, expected: 401 });
  assert.equal((await alice.auth('login', { username: 'alice', password })).id, a.id);
  const reopened = await alice.send('/api/side-hustle');
  assert.equal(reopened.entries.length, 2);
  assert.deepEqual(reopened.limits, aLimits);
});

test('邀请模式核对同源、HTTPS Cookie 及一次性邀请码，重置密码撤销已有登录', accountTests, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kestrelframe-invite-'));
  const host = 'beta.example.test';
  const origin = 'https://' + host;
  const url = await serverFor(t, directory, ['--invite-only', '--public-origin', origin]);
  const admin = await openAccounts(directory);
  t.after(async () => {
    admin.close();
    await rm(directory, { recursive: true, force: true });
  });
  const { code, name } = admin.invite('trial-user');
  function send(path, { data, cookie, site = origin, expected = 200 } = {}) {
    return new Promise((resolve, reject) => {
      const req = request(url + path, {
        method: data ? 'POST' : 'GET',
        headers: {
          Host: host, 'X-Local-Harness': '1',
          ...(data && { Origin: site, 'Content-Type': 'application/json' }),
          ...(cookie && { Cookie: cookie }),
        },
      }, (res) => {
        let payload = '';
        res.setEncoding('utf8').on('data', (chunk) => { payload += chunk; });
        res.on('end', () => {
          try {
            if (expected !== null) assert.equal(res.statusCode, expected, payload);
            resolve({ status: res.statusCode, body: JSON.parse(payload), headers: res.headers });
          } catch (error) { reject(error); }
        });
      });
      req.on('error', reject);
      req.end(data ? JSON.stringify(data) : undefined);
    });
  }
  assert.equal((await fetch(url)).status, 403);
  assert.equal((await send('/api/account')).body.signup, false);
  await send('/api/account/register', { data: { username: name, password }, expected: 404 });
  await send('/api/account/activate', { data: { username: name, password, code }, site: 'http://' + host, expected: 403 });
  const concurrent = await Promise.all([
    send('/api/account/activate', { data: { username: name, password, code }, expected: null }),
    send('/api/account/activate', { data: { username: name, password, code }, expected: null }),
  ]);
  assert.deepEqual(concurrent.map(({ status }) => status).sort(), [200, 400]);
  assert.match(concurrent.find(({ status }) => status === 400).body.error, /邀请码无效/);
  const header = concurrent.find(({ status }) => status === 200).headers['set-cookie'][0];
  assert.match(header, /^__Host-kestrelframe=.*; Path=\/; HttpOnly; SameSite=Strict; Max-Age=604800; Secure$/);
  const oldCookie = header.split(';', 1)[0];
  const original = (await send('/api/account', { cookie: oldCookie })).body.account;
  const reset = admin.invite(name, true).code;
  const resetResponse = await send('/api/account/activate', { data: { username: name, password: 'new disposable test password', code: reset } });
  const newCookie = resetResponse.headers['set-cookie'][0].split(';', 1)[0];
  assert.equal((await send('/api/account', { cookie: oldCookie })).body.account, null);
  assert.equal((await send('/api/account', { cookie: newCookie })).body.account.id, original.id);
  await send('/api/account/login', { data: { username: name, password }, expected: 401 });
});

test('新账号从空白工作区开始，未配置模型时只保存用户录入的记录', accountTests, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), 'kestrelframe-empty-'));
  const url = await serverFor(t, directory);
  t.after(() => rm(directory, { recursive: true, force: true }));
  const account = client(url);
  await account.auth('register', { username: 'empty-workspace', password });
  const sessions = await account.send('/api/sessions');
  assert.equal(sessions.modelConfigured, false);
  assert.deepEqual(sessions.sessions, []);
  assert.deepEqual(await account.send('/api/side-hustle'), { entries: [], strategy: null });
  const text = '这是用户主动保存的第一条记录。';
  await account.send('/api/side-hustle', { data: { type: 'experience', text }, expected: 201 });
  await account.send('/api/sessions', { data: { mode: 'coach', prompt: text }, expected: 409 });
  await account.send('/api/side-hustle/plan?focus=1', { data: {}, expected: 409 });
  assert.deepEqual((await account.send('/api/sessions')).sessions, []);
  const journal = await account.send('/api/side-hustle');
  assert.equal(journal.strategy, null);
  assert.deepEqual(journal.entries.map((entry) => [entry.id, entry.text]), [[1, text]]);
});
