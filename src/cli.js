#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { compatibleProvider, createHarness, demoProvider } from './index.js';
import { validateSessionId } from './store.js';

const usage = `Local Harness

用法
  local-harness run "任务"
  local-harness resume <会话 ID> ["下一项任务"]
  local-harness show <会话 ID>
  local-harness trace <会话 ID>
  local-harness approve <会话 ID> <审批 ID>
  local-harness reject <会话 ID> <审批 ID>

选项
  --root <路径>   工作区目录，默认为当前目录
  --demo          使用无需 API Key 的演示模型
  --deepseek      使用 DeepSeek API
  --help          显示帮助

兼容 API 使用 HARNESS_BASE_URL、HARNESS_API_KEY、HARNESS_MODEL。
DeepSeek 使用 DEEPSEEK_API_KEY，可通过 HARNESS_MODEL 指定模型。`;

const safe = (value) => String(value).replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/g,
  (character) => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'));

function printSession(session) {
  console.log('会话 ' + session.id + '  ·  ' + session.status);
  for (const item of session.plan) console.log('  [' + item.status + '] ' + safe(item.title));
  if (session.error) console.error(safe(session.error));
  if (session.pending) {
    const { id, path, before, after, decision } = session.pending;
    const preview = (value, marker) => value.split('\n').map((line) => marker + safe(line)).join('\n');
    console.log('\n审批 ' + id + '  ·  ' + safe(path));
    if (decision) console.log('已记录决定 ' + decision + '，可使用 resume 继续。');
    console.log(before === null ? '\n（新文件）' : '\n原内容\n' + preview(before, '- '));
    console.log('\n拟写入\n' + preview(after, '+ '));
  }
  if (session.status === 'completed') {
    console.log('\n' + safe(session.turns.at(-1).messages.at(-1).content));
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { root: { type: 'string' }, demo: { type: 'boolean' }, deepseek: { type: 'boolean' }, help: { type: 'boolean' } },
  });
  const [command, ...args] = positionals;
  if (values.help || !command) {
    console.log(usage);
    return;
  }
  const lengths = { run: [1], resume: [1, 2], show: [1], trace: [1], approve: [2], reject: [2] };
  if (!Object.hasOwn(lengths, command) || !lengths[command].includes(args.length)) {
    throw new Error('命令或参数无效。使用 --help 查看用法。');
  }
  if (values.demo && values.deepseek) throw new Error('--demo 和 --deepseek 只能选其中一个。');
  if (command !== 'run') validateSessionId(args[0]);
  let provider;
  if (values.demo) {
    provider = demoProvider();
  } else if (values.deepseek) {
    const { DEEPSEEK_API_KEY: apiKey, HARNESS_MODEL: model = 'deepseek-flash' } = process.env;
    if (!apiKey) throw new Error('请配置 DEEPSEEK_API_KEY。');
    provider = compatibleProvider({ baseUrl: 'https://api.deepseek.com', apiKey, model, thinking: { type: 'disabled' } });
  } else if (process.env.HARNESS_BASE_URL && process.env.HARNESS_MODEL) {
    provider = compatibleProvider({
      baseUrl: process.env.HARNESS_BASE_URL, model: process.env.HARNESS_MODEL, apiKey: process.env.HARNESS_API_KEY,
    });
  }
  const harness = await createHarness({ root: values.root, provider });
  if (command === 'trace') {
    console.log(safe(JSON.stringify((await harness.inspect(args[0])).events, null, 2)));
    return;
  }
  if (command !== 'show' && !provider) throw new Error('请配置模型服务，或使用 --demo。');

  let session;
  if (command === 'run') session = await harness.run(args[0]);
  if (command === 'resume') session = await harness.resume(...args);
  if (command === 'show') session = await harness.inspect(args[0]);
  if (command === 'approve' || command === 'reject') session = await harness.decide(...args, command);
  printSession(session);
  if (command !== 'show' && ['model_error', 'step_limit'].includes(session.status)) process.exitCode = 2;
}

main().catch((error) => {
  console.error(safe(error.message));
  process.exitCode = 1;
});
