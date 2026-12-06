import { reviewDiff } from './diff.js';

const byId = (id) => document.getElementById(id);
const feed = byId('feed');
const prompt = byId('prompt');
const history = byId('sessions');
const sessionSearch = byId('session-search');
const portfolio = byId('portfolio');
const categories = { idea: '点子', experience: '经验', feedback: '反馈', review: '复盘' };
const entryDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', year: 'numeric' });
const labels = {
  completed: '已完成', waiting_approval: '等待审批', running: '执行中',
  model_error: '模型请求失败', step_limit: '达到步数上限',
};
const steps = { pending: '待处理', in_progress: '进行中', done: '已完成' };
const tools = {
  list_files: '查看目录', read_file: '读取文件', update_plan: '更新计划',
  propose_file: '提出文件变更', delegate_readonly: '委派只读助手',
};
const eventTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const eventLabels = {
  'session.created': '创建会话', 'turn.started': '开始任务', 'turn.resumed': '继续任务',
  'model.completed': '模型响应', 'model.error': '模型失败', 'tool.started': '开始执行工具', 'tool.completed': '工具完成',
  'helper.tool': '子代理调用', 'approval.requested': '请求审批', 'approval.decided': '记录审批',
  'approval.resolved': '处理审批', 'turn.completed': '完成任务', 'turn.step_limit': '达到步数上限',
};

let current;
let sessions = [];
let busy = false;
let outgoing = '';
let page = 'portfolio';
let dossier = { entries: [], strategy: null };
let note = { type: 'idea', text: '', update: false };
let modelConnected = false;

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(text, className, onClick) {
  const node = element('button', className, text);
  node.type = 'button';
  node.disabled = busy;
  node.addEventListener('click', onClick);
  return node;
}

async function request(path, data) {
  const headers = { 'X-Local-Harness': '1' };
  if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers.Accept = 'application/x-ndjson';
  }
  const response = await fetch(path, {
    headers,
    ...(data !== undefined && { method: 'POST', body: JSON.stringify(data) }),
  });
  if (response.ok && response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
    return readRun(response);
  }
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

const api = (path = '', data) => request('/api/sessions' + path, data);

async function loadPortfolio() {
  dossier = await request('/api/side-hustle');
}

async function generateStrategy() {
  page = 'chat';
  setCurrent(undefined);
  render();
  setCurrent(await request('/api/side-hustle/plan', {}));
}

