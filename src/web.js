import { AsyncLocalStorage } from 'node:async_hooks';
import { createServer } from 'node:http';
import { basename, resolve } from 'node:path';
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { createSideHustle } from './side-hustle.js';
import { compatibleProvider, createHarness, demoProvider } from './index.js';

const { values } = parseArgs({
  options: { root: { type: 'string' }, port: { type: 'string', default: '4173' }, demo: { type: 'boolean' } },
});
if (!/^\d+$/.test(values.port) || Number(values.port) > 65535) {
  throw new Error('端口必须是 0–65535 之间的整数。');
}
const port = Number(values.port);
const { DEEPSEEK_API_KEY, HARNESS_BASE_URL, HARNESS_API_KEY, HARNESS_MODEL } = process.env;

let provider = demoProvider();
let model = '离线演示';
if (!values.demo && HARNESS_BASE_URL && HARNESS_MODEL) {
  model = HARNESS_MODEL;
  provider = compatibleProvider({ baseUrl: HARNESS_BASE_URL, apiKey: HARNESS_API_KEY, model });
} else if (!values.demo && DEEPSEEK_API_KEY) {
  model = HARNESS_MODEL || 'deepseek-flash';
  provider = compatibleProvider({
    baseUrl: 'https://api.deepseek.com', apiKey: DEEPSEEK_API_KEY, model, thinking: { type: 'disabled' },
  });
}

const root = values.root || process.cwd();
const sideHustle = await createSideHustle(root);
const streams = new AsyncLocalStorage();
const harness = await createHarness({ root, provider, onCheckpoint: (session) => streams.getStore()?.(session) });
const assets = new Map();
for (const [path, name, type] of [
  ['/', 'index.html', 'text/html'],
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
    'Content-Security-Policy': "default-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff',
  };
}

function reply(res, status, data, contentType = 'application/json') {
  res.writeHead(status, responseHeaders(contentType));
  res.end(contentType === 'application/json' ? JSON.stringify(data) : data);
}

async function body(req) {
  if (req.headers['content-type'] !== 'application/json') throw new Error('请求需要 JSON 格式。');
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > 80_000) throw new Error('请求过大。');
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

async function runAction(req, res, status, action) {
  if (req.headers.accept !== 'application/x-ndjson') {
    return reply(res, status, visibleSession(await action()));
  }
  res.writeHead(status, responseHeaders('application/x-ndjson'));
  res.flushHeaders();

  let checkpoint;
  await streams.run((session) => {
    if (res.destroyed || res.writableNeedDrain) return;
    const payload = JSON.stringify({ type: 'checkpoint', session: visibleSession(session) });
    if (payload === checkpoint) return;
    checkpoint = payload;
    res.write(payload + '\n');
  }, async () => {
    try {
      const session = await action();
      if (!res.destroyed) res.end(JSON.stringify({ type: 'done', session: visibleSession(session) }) + '\n');
    } catch (error) {
      if (!res.destroyed) res.end(JSON.stringify({ type: 'error', error: error.message }) + '\n');
    }
  });
}

async function handle(req, res) {
  const host = '127.0.0.1:' + req.socket.localPort;
  if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) {
    return reply(res, 403, { error: '此服务仅接受本地同源请求。' });
  }
  const url = new URL(req.url, 'http://' + host);
  const path = url.pathname;
  if (req.method === 'GET' && assets.has(path)) {
    const { url, type } = assets.get(path);
    return reply(res, 200, await readFile(url), type);
  }
  if (req.headers['x-local-harness'] !== '1') return reply(res, 403, { error: '缺少本地应用请求标记。' });
  if (req.method === 'GET' && path === '/api/sessions') {
    return reply(res, 200, { application: 'kestrelframe', sessions: await harness.listSessions(), model, workspace: basename(resolve(root)) || '/' });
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
  if (req.method === 'POST' && path === '/api/side-hustle/plan') {
    if (model === '离线演示') return reply(res, 409, { error: '连接模型后即可生成个性化规划。' });
    const focus = url.searchParams.get('focus');
    if (focus !== null && !/^[1-9]\d*$/.test(focus)) throw new Error('请选择有效的档案编号。');
    const { prompt, ...options } = await sideHustle.prompt(focus === null ? {} : { focusId: Number(focus) });
    return runAction(req, res, 201, () => harness.run(prompt, options));
  }
  if (req.method === 'POST' && path === '/api/sessions') {
    const { prompt, mode } = await body(req);
    return runAction(req, res, 201, () => harness.run(prompt, { mode }));
  }
  const match = /^\/api\/sessions\/([0-9a-f-]+)(?:\/(resume|decision))?$/.exec(path);
  if (match) {
    const [, id, action] = match;
    if (req.method === 'GET' && !action) return reply(res, 200, visibleSession(await harness.inspect(id)));
    if (req.method === 'POST' && action) {
      const { prompt, approvalId, decision } = await body(req);
      return runAction(req, res, 200, () => action === 'resume'
        ? harness.resume(id, prompt)
        : harness.decide(id, approvalId, decision));
    }
  }
  return reply(res, 404, { error: '页面或接口不存在。' });
}

const server = createServer((req, res) => {
  handle(req, res).catch((error) => {
    if (!res.destroyed && !res.headersSent) reply(res, error.code === 'ENOENT' ? 404 : 400, { error: error.message });
  });
});
server.listen(port, '127.0.0.1', () => {
  console.log('KestrelFrame · ' + model + ' · http://127.0.0.1:' + server.address().port);
});
