import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { basename, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { AccountError, limitAuthentication, openAccounts, readSessionCookie, sessionSeconds } from './accounts.js';
import { createSideHustle } from './side-hustle.js';
import { compatibleProvider, createHarness } from './index.js';

const { values } = parseArgs({
  options: {
    root: { type: 'string' }, port: { type: 'string', default: '4173' },
    accounts: { type: 'string' }, 'invite-only': { type: 'boolean' }, 'public-origin': { type: 'string' },
  },
});
if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) {
  throw new Error('端口必须是 0–65535 之间的整数。');
}
const port = Number(values.port);
if (values.accounts !== undefined && (!values.accounts.trim() || values.root !== undefined)) {
  throw new Error('请选择 --root 本地工作区，或使用 --accounts 指定账号数据目录。');
}
if (!values.accounts && (values['invite-only'] || values['public-origin'] !== undefined)) {
  throw new Error('--invite-only 和 --public-origin 仅用于 --accounts 模式。');
}
const publicUrl = values['public-origin'] === undefined ? null : new URL(values['public-origin']);
if (publicUrl && (publicUrl.protocol !== 'https:' || publicUrl.pathname !== '/' || publicUrl.username
  || publicUrl.password || publicUrl.search || publicUrl.hash)) {
  throw new Error('--public-origin 须为 HTTPS 站点源，例如 https://beta.example.com。');
}
const { DEEPSEEK_API_KEY, HARNESS_BASE_URL, HARNESS_API_KEY, HARNESS_MODEL } = process.env;

let provider;
let model = '未配置模型';
if (HARNESS_BASE_URL && HARNESS_MODEL) {
  model = HARNESS_MODEL;
  provider = compatibleProvider({ baseUrl: HARNESS_BASE_URL, apiKey: HARNESS_API_KEY, model });
} else if (DEEPSEEK_API_KEY) {
  model = HARNESS_MODEL || 'deepseek-flash';
  provider = compatibleProvider({
    baseUrl: 'https://api.deepseek.com', apiKey: DEEPSEEK_API_KEY, model, thinking: { type: 'disabled' },
  });
}

const requiresModel = '请先配置 DeepSeek 或兼容模型。';
const unconfiguredProvider = { async complete() { throw new Error(requiresModel); } };
const streams = new AsyncLocalStorage();
async function workspace(root) {
  const [sideHustle, harness] = await Promise.all([
    createSideHustle(root),
    createHarness({ root, provider: provider || unconfiguredProvider, onCheckpoint: (session) => streams.getStore()?.(session) }),
  ]);
  return { sideHustle, harness };
}
const accounts = values.accounts ? await openAccounts(values.accounts) : null;
const localRoot = values.root || process.cwd();
const local = accounts ? null : await workspace(localRoot);
const authenticate = limitAuthentication();
const activeRuns = new Set();
const accountMode = accounts ? 'accounts' : 'local';
const assets = new Map();
for (const [path, name, type] of [
  ['/', 'index.html', 'text/html'],
  ['/account.js', 'account.js', 'text/javascript'],
  ['/app.js', 'app.js', 'text/javascript'],
  ['/diff.js', 'diff.js', 'text/javascript'],
  ['/strategy.js', 'strategy.js', 'text/javascript'],
  ['/style.css', 'style.css', 'text/css'],
  ['/route-landscape.jpg', 'route-landscape.jpg', 'image/jpeg'],
]) {
  assets.set(path, { url: new URL('../web/' + name, import.meta.url), type });
}

function responseHeaders(contentType) {
  return {
    'Content-Type': contentType.startsWith('image/') ? contentType : contentType + '; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    ...(publicUrl && { 'Strict-Transport-Security': 'max-age=31536000' }),
  };
}

function reply(res, status, data, contentType = 'application/json', headers = {}) {
  res.writeHead(status, { ...responseHeaders(contentType), ...headers });
  res.end(contentType === 'application/json' ? JSON.stringify(data) : data);
}

async function body(req, limit = 80_000) {
  if (req.headers['content-type'] !== 'application/json') throw new Error('请求需要 JSON 格式。');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw new Error('请求过大。');
    chunks.push(chunk);
  }
  const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('请求格式无效。');
  return input;
}