async function readRun(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    while (true) {
      const chunk = await reader.read();
      buffer += decoder.decode(chunk.value, { stream: !chunk.done });
      const records = buffer.split('\n');
      buffer = records.pop();
      for (const record of records) {
        const update = JSON.parse(record);
        if (update.type === 'error') throw new Error(update.error);
        if (update.type === 'done') return update.session;
        if (update.type === 'checkpoint') {
          setCurrent(update.session);
          outgoing = '';
          render(true);
        }
      }
      if (chunk.done) throw new Error('连接中断。可刷新本轮状态，或继续上一次保存的任务。');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function setCurrent(session) {
  current = session;
  if (current) localStorage.setItem('last-session', current.id);
  else localStorage.removeItem('last-session');
}

async function refresh() {
  const data = await api();
  sessions = data.sessions.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  modelConnected = data.model !== '离线演示';
  byId('model').textContent = data.model;
  byId('model').dataset.mode = data.model === '离线演示' ? 'demo' : 'live';
  byId('workspace-name').textContent = data.workspace || '演示工作区';
}

function showError(text = '') {
  byId('error').textContent = text;
  byId('error').hidden = !text;
}

async function perform(work, draft = '') {
  if (busy) return;
  busy = true;
  outgoing = draft;
  showError();
  render(true);
  try {
    await work();
    await refresh();
  } catch (error) {
    showError(error.message);
    if (draft && !prompt.value) prompt.value = draft;
  } finally {
    busy = false;
    outgoing = '';
    render(true);
    if (page === 'chat' && !prompt.disabled) prompt.focus();
  }
}

function inline(node, text) {
  for (const part of text.split(/(\x60[^\x60]+\x60|\*\*[^*]+\*\*)/g)) {
    if (part.startsWith('\x60') && part.endsWith('\x60') && part.length > 2) {
      node.append(element('code', '', part.slice(1, -1)));
    } else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      node.append(element('strong', '', part.slice(2, -2)));
    } else {
      node.append(document.createTextNode(part));
    }
  }
}

function tableCells(line) {
  const content = line.trim();
  if (!content.startsWith('|')) return null;
  return content.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function formatted(text) {
  const body = element('div', 'text');
  let code;
  let group;
  for (const line of text.split('\n')) {
    if (/^\s*\x60{3}/.test(line)) {
      if (code) {
        code = undefined;
      } else {
        code = element('code');
        const pre = element('pre');
        pre.append(code);
        body.append(pre);
      }
      group = undefined;
      continue;
    }
    if (code) {
      code.append(document.createTextNode(line + '\n'));
      continue;
    }
    const columns = tableCells(line);
    const rule = tableCells(lines[index + 1] || '');
    if (columns && rule?.length === columns.length && rule.every((cell) => /^:?-{3,}:?$/.test(cell))) {
      const wrapper = element('div', 'content-table');
      const table = element('table');
      const header = table.createTHead().insertRow();
      for (const column of columns) {
        const cell = document.createElement('th');
        cell.scope = 'col';
        inline(cell, column);
        header.append(cell);
      }
      const rows = table.createTBody();
      index++;
      for (let cells; index + 1 < lines.length && (cells = tableCells(lines[index + 1]));) {
        index++;
        const row = rows.insertRow();
        for (let position = 0; position < columns.length; position++) {
          inline(row.insertCell(), cells[position] || '');
        }
      }
      wrapper.append(table);
      body.append(wrapper);
      group = undefined;
      continue;
    }
    const item = /^\s*([-*+] |\d+[.)] )(.*)$/.exec(line);
    if (item) {
      const type = /^\d/.test(item[1]) ? 'OL' : 'UL';
      if (group?.tagName !== type) {
        group = element(type);
        body.append(group);
      }
      const entry = element('li');
      inline(entry, item[2]);
      group.append(entry);
      continue;
    }
    group = undefined;
    if (!line.trim()) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const block = element(heading ? 'h4' : 'p');
    inline(block, heading ? heading[1] : line);
    body.append(block);
  }
  return body;
}

function message(role, content) {
  const card = element('article', 'message ' + role);
  const body = role === 'user' ? element('p', 'text', content) : formatted(content);
  card.append(element('p', 'role', role === 'user' ? '你' : 'KestrelFrame'), body);
  return card;
}

function welcome() {
  const section = element('section', 'welcome');
  const mark = element('span', 'brand-mark welcome-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.append(element('i'));
  const suggestions = element('div', 'suggestions');
  for (const [icon, label, description, draft] of [
    ['▤', '阅读项目', '定位入口与关键文件', '查看项目目录，定位入口和关键文件，给我一份简短的项目导览。'],
    ['✓', '制定计划', '拆解任务与验证步骤', '先问清我的目标，再帮我拆成可以逐步验证的小任务。'],
    ['±', '拟一项改动', '预览变更并审批文件', '请提出一个 hello-kestrelframe.md 文件，简要介绍 KestrelFrame，提交给我审批。'],
  ]) {
    const card = button('', 'suggestion', () => {
      prompt.value = draft;
      prompt.focus();
    });
    const glyph = element('span', 'suggestion-icon', icon);
    glyph.setAttribute('aria-hidden', 'true');
    card.append(glyph, element('strong', '', label), element('small', '', description));
    suggestions.append(card);
  }
  section.append(mark, element('h2', '', '今天要构建什么？'),
    element('p', '', '梳理代码、制定计划，或者交给 Agent 一项具体任务。'), suggestions);
  return section;
}

function fullPreview(pending) {
  const diff = element('div', 'diff');
  if (pending.before !== null) {
    const before = element('div', 'before');
    before.append(element('p', 'muted', '写入前'), element('pre', '', pending.before));
    diff.append(before);
  }
  const after = element('div', 'after');
  after.append(element('p', 'muted', pending.before === null ? '新文件内容' : '拟写入'), element('pre', '', pending.after));
  diff.append(after);
  return diff;
}

function changePreview(review) {
  const preview = element('div', 'patch');
  preview.setAttribute('aria-label', '逐行变更');
  for (const { type, text, count, before, after } of review.rows) {
    const row = element('div', 'patch-row ' + type);
    if (type === 'skip') {
      row.textContent = '… ' + count + ' 行未改动';
    } else {
      row.append(
        element('span', 'line-number', before ?? ''),
        element('span', 'line-number', after ?? ''),
        element('span', 'line-sign', type === 'remove' ? '−' : type === 'add' ? '+' : ' '),
        element('code', '', text.endsWith('\n') ? text.slice(0, -1) : text),
      );
      if (!text.endsWith('\n')) row.lastChild.append(element('span', 'line-eof', ' ⏎ 缺少换行'));
    }
    preview.append(row);
  }
  return preview;
}

function approval(pending) {
  const card = element('section', 'approval');
  const header = element('div', 'approval-header');
  const title = element('div');
  title.append(element('h3', '', '审批文件变更'), element('p', 'path', pending.path));
  header.append(title);
  card.append(header);
  const review = reviewDiff(pending.before, pending.after);
  if (review && (review.added || review.removed)) {
    const counts = element('div', 'counts');
    counts.append(element('span', 'add', '+' + review.added), element('span', 'remove', '−' + review.removed));
    header.append(counts);
    card.append(changePreview(review));
    const full = element('details', 'full-preview');
    full.append(element('summary', '', '查看完整内容'), fullPreview(pending));
    card.append(full);
  } else {
    if (review) card.append(element('p', 'muted no-change', '文件没有逐行内容变化。'));
    card.append(fullPreview(pending));
  }
  if (pending.decision) {
    card.append(button('继续处理已记录的审批', 'primary', retry));
    return card;
  }
  const actions = element('div', 'actions');
  for (const [decision, label] of [['approve', '批准写入'], ['reject', '拒绝']]) {
    actions.append(button(label, decision === 'approve' ? 'primary' : 'secondary', () => perform(async () => {
      setCurrent(await api('/' + current.id + '/decision', { approvalId: pending.id, decision }));
    })));
  }
  card.append(actions);
  return card;
}

function retry() {
  perform(async () => setCurrent(await api('/' + current.id + '/resume', {})));
}

function list(target, items, empty) {
  target.replaceChildren();
  if (!items.length) {
    target.append(element('p', 'muted', empty));
    return;
  }
  const ul = element('ul');
  for (const item of items) {
    const row = element('li');
    row.dataset.state = item.state || '';
    row.append(element('span', '', item.title));
    if (item.status) row.append(element('span', 'item-status', item.status));
    if (item.time) {
      const time = element('time', '', eventTime.format(new Date(item.time)));
      time.dateTime = item.time;
      row.append(time);
    }
    ul.append(row);
  }
  target.append(ul);
}

function renderPortfolio() {
  portfolio.replaceChildren();
  const title = element('header', 'portfolio-intro');
  title.append(
    element('h2', '', '你的副业，从这儿生长'),
    element('p', '', '记下做过的事、别人给过的反馈和一闪而过的点子。再从这些证据里找优势，挑一个值得试的小生意。'),
  );

  const add = element('form', 'portfolio-card record-form');
  add.append(element('h3', '', '记一条证据'));
  const entryType = element('select');
  entryType.id = 'entry-type';
  entryType.disabled = busy;
  for (const [value, label] of Object.entries(categories)) {
    entryType.add(new Option(label, value));
  }
  entryType.value = note.type;
  entryType.addEventListener('change', () => { note.type = entryType.value; });
  const fieldLabel = element('label', '', '记录类型');
  fieldLabel.htmlFor = entryType.id;
  const text = element('textarea');
  text.id = 'entry-text';
  text.rows = 4;
  text.maxLength = 2400;
  text.required = true;
  text.disabled = busy;
  text.placeholder = '例如：同事常来找我把杂乱的表格做成能直接用的模板。上周我用两小时整理了一个版本。';
  text.value = note.text;
  text.addEventListener('input', () => { note.text = text.value; });
  const textLabel = element('label', 'sr-only', '副业记录');
  textLabel.htmlFor = text.id;
  const save = element('button', 'primary', '保存记录');
  save.type = 'submit';
  save.disabled = busy;
  const footer = element('div', 'record-footer');
  const autoupdate = element('label', 'autoupdate');
  const checkbox = element('input');
  checkbox.type = 'checkbox';
  checkbox.disabled = busy || !modelConnected;
  checkbox.checked = note.update && modelConnected;
  checkbox.addEventListener('change', () => { note.update = checkbox.checked; });
  autoupdate.append(checkbox, '保存后生成规划提案');
  footer.append(autoupdate, save);
  add.append(fieldLabel, entryType, textLabel, text, footer);
  add.addEventListener('submit', (event) => {
    event.preventDefault();
    if (!note.text.trim()) return;
    perform(async () => {
      const { type, text, update } = note;
      await request('/api/side-hustle', { type, text });
      note.text = '';
      await loadPortfolio();
      if (update && modelConnected) await generateStrategy();
    });
  });

  const plan = element('section', 'portfolio-card strategy');
  const latest = dossier.entries.at(-1)?.id;
  const revision = dossier.strategy?.revision;
  const state = dossier.strategy
    ? (revision === latest ? '已更新至记录 #' + revision : '有新记录，等待更新')
    : '尚未生成';
  const planHeading = element('div', 'strategy-heading');
  planHeading.append(element('h3', '', '优势画像与行动规划'), element('span', 'state', state));
  plan.append(planHeading);
  if (dossier.strategy?.content) plan.append(formatted(dossier.strategy.content));
  else plan.append(element('p', 'muted', '规划会把行为证据、待验证的优势、7 天实验和 30 天路线放进同一份文档。'));
  const update = button(dossier.strategy ? '更新规划' : '生成首份规划', 'primary', () => perform(generateStrategy));
  update.disabled = busy || !latest || !modelConnected;
  const action = element('div', 'strategy-action');
  action.append(update, element('small', 'muted', modelConnected
    ? '生成时会把近期记录和上一版规划发送给当前模型。'
    : '当前是离线演示。记录可正常保存，生成规划需要连接模型。'));
  plan.append(action);

  const records = element('section', 'portfolio-card records');
  records.append(element('h3', '', '已积累 ' + dossier.entries.length + ' 条记录'));
  if (!latest) records.append(element('p', 'muted', '从一个点子、一项经验或一句真实反馈开始。'));
  for (const entry of dossier.entries.slice().reverse()) {
    const item = element('article', 'record-entry');
    const info = element('div', 'record-meta');
    const time = element('time', '', entryDate.format(new Date(entry.time)));
    time.dateTime = entry.time;
    info.append(element('strong', '', '#' + entry.id + ' · ' + categories[entry.type]), time);
    item.append(info, element('p', '', entry.text));
    records.append(item);
  }
  portfolio.append(title, add, plan, records);
}

function renderHistory() {
  history.replaceChildren();
  const search = sessionSearch.value.trim().toLocaleLowerCase();
  const matching = sessions.filter((session) => !search || session.title?.toLocaleLowerCase().includes(search));
  if (!matching.length) history.append(element('p', 'muted', search ? '没有匹配的会话' : '还没有会话'));
  for (const session of matching) {
    const item = button('', 'session', () => perform(async () => {
      setCurrent(await api('/' + session.id));
      page = 'chat';
      prompt.value = '';
    }));
    item.append(element('span', '', session.title || '未命名会话'));
    item.dataset.state = session.status;
    item.title = session.title || '未命名会话';
    if (session.id === current?.id) item.setAttribute('aria-current', 'true');
    history.append(item);
  }
}

function renderRunDetails() {
  list(byId('plan'), (current?.plan || []).map((item) => ({
    title: item.title, status: steps[item.status], state: item.status,
  })), '任务开始规划后会在这里显示。');
  list(byId('events'), (current?.events || []).slice(-30).reverse().map((event) => {
    const kind = event.type === 'approval.resolved' && event.ok && event.decision === 'approve'
      ? '已批准并写入'
      : eventLabels[event.type] || event.type;
    return {
      title: [kind, tools[event.name] || event.name || event.path, event.ok === false && '未成功'].filter(Boolean).join(' · '),
      state: event.ok === false || event.type === 'model.error' ? 'error'
        : (event.type.startsWith('approval.') || event.type === 'tool.started' ? 'approval' : 'done'),
      time: event.time,
    };
  }), '模型调用、工具结果和审批决定会显示在这里。');
}

function render(scrollToEnd = false) {
  byId('new').disabled = busy;
  const state = byId('session-state');
  state.dataset.state = busy ? 'running' : (current?.status || 'new');
  state.textContent = busy ? '处理中' : (labels[current?.status] || '新会话');
  renderHistory();
  renderRunDetails();
  const isPortfolio = page === 'portfolio';
  byId('view-title').textContent = isPortfolio ? '副业档案' : '会话';
  state.hidden = isPortfolio;
  byId('portfolio-button').disabled = busy;
  byId('portfolio-button').setAttribute('aria-current', isPortfolio ? 'page' : 'false');
  byId('input-area').hidden = isPortfolio;
  portfolio.hidden = !isPortfolio;
  feed.hidden = isPortfolio;
  if (isPortfolio) {
    renderPortfolio();
    return;
  }

  feed.replaceChildren();
  if (!current && !busy) feed.append(welcome());
  for (const item of current?.messages || []) feed.append(message(item.role, item.content));
  if (outgoing) feed.append(message('user', outgoing));
  if (busy) {
    const last = current?.events.at(-1);
    const activity = last?.type === 'tool.started' ? (tools[last.name] || last.name) : 'Agent 正在处理';
    feed.append(element('p', 'working', activity + '…'));
  }
  else if (current?.pending) feed.append(approval(current.pending));
  else if (current && current.status !== 'completed') {
    const state = element('section', 'approval');
    state.append(element('h3', '', labels[current.status] || '会话未结束'));
    if (current.error) state.append(element('p', 'error', current.error));
    if (current.status === 'running') {
      state.append(button('刷新状态', 'secondary', () => perform(async () => setCurrent(await api('/' + current.id)))));
    }
    state.append(button('继续原任务', 'secondary', retry));
    feed.append(state);
  }

  prompt.disabled = busy || Boolean(current && current.status !== 'completed');
  byId('send').disabled = prompt.disabled;
  const hint = byId('hint');
  if (current?.pending) hint.textContent = '处理文件审批后即可继续';
  else hint.replaceChildren(element('kbd', '', 'Enter'), ' 发送 · ', element('kbd', '', 'Shift + Enter'), ' 换行');
  if (scrollToEnd) requestAnimationFrame(() => {
    byId('scroll').scrollTop = byId('scroll').scrollHeight;
  });
}

sessionSearch.addEventListener('input', renderHistory);

byId('portfolio-button').addEventListener('click', () => perform(async () => {
  await loadPortfolio();
  page = 'portfolio';
}));

byId('new').addEventListener('click', () => {
  setCurrent(undefined);
  page = 'chat';
  prompt.value = '';
  showError();
  render();
  prompt.focus();
});

prompt.addEventListener('keydown', (event) => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    byId('composer').requestSubmit();
  }
});

byId('composer').addEventListener('submit', (event) => {
  event.preventDefault();
  const draft = prompt.value.trim();
  if (!draft || busy) return;
  prompt.value = '';
  perform(async () => {
    const path = current ? '/' + current.id + '/resume' : '';
    setCurrent(await api(path, { prompt: draft }));
  }, draft);
});

try {
  await Promise.all([refresh(), loadPortfolio()]);
  const last = localStorage.getItem('last-session');
  if (sessions.some(({ id }) => id === last)) setCurrent(await api('/' + last));
} catch (error) {
  showError(error.message);
}
render(true);