function visibleSession({ id, status, plan, pending, error, events, turns, mode = 'workspace' }) {
  const messages = turns.flatMap(({ messages, label }, turn) => messages
    .filter(({ role, content }) => ['user', 'assistant'].includes(role) && typeof content === 'string' && content.trim())
    .map(({ role, content }) => ({ role, content: role === 'user' && label ? label : content, turn })));
  return { id, mode, status, plan, pending, error, events, messages };
}

async function runAction(req, res, status, action, authorized) {
  if (req.headers.accept !== 'application/x-ndjson') {
    const session = await action();
    if (!authorized()) return reply(res, 401, { error: '登录已失效。' });
    return reply(res, status, visibleSession(session));
  }
  res.writeHead(status, responseHeaders('application/x-ndjson'));
  res.flushHeaders();

  let checkpoint;
  await streams.run((session) => {
    if (res.destroyed || res.writableNeedDrain || !authorized()) return;
    const payload = JSON.stringify({ type: 'checkpoint', session: visibleSession(session) });
    if (payload === checkpoint) return;
    checkpoint = payload;
    res.write(payload + '\n');
  }, async () => {
    try {
      const session = await action();
      if (!authorized()) {
        if (!res.destroyed) res.end(JSON.stringify({ type: 'error', code: 'ACCOUNT_CHANGED', error: '登录已失效。' }) + '\n');
        return;
      }
      if (!res.destroyed) res.end(JSON.stringify({ type: 'done', session: visibleSession(session) }) + '\n');
    } catch (error) {
      if (!res.destroyed) {
        const errorBody = !authorized() ? { code: 'ACCOUNT_CHANGED', error: '登录已失效。' }
          : { error: errorMessage(error) };
        res.end(JSON.stringify({ type: 'error', ...errorBody }) + '\n');
      }
    }
  });
}

function errorMessage(error) {
  if (accounts && error.code === 'ENOENT') return '未找到对应记录或会话。';
  if (accounts && error.code) return '工作台暂时无法完成请求。';
  return error.message;
}

async function handleAccount(req, res, path, account, secret, cookie) {
  if (req.method === 'GET' && path === '/api/account') {
    return reply(res, 200, { mode: accountMode, signup: Boolean(accounts && !values['invite-only']), account });
  }
  if (!accounts || req.method !== 'POST') return reply(res, 404, { error: '账号接口不存在。' });
  const sessionCookie = (value) => ({
    'Set-Cookie': cookie + '=' + (value || '') + '; Path=/; HttpOnly; SameSite=Strict; Max-Age='
      + (value ? sessionSeconds : 0) + (publicUrl ? '; Secure' : ''),
  });
  if (path === '/api/account/logout') {
    if (account && req.headers['x-kestrel-workspace'] !== account.id) {
      return reply(res, 409, { code: 'ACCOUNT_CHANGED', error: '当前登录已切换。' });
    }
    accounts.logout(secret);
    return reply(res, 200, { ok: true }, 'application/json', sessionCookie());
  }
  const operation = path.slice('/api/account/'.length);
  if (!['login', 'activate', 'register'].includes(operation) || (operation === 'register' && values['invite-only'])) {
    return reply(res, 404, { error: '账号接口不存在。' });
  }
  const input = await body(req, 4096);
  const token = await authenticate(input, operation, (name, password) => {
    if (operation === 'activate') return accounts.activate(name, password, input.code, secret);
    return accounts[operation](name, password, secret);
  });
  return reply(res, 200, { ok: true }, 'application/json', sessionCookie(token));
}

async function handle(req, res) {
  const origin = publicUrl || new URL('http://127.0.0.1:' + req.socket.localPort);
  if (req.headers.host !== origin.host
    || ((req.headers.origin || (accounts && req.method === 'POST')) && req.headers.origin !== origin.origin)) {
    return reply(res, 403, { error: '此服务仅接受已配置站点的同源请求。' });
  }
  const url = new URL(req.url, origin);
  const path = url.pathname;
  if (req.method === 'GET' && assets.has(path)) {
    const { url, type } = assets.get(path);
    return reply(res, 200, await readFile(url), type);
  }
  if (req.headers['x-local-harness'] !== '1') return reply(res, 403, { error: '缺少本地应用请求标记。' });
  const cookie = publicUrl ? '__Host-kestrelframe' : 'kestrelframe_' + req.socket.localPort;
  const secret = accounts && readSessionCookie(req.headers.cookie, cookie);
  const account = accounts?.inspect(secret) || null;
  if (path === '/api/account' || path.startsWith('/api/account/')) return handleAccount(req, res, path, account, secret, cookie);
  if (accounts && !account) return reply(res, 401, { error: '请先登录。' });
  if (account && req.headers['x-kestrel-workspace'] !== account.id) {
    return reply(res, 409, { code: 'ACCOUNT_CHANGED', error: '当前登录已切换。' });
  }
  const { sideHustle, harness } = account ? await workspace(await accounts.workspace(account.id)) : local;
  const mayReadRun = () => !account || Boolean(accounts.inspect(secret));
  async function run(status, action) {
    if (!provider) return reply(res, 409, { error: requiresModel });
    if (!account) return runAction(req, res, status, action, mayReadRun);
    if (activeRuns.has(account.id)) return reply(res, 409, { error: '该账号有任务正在运行，请稍后再试。' });
    activeRuns.add(account.id);
    try {
      return await runAction(req, res, status, action, mayReadRun);
    } finally {
      activeRuns.delete(account.id);
    }
  }
  if (req.method === 'GET' && path === '/api/sessions') {
    return reply(res, 200, {
      application: 'kestrelframe', sessions: await harness.listSessions(), model, modelConfigured: Boolean(provider),
      workspace: account?.name || basename(resolve(localRoot)) || '/',
    });
  }
  if (path === '/api/side-hustle') {
    if (req.method === 'GET') return reply(res, 200, await sideHustle.inspect());
    if (req.method === 'POST') {
      const input = await body(req);
      if (input.source !== undefined) {
        const { sessionId, turn, turns = [turn] } = input.source ?? {};
        const session = await harness.inspect(sessionId);
        if (session.mode !== 'coach' || !Array.isArray(turns) || !turns.length || turns.at(-1) !== turn
          || turns.some((index, offset) => !Number.isSafeInteger(index) || index < 0
            || (offset > 0 && index <= turns[offset - 1])
            || !session.turns[index]?.messages.some(({ role }) => role === 'user'))) {
          throw new Error('未找到这条访谈记录的来源。');
        }
        input.source = { sessionId, turn, ...(turns.length > 1 && { turns }) };
      }
      return reply(res, 201, await sideHustle.add(input));
    }
  }
  if (req.method === 'POST' && path === '/api/side-hustle/result') {
    return reply(res, 201, await sideHustle.recordResult(await body(req)));
  }
  if (req.method === 'POST' && path === '/api/side-hustle/limits') {
    return reply(res, 200, await sideHustle.setLimits(await body(req)));
  }
  if (req.method === 'POST' && path === '/api/side-hustle/plan') {
    if (!provider) return reply(res, 409, { error: requiresModel });
    const focus = url.searchParams.get('focus');
    if (focus !== null && !/^[1-9]\d*$/.test(focus)) throw new Error('请选择有效的档案编号。');
    const { prompt, ...options } = await sideHustle.prompt(focus === null ? {} : { focusId: Number(focus) });
    return run(201, () => harness.run(prompt, options));
  }
  if (req.method === 'POST' && path === '/api/sessions') {
    const { prompt, mode } = await body(req);
    return run(201, () => harness.run(prompt, { mode }));
  }
  const match = /^\/api\/sessions\/([0-9a-f-]+)(?:\/(resume|decision))?$/.exec(path);
  if (match) {
    const [, id, action] = match;
    if (req.method === 'GET' && !action) return reply(res, 200, visibleSession(await harness.inspect(id)));
    if (req.method === 'POST' && action) {
      const { prompt, approvalId, decision } = await body(req);
      return run(200, () => action === 'resume'
        ? harness.resume(id, prompt)
        : harness.decide(id, approvalId, decision));
    }
  }
  return reply(res, 404, { error: '页面或接口不存在。' });
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (!res.destroyed && !res.headersSent) {
      const missing = error.code === 'ENOENT';
      const status = error instanceof AccountError ? error.status : missing ? 404 : 400;
      reply(res, status, { error: errorMessage(error) });
    }
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log('KestrelFrame · ' + model + ' · http://127.0.0.1:' + server.address().port
    + (publicUrl ? ' · ' + publicUrl.origin : ''));
});
