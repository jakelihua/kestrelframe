import { reviewDiff } from './diff.js';
import { accountUnavailable, reloadAccount, showAccount } from './account.js';
import { actionRoute, citedRecords, experimentSummary, experimentWarning, investmentSummary, resultFacts } from './strategy.js';

const byId = (id) => document.getElementById(id);
const feed = byId('feed');
const prompt = byId('prompt');
const history = byId('sessions');
const sessionSearch = byId('session-search');
const portfolio = byId('portfolio');
const composerDock = byId('composer-dock');
const inputArea = byId('input-area');
const journalDialog = byId('journal-dialog');
const captureDialog = byId('capture-dialog');
const resultDialog = byId('result-dialog');
const evidenceDialog = byId('evidence-dialog');
const limitsDialog = byId('limits-dialog');
const categories = { idea: '点子', experience: '经历', feedback: '反馈', review: '复盘' };
const entryDate = new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', year: 'numeric' });
const chartDate = new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric', timeZone: 'UTC' });
const activityTypes = { experience: '经历', feedback: '反馈', result: '实验结果', idea: '点子', review: '复盘' };
const sidePane = matchMedia('(min-width: 1000px)');
const labels = {
  completed: '已完成', waiting_approval: '等待审批', running: '执行中',
  model_error: '模型请求失败', step_limit: '达到步数上限',
};
const steps = { pending: '待处理', in_progress: '进行中', done: '已完成' };
const tools = {
  list_files: '查看目录', read_file: '读取文件', update_plan: '更新计划',
  propose_file: '提出文件变更', delegate_readonly: '委派只读助手', read_evidence: '读取档案原文',
};
const eventTime = new Intl.DateTimeFormat('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const eventLabels = {
  'session.created': '创建会话', 'turn.started': '开始任务', 'turn.resumed': '继续任务',
  'model.completed': '模型响应', 'model.error': '模型失败', 'tool.started': '开始执行工具', 'tool.completed': '工具完成',
  'helper.tool': '子代理调用', 'helper.model.completed': '子代理模型响应',
  'approval.requested': '请求审批', 'approval.decided': '记录审批',
  'approval.resolved': '处理审批', 'turn.completed': '完成任务', 'turn.step_limit': '达到步数上限',
};

let current;
let signedIn;
let sessions = [];
let busy = false;
let outgoing = '';
let page = 'chat';
let chatMode = 'coach';
let captureSource;
let resultSubmission;
let dossier = { entries: [], strategy: null };
let note = { type: 'idea', text: '', update: false };
let modelConnected = false;
let recordFilter = 'all';
let recordSearch = '';
let recordHighlight;
let routePanel = 'steps';
let analysisRecord;
let evidenceOpener;
let activityWeeksBack = 0;
let activitySelected;
let activityNewId;
let generatingStrategy;
let failedStrategy;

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

async function request(path, data, { signal } = {}) {
  const headers = { 'X-Local-Harness': '1' };
  if (signedIn) headers['X-Kestrel-Workspace'] = signedIn.id;
  if (data !== undefined) {
    headers['Content-Type'] = 'application/json';
    headers.Accept = 'application/x-ndjson';
  }
  const response = await fetch(path, {
    headers,
    signal,
    ...(data !== undefined && { method: 'POST', body: JSON.stringify(data) }),
  });
  if (response.ok && response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
    return readRun(response);
  }
  const result = await response.json();
  if (signedIn && (response.status === 401 || result.code === 'ACCOUNT_CHANGED')) reloadAccount();
  if (!response.ok) throw new Error(result.error);
  return result;
}

const api = (path = '', data) => request('/api/sessions' + path, data);

async function loadPortfolio() {
  dossier = await request('/api/side-hustle');
}

async function generateStrategy(focusId) {
  page = 'experiment';
  routePanel = 'steps';
  setCurrent(undefined);
  chatMode = 'strategy';
  failedStrategy = undefined;
  generatingStrategy = { focusId };
  render();
  try {
    setCurrent(await request('/api/side-hustle/plan' + (focusId ? '?focus=' + focusId : ''), {}));
    if (page === 'experiment' && routePanel === 'steps' && !dossier.strategy) page = 'chat';
  } catch (error) {
    failedStrategy = { focusId };
    throw error;
  } finally {
    generatingStrategy = undefined;
  }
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
        if (update.type === 'error') {
          if (update.code === 'ACCOUNT_CHANGED') reloadAccount();
          throw new Error(update.error);
        }
        if (update.type === 'done') return update.session;
        if (update.type === 'checkpoint') {
          setCurrent(update.session);
          outgoing = '';
          if (page === 'chat') render(true);
        }
      }
      if (chunk.done) throw new Error('连接中断。可刷新本轮状态，或继续上一次保存的任务。');
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function lastSessionKey() {
  return signedIn ? 'last-session:' + signedIn.id : 'last-session';
}

function setCurrent(session) {
  if (current?.id !== session?.id) {
    byId('run-tools').open = false;
    byId('capture-status').hidden = true;
  }
  current = session;
  if (current) chatMode = current.mode;
  if (current) localStorage.setItem(lastSessionKey(), current.id);
  else localStorage.removeItem(lastSessionKey());
}

async function refresh() {
  const data = await api();
  sessions = data.sessions.sort((a, b) => (b.updated || '').localeCompare(a.updated || ''));
  modelConnected = data.modelConfigured ?? (Boolean(data.model) && data.model !== '离线演示');
  byId('model').textContent = data.model;
  byId('workspace-name').textContent = data.workspace || '本地工作区';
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
    await refresh().catch(() => {});
  } finally {
    busy = false;
    outgoing = '';
    render(true);
    if (page === 'chat' && !prompt.disabled) prompt.focus();
  }
}

function inline(node, text, evidence) {
  for (const part of text.split(/(\x60[^\x60]+\x60|\*\*[^*]+\*\*)/g)) {
    if (part.startsWith('\x60') && part.endsWith('\x60') && part.length > 2) {
      node.append(element('code', '', part.slice(1, -1)));
    } else if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      const strong = element('strong');
      inline(strong, part.slice(2, -2), evidence);
      node.append(strong);
    } else {
      for (const piece of evidence ? part.split(/(#\d+)/) : [part]) {
        const id = /^#(\d+)$/.exec(piece);
        const control = id && evidence(Number(id[1]));
        node.append(control || document.createTextNode(piece));
      }
    }
  }
}

function tableCells(line) {
  const content = line.trim();
  if (!content.startsWith('|')) return null;
  return content.replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map((cell) => cell.trim().replace(/\\\|/g, '|'));
}

function formatted(text, evidence) {
  const body = element('div', 'text');
  let code;
  let group;
  const lines = text.split('\n');
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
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
        inline(cell, column, evidence);
        header.append(cell);
      }
      const rows = table.createTBody();
      index++;
      for (let cells; index + 1 < lines.length && (cells = tableCells(lines[index + 1]));) {
        index++;
        const row = rows.insertRow();
        for (let position = 0; position < columns.length; position++) {
          inline(row.insertCell(), cells[position] || '', evidence);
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
        if (type === 'OL') group.start = Number.parseInt(item[1], 10);
        body.append(group);
      }
      const entry = element('li');
      inline(entry, item[2], evidence);
      group.append(entry);
      continue;
    }
    group = undefined;
    if (!line.trim()) continue;
    const heading = /^#{1,6}\s+(.*)$/.exec(line);
    const block = element(heading ? 'h4' : 'p');
    inline(block, heading ? heading[1] : line, evidence);
    body.append(block);
  }
  return body;
}

function message({ role, content, turn }, captureStatus) {
  const card = element('article', 'message ' + role);
  if (role === 'user' && turn !== undefined) {
    card.id = 'turn-' + turn;
    card.tabIndex = -1;
  }
  const body = role === 'user' ? element('p', 'text', content) : formatted(content);
  const name = element('p', 'role');
  if (role === 'assistant') {
    const mark = element('span', 'brand-mark message-mark');
    mark.setAttribute('aria-hidden', 'true');
    mark.append(element('i'));
    name.append(mark);
  }
  name.append(role === 'user' ? '你' : 'KestrelFrame');
  card.append(name, body);
  if (captureStatus === 'saved') card.append(element('p', 'saved-evidence', '已存入档案'));
  if (captureStatus === 'available') {
    card.append(button('存这条经历', 'message-action', () => openCapture([{ turn, content }])));
  }
  return card;
}

function openCapture(excerpts) {
  const turns = excerpts.map(({ turn }) => turn);
  captureSource = { sessionId: current.id, turn: turns.at(-1), ...(turns.length > 1 && { turns }) };
  byId('capture-text').value = excerpts.map(({ content }) => content.trim()).join('\n\n');
  byId('capture-type').value = 'experience';
  byId('capture-instructions').textContent = excerpts.length > 1
    ? '来自这次探索 · 已选 ' + excerpts.length + ' 条发言'
    : '来自这次探索 · 已选 1 条发言';
  byId('capture-error').hidden = true;
  updateCaptureLength();
  captureDialog.showModal();
  byId('capture-text').focus();
}

function updateCaptureLength() {
  const size = byId('capture-text').value.trim().length;
  const counter = byId('capture-length');
  const tooLong = size > 2400;
  counter.textContent = tooLong ? '请删减至 2400 字以内，草稿已完整保留。' : size + ' / 2400 字';
  counter.classList.toggle('error', tooLong);
  byId('save-capture').disabled = !size || tooLong;
  byId('save-capture').textContent = '保存' + categories[byId('capture-type').value];
}

function coachWelcome() {
  const section = element('section', 'welcome coach-welcome');
  const mark = element('span', 'brand-mark welcome-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.append(element('i'));
  const title = element('h2', '', modelConnected ? '最近有哪件事，' : '先记下一段真实经历');
  if (modelConnected) title.append(element('br'), '别人反复找你帮忙？');
  section.append(mark, title, element('p', '', modelConnected
    ? '讲一件做过的小事，找一个本周能验证的副业实验。'
    : '当时谁来找你，你做了什么，后来发生了什么？'));
  return section;
}

function workspaceWelcome() {
  const section = element('section', 'welcome');
  const mark = element('span', 'brand-mark welcome-mark');
  mark.setAttribute('aria-hidden', 'true');
  mark.append(element('i'));
  const suggestions = element('div', 'suggestions');
  for (const [icon, label, description, draft] of [
    ['▤', '阅读项目', '定位入口与关键文件', '查看项目目录，定位入口和关键文件，给我一份简短的项目导览。'],
    ['✓', '制定计划', '拆解任务与验证步骤', '先问清我的目标，再帮我拆成可以逐步验证的小任务。'],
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
    element('p', '', '梳理代码、制定计划，或者交给 Agent 一项具体任务。'));
  if (modelConnected) section.append(suggestions);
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
  const isStrategy = current.mode === 'strategy';
  const firstPlan = isStrategy && !pending.before;
  const card = element('section', isStrategy ? 'approval strategy-approval' : 'approval');
  const title = element('div', 'approval-heading');
  title.append(element('h2', '', firstPlan ? '审阅首个实验' : isStrategy ? '审阅新版实验' : '审批文件变更'));
  if (!isStrategy) title.append(element('p', 'path', pending.path));
  card.append(title);
  if (isStrategy) {
    const revisionMarker = /^<!-- kestrelframe-journal:(\d+) -->/;
    const revision = Number(revisionMarker.exec(pending.after)?.[1]);
    const previousRevision = Number(revisionMarker.exec(pending.before || '')?.[1] || 0);
    const before = pending.before && experimentSummary(pending.before);
    const after = experimentSummary(pending.after);
    if (!firstPlan) {
      title.append(element('p', 'subhead', (previousRevision ? '现行规划 · 记录 #' + previousRevision : '现行规划')
        + (revision ? ' → 待审草案 · 记录 #' + revision : ' → 待审草案')));
      const back = button('查看现行路线', 'secondary', () => openDocument('experiment'));
      back.disabled = false;
      title.append(back);
    } else if (revision) {
      title.append(element('p', 'subhead', '待审草案 · 档案截至记录 #' + revision));
    }
    const summary = element('dl', 'review-rows');
    const layout = element('div', 'review-layout');
    const comparison = element('div', 'review-main');
    const rationale = element('aside', 'review-rationale');
    const currentWeek = actionRoute(pending.after).weeks.find(({ week }) => week === 1);
    const action = after?.action ?? currentWeek?.text;
    const compare = element('section', 'review-compare');
    for (const [name, oldValue, newValue] of [
      ['实验目标', before?.title, after?.title],
      ['第一步', before?.action, action],
      ['观察信号', before?.signal, after?.signal],
      ['继续条件', before?.condition, after?.condition],
    ]) {
      if (!oldValue && !newValue) continue;
      const section = element('div', 'review-item');
      const columns = element('div', 'review-columns');
      if (!firstPlan) {
        const old = element('div', 'review-before');
        old.append(element('span', 'section-label', '现行'), element('p', '', oldValue || '未写明'));
        columns.append(old);
      }
      const next = element('div', 'review-after');
      if (!firstPlan) next.append(element('span', 'section-label', '待审'));
      next.append(element('p', '', newValue || '未写明'));
      columns.append(next);
      section.append(element('h3', '', name), columns);
      compare.append(section);
    }
    if (compare.childElementCount) comparison.append(compare);
    if (!action) comparison.append(element('p', 'review-warning', '请在完整草案里核对第一步。'));
    const warning = experimentWarning(after);
    if (warning) comparison.append(element('p', 'review-warning', warning));
    const evidence = dossier.entries.findLast((entry) => entry.experiment && entry.id > previousRevision && entry.id <= revision);
    if (evidence || after?.reason) {
      const basis = element('section', 'review-basis');
      basis.append(element('h3', '', '为什么调整'));
      if (after?.reason) basis.append(element('p', 'evidence-note', after.reason));
      if (evidence) {
        const facts = resultFacts(evidence);
        basis.append(element('p', 'section-label', resultLabel(evidence)),
          facts ? resultBreakdown(facts) : element('p', 'evidence-note', evidence.text),
          evidenceButton(evidence, '查看原文 #' + evidence.id));
      }
      rationale.append(basis);
    }
    for (const [key, label] of [['budget', '时间与成本'], ['scope', '能说明什么'], ['evidence', '沿用证据'], ['stop', '停止或调整']]) {
      if (after?.[key]) summary.append(row(label, after[key]));
    }
    if (summary.childElementCount) rationale.append(summary);
    if (after?.investment) rationale.append(investmentDetails(after.investment, true));
    const previousRecords = new Set(citedRecords(pending.before || '').filter((id) => id <= previousRevision));
    const proposedRecords = new Set(citedRecords(pending.after));
    const sources = dossier.entries.filter(({ id }) => id <= revision && (previousRecords.has(id) || proposedRecords.has(id)));
    if (sources.length) {
      const details = element('details', 'disclosure');
      details.append(element('summary', '', '核对计划引用的原始证据'));
      for (const entry of sources) {
        const source = element('details', 'approval-evidence');
        source.append(element('summary', '', '记录 #' + entry.id + ' · ' + recordKind(entry)),
          element('p', '', entry.text));
        details.append(source);
      }
      rationale.append(details);
    }
    layout.append(comparison);
    if (rationale.childElementCount) layout.append(rationale);
    card.append(layout);
  }

  const review = reviewDiff(pending.before, pending.after);
  const files = element('div', 'approval-files');
  if (review && (review.added || review.removed)) {
    files.append(changePreview(review));
    const full = element('details', 'full-preview');
    full.append(element('summary', '', '查看完整文件'), fullPreview(pending));
    files.append(full);
  } else {
    if (review) files.append(element('p', 'muted', '文件没有逐行内容变化。'));
    files.append(fullPreview(pending));
  }
  if (isStrategy) {
    const diff = element('details', 'disclosure');
    diff.append(element('summary', '', '逐行查看改动'), files);
    card.append(diff);
  } else card.append(files);
  if (pending.decision) {
    const resume = button('继续处理已记录的审批', 'primary', retry);
    resume.disabled = !modelConnected;
    card.append(resume);
    return card;
  }
  const actions = element('div', isStrategy ? 'actions review-actions' : 'actions');
  for (const [decision, label] of [['reject', firstPlan ? '暂不采用' : isStrategy ? '暂不更新' : '拒绝'], ['approve', firstPlan ? '采用实验' : isStrategy ? '确认更新' : '批准写入']]) {
    const control = button(label, decision === 'approve' ? 'primary' : 'secondary', () => perform(async () => {
      const session = await api('/' + current.id + '/decision', { approvalId: pending.id, decision });
      setCurrent(session);
      const resolution = session.events.find((event) => event.type === 'approval.resolved' && event.id === pending.id);
      if (resolution?.error) showError(resolution.error);
      if (session.mode === 'strategy' && session.status === 'completed'
        && (resolution?.ok || resolution?.decision === 'reject')) {
        await loadPortfolio();
        page = 'experiment';
        routePanel = 'steps';
      }
    }));
    control.disabled = !modelConnected;
    actions.append(control);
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

function openResult(strategy) {
  resultSubmission = { planHash: strategy.hash, requestId: crypto.randomUUID() };
  byId('result-form').reset();
  byId('result-investment').open = false;
  byId('result-error').hidden = true;
  byId('result-plan').textContent = strategy.revision
    ? '关联到基于记录 #' + strategy.revision + ' 的已批准规划。'
    : '关联到当前工作区的已批准规划。';
  const signal = experimentSummary(strategy.content)?.signal;
  byId('result-context').hidden = !signal;
  byId('result-context').textContent = signal ? '这次要观察：' + signal : '';
  resultDialog.showModal();
  byId('result-action').focus();
}

function row(label, value) {
  const item = element('div', 'experiment-row');
  const detail = element('dd', '', value);
  if (value.includes('\n')) detail.classList.add('multiline');
  item.append(element('dt', '', label), detail);
  return item;
}

function investmentDetails(investment, open = false) {
  const details = element('details', 'disclosure investment-details');
  details.open = open;
  const list = element('ul');
  for (const item of investment.split('\n')) list.append(element('li', '', item));
  details.append(element('summary', '', '投入明细'), list);
  return details;
}

function recordCard() {
  const records = element('section', 'records');
  const search = element('input', 'record-search');
  search.type = 'search';
  search.id = 'record-search';
  search.placeholder = '搜索正文或 #编号';
  search.setAttribute('aria-label', '搜索档案');
  search.value = recordSearch;
  search.addEventListener('input', () => {
    recordSearch = search.value;
    display();
  });
  const filters = element('div', 'record-filters');
  filters.setAttribute('aria-label', '筛选记录类型');
  const layout = element('div', 'journal-layout');
  const results = element('div', 'record-results');
  const detail = element('aside', 'journal-detail');
  detail.id = 'journal-detail';
  detail.setAttribute('aria-label', '记录详情');
  const group = (entry) => entry.experiment ? 'result' : entry.type;
  const controls = Object.entries({ all: '全部', ...activityTypes }).map(([type, label]) => {
    const filter = button(label, 'record-filter', () => {
      recordFilter = type;
      display();
    });
    const count = dossier.entries.filter((entry) => type === 'all' || group(entry) === type).length;
    filter.append(element('span', 'filter-count', String(count)));
    filter.dataset.filter = type;
    filter.disabled = false;
    filters.append(filter);
    return filter;
  });
  function select(entry) {
    recordHighlight = entry.id;
    for (const control of results.children) {
      control.setAttribute('aria-pressed', String(control.id === 'record-' + entry.id));
    }
    detail.replaceChildren(element('h3', '', '记录 #' + entry.id), recordDetails(entry));
  }
  function display() {
    for (const control of controls) control.setAttribute('aria-pressed', String(control.dataset.filter === recordFilter));
    const query = recordSearch.trim().toLowerCase();
    const entries = dossier.entries.filter((entry) => {
      if (recordFilter !== 'all' && group(entry) !== recordFilter) return false;
      if (query.startsWith('#')) return '#' + entry.id === query;
      return entry.text.toLowerCase().includes(query) || String(entry.id) === query;
    }).reverse();
    results.replaceChildren();
    detail.replaceChildren();
    if (!entries.length) {
      results.append(element('p', 'muted record-empty', query ? '没有找到匹配的记录。'
        : dossier.entries.length ? '这个类型暂时没有记录。' : '可以先记一条经历、反馈或点子。'));
      return;
    }
    for (const entry of entries) {
      const item = button('', 'record-row', () => {
        select(entry);
        if (!sidePane.matches) openEvidence(entry, item);
      });
      item.disabled = false;
      item.id = 'record-' + entry.id;
      const meta = element('span', 'record-id', '#' + entry.id);
      meta.append(recordTime(entry));
      const excerpt = resultFacts(entry)?.action ?? entry.text;
      item.append(element('span', 'category', recordKind(entry)), meta, element('span', 'record-text', excerpt));
      results.append(item);
    }
    select(entries.find(({ id }) => id === recordHighlight) ?? entries[0]);
  }
  display();
  if (dossier.entries.length) {
    records.append(search, filters);
  }
  layout.append(results, detail);
  records.append(layout);
  return records;
}

function quickCapture() {
  const add = element('form', 'portfolio-card record-form');
  const title = element('h2', '', '记一条');
  title.id = 'journal-title';
  add.append(title);
  const entryType = element('select');
  entryType.id = 'entry-type';
  entryType.disabled = busy;
  for (const [value, label] of Object.entries(categories)) {
    entryType.add(new Option(label, value));
  }
  entryType.value = note.type;
  const fieldLabel = element('label', '', '记录类型');
  fieldLabel.htmlFor = entryType.id;
  const text = element('textarea');
  text.id = 'entry-text';
  text.rows = 4;
  text.maxLength = 2400;
  text.required = true;
  text.disabled = busy;
  const examples = {
    idea: '谁遇到什么问题？你想试哪种办法？',
    experience: '当时谁来找你？你做了什么，后来发生了什么？',
    feedback: '对方说了什么，之后有没有试用、复用或转介绍？',
    review: '这次试了什么？观察到了什么，下次想调整哪一步？',
  };
  text.placeholder = examples[note.type];
  entryType.addEventListener('change', () => {
    note.type = entryType.value;
    text.placeholder = examples[note.type];
  });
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
  const options = element('details', 'full-preview');
  options.append(element('summary', '', '保存选项'), autoupdate);
  footer.append(button('取消', 'secondary', () => journalDialog.close()), save);
  const errorNote = element('p', 'error');
  errorNote.setAttribute('role', 'alert');
  errorNote.hidden = true;
  add.append(fieldLabel, entryType, textLabel, text, options, errorNote, footer);
  add.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!note.text.trim() || save.disabled) return;
    save.disabled = true;
    errorNote.hidden = true;
    try {
      const { type, text, update } = note;
      const saved = await request('/api/side-hustle', { type, text });
      note.text = '';
      await loadPortfolio();
      journalDialog.close();
      recordFilter = 'all';
      recordSearch = '';
      recordHighlight = saved.id;
      page = 'journal';
      render();
      if (update && modelConnected) perform(() => generateStrategy(saved.id));
      else byId('record-' + saved.id)?.focus();
    } catch (error) {
      errorNote.textContent = error.message;
      errorNote.hidden = false;
    } finally {
      save.disabled = false;
    }
  });

  return add;
}

function openJournalCapture(type) {
  if (type && !note.text) note.type = type;
  byId('journal-form-host').replaceChildren(quickCapture());
  journalDialog.showModal();
  byId('entry-text').focus();
}

function renderJournal() {
  const searchFocused = document.activeElement?.id === 'record-search';
  const header = element('header', 'page-header');
  const copy = element('div');
  copy.append(element('h2', '', '所有记录'),
    element('p', 'subhead', dossier.entries.length + ' 条 · 经历、反馈和实验结果'));
  header.append(copy, button('记一条', 'primary', () => openJournalCapture()));
  portfolio.replaceChildren(header, recordCard());
  if (searchFocused) byId('record-search')?.focus({ preventScroll: true });
}

function resultBreakdown(facts) {
  const details = element('dl', 'result-facts');
  details.append(row('我的动作', facts.action), row('观察结果', facts.outcome));
  const investment = investmentSummary(facts.investment);
  if (investment) details.append(row('实际投入', investment));
  return details;
}

function isSimulated(text) {
  return /^[\s【[(（]*(?:模拟|虚构|演练)(?=[\s：:】\])）经历复盘自检结果档案])/.test(text);
}

function resultLabel(entry) {
  const facts = resultFacts(entry);
  const simulated = isSimulated(facts?.action || entry.text);
  const selfTest = /自检|自测|本人试做/.test(facts?.action || '');
  return simulated ? (selfTest ? '模拟自检' : '模拟结果') : (selfTest ? '本人自检' : '实验结果');
}

function recordKind(entry) {
  if (entry.experiment) return resultLabel(entry);
  return categories[entry.type] + (isSimulated(entry.text) ? ' · 模拟' : '');
}

function recordTime(entry) {
  const time = element('time', '', entryDate.format(new Date(entry.time)));
  time.dateTime = entry.time;
  return time;
}

function recordDetails(entry, original = false) {
  const content = element('div', 'record-detail-content');
  const meta = element('p', 'record-detail-meta');
  meta.append(element('span', 'category', recordKind(entry)), recordTime(entry));
  content.append(meta);
  const facts = resultFacts(entry);
  if (facts) {
    content.append(resultBreakdown(facts));
    if (original) {
      const source = element('details', 'disclosure');
      source.append(element('summary', '', '查看完整原文'), element('p', 'evidence-note', entry.text));
      content.append(source);
    }
  } else content.append(element('p', 'evidence-note', entry.text));
  const actions = element('div', 'record-detail-actions');
  if (entry.experiment) {
    const revision = entry.experiment.planRevision;
    const label = revision ? '关联规划 #' + revision : '关联实验规划';
    if (entry.experiment.planHash === dossier.strategy?.hash) {
      const link = button(label, 'text-button', () => {
        evidenceDialog.close();
        routePanel = 'steps';
        openDocument('experiment');
      });
      link.disabled = false;
      actions.append(link);
    } else actions.append(element('span', 'muted', label));
  }
  if (entry.source) {
    const source = button('回到对话来源', 'text-button', async () => {
      evidenceDialog.close();
      await perform(async () => {
        setCurrent(await api('/' + entry.source.sessionId));
        page = 'chat';
      });
      if (current?.id === entry.source.sessionId) {
        requestAnimationFrame(() => byId('turn-' + entry.source.turn)?.focus());
      }
    });
    actions.append(source);
  }
  if (actions.childElementCount) content.append(actions);
  return content;
}

function recordLink(entry, label = '记录 #' + entry.id) {
  const control = button(label, 'record-link', () => {
    evidenceDialog.close();
    recordFilter = 'all';
    recordSearch = '';
    recordHighlight = entry.id;
    page = 'journal';
    render();
    const record = byId('record-' + entry.id);
    record?.focus({ preventScroll: true });
    record?.scrollIntoView({ block: 'nearest' });
    if (record && !sidePane.matches) openEvidence(entry, record);
  });
  control.disabled = false;
  return control;
}

function openEvidence(entry, opener) {
  byId('evidence-title').textContent = '记录 #' + entry.id;
  const content = recordDetails(entry, true);
  if (page !== 'journal') content.append(recordLink(entry, '在档案中查看'));
  byId('evidence-content').replaceChildren(content);
  evidenceOpener = opener;
  evidenceDialog.showModal();
}

function evidenceButton(entry, label = '#' + entry.id) {
  const control = button(label, 'inline-source', () => openEvidence(entry, control));
  control.disabled = false;
  control.setAttribute('aria-label', '查看原文记录 #' + entry.id);
  return control;
}

function analysisView(sections, revision) {
  const layout = element('div', 'analysis-layout');
  const analysis = element('div', 'route-analysis');
  const evidence = element('aside', 'analysis-evidence');
  evidence.id = 'analysis-evidence';
  evidence.setAttribute('aria-label', '引用原文');
  let opener;
  function select(entry) {
    for (const citation of analysis.querySelectorAll('[data-record]')) {
      citation.setAttribute('aria-pressed', String(Number(citation.dataset.record) === entry?.id));
    }
    evidence.replaceChildren();
    analysisRecord = entry?.id;
    if (!entry) {
      evidence.hidden = true;
      return;
    }
    evidence.hidden = false;
    const title = element('h3', '', '原文 · 记录 #' + entry.id);
    title.tabIndex = -1;
    const close = button('关闭', 'text-button', () => {
      select();
      opener?.focus({ preventScroll: true });
    });
    close.disabled = false;
    const heading = element('div', 'evidence-heading');
    heading.append(title, close);
    evidence.append(heading, recordDetails(entry, true), recordLink(entry, '在档案中查看'));
  }
  for (const [id, label] of [['strengths', '优势与依据'], ['options', '方向取舍'], ['review', '为何调整、何时复盘']]) {
    const text = sections[id];
    if (!text) continue;
    const block = element('section', 'analysis-block');
    block.append(element('h3', '', label), formatted(text, (number) => {
      const entry = dossier.entries.find(({ id }) => id === number && (!revision || id <= revision));
      if (!entry) return undefined;
      const citation = button('#' + entry.id, 'inline-source', () => {
        if (!sidePane.matches) return openEvidence(entry, citation);
        opener = citation;
        select(entry);
        evidence.querySelector('h3')?.focus({ preventScroll: true });
      });
      citation.disabled = false;
      citation.dataset.record = entry.id;
      citation.setAttribute('aria-label', '查看原文记录 #' + entry.id);
      return citation;
    }));
    analysis.append(block);
  }
  if (!analysis.childElementCount) analysis.append(element('p', 'muted', '这版规划还没有结构化的方向分析。可以查看完整规划。'));
  opener = analysis.querySelector('[data-record="' + analysisRecord + '"]');
  select(opener && dossier.entries.find(({ id }) => id === analysisRecord));
  layout.append(analysis, evidence);
  return layout;
}

function weeklyTimeline(weeks, recorded, condition) {
  const section = element('section', 'route-timeline');
  section.append(element('h3', '', '30 天怎么走'));
  const list = element('ol', 'route-weeks');
  const current = weeks.find(({ week }) => week === 1);
  for (const { week, text } of current ? weeks : [{ week: 1, text: '执行上方的本周实验，带回有事实的记录。' }, ...weeks]) {
    const step = element('li', week === 1 ? 'route-week active' : 'route-week');
    const marker = element('span', 'week-marker');
    marker.setAttribute('aria-hidden', 'true');
    const copy = element('div');
    const heading = element('div', 'week-heading');
    heading.append(element('h4', '', '第 ' + week + ' 周'), element('span', 'week-state', week === 1
      ? (recorded ? '已记结果' : '当前实验') : '待验证'));
    copy.append(heading, element('p', '', text));
    if (week === 1 && condition) copy.append(element('p', 'week-condition', '进入下一阶段：' + condition));
    step.append(marker, copy);
    list.append(step);
  }
  section.append(list);
  return section;
}

function routeHistory(records) {
  const history = element('details', 'route-history');
  history.append(element('summary', '', '实验记录（' + records.length + '）'));
  for (const entry of records.slice().reverse()) {
    const line = element('div', 'route-history-row');
    const time = element('time', '', entryDate.format(new Date(entry.time)));
    time.dateTime = entry.time;
    line.append(recordLink(entry, '结果 #' + entry.id), time);
    history.append(line);
  }
  return history;
}

function calendarDay(value) {
  const date = new Date(value);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000;
}

function activityView(strategy) {
  const dates = new Map();
  const today = calendarDay(Date.now());
  let earliest = today;
  for (const entry of dossier.entries) {
    const day = calendarDay(entry.time);
    earliest = Math.min(earliest, day);
    if (!dates.has(day)) dates.set(day, []);
    dates.get(day).push(entry);
  }
  const last = today - activityWeeksBack * 7;
  const days = Array.from({ length: 7 }, (_, index) => last - 6 + index);
  const peak = Math.max(1, ...days.map((day) => dates.get(day)?.length || 0));
  const total = days.reduce((count, day) => count + (dates.get(day)?.length || 0), 0);
  if (!days.includes(activitySelected)) activitySelected = days.findLast((day) => dates.has(day)) ?? last;
  const label = (day) => chartDate.format(day * 86400000);

  const panel = element('section', 'activity-panel');
  const latestResult = dossier.entries.findLast(({ experiment }) => experiment);
  if (latestResult) panel.append(resultCard(latestResult));
  const layout = element('div', 'activity-layout');
  const graph = element('div', 'activity-graph');
  const header = element('header', 'activity-header');
  const title = element('div');
  title.append(element('h3', '', '验证记录'), element('p', 'muted', label(days[0]) + ' – ' + label(last) + ' · ' + total + ' 条记录'));
  const controls = element('div', 'activity-controls');
  for (const [offset, name, arrow] of [[1, '更早 7 天', '‹'], [-1, '较新 7 天', '›']]) {
    const control = button(arrow, 'activity-pager', () => {
      activityWeeksBack += offset;
      renderPortfolio();
      const next = portfolio.querySelector('.activity-pager:not(:disabled)[data-offset="' + offset + '"]')
        || portfolio.querySelector('.activity-pager:not(:disabled)');
      next?.focus({ preventScroll: true });
    });
    control.setAttribute('aria-label', name);
    control.title = name;
    control.dataset.offset = offset;
    control.disabled = offset === 1 ? earliest >= days[0] : activityWeeksBack === 0;
    controls.append(control);
  }
  if (strategy?.hash) controls.append(button('记录结果', 'secondary', () => openResult(strategy)));
  header.append(title, controls);
  const chart = element('div', 'activity-chart');
  chart.setAttribute('role', 'group');
  chart.setAttribute('aria-label', '每日记录数量，选择一天查看详情');
  const legend = element('div', 'activity-legend');
  legend.setAttribute('aria-label', '图例');
  for (const [type, name] of Object.entries(activityTypes)) {
    const key = element('span', 'activity-key', name);
    key.dataset.type = type;
    legend.append(key);
  }
  const details = element('div', 'activity-detail');
  details.id = 'activity-detail';
  details.setAttribute('aria-label', '当天记录');
  function showDay(day) {
    activitySelected = day;
    for (const control of chart.children) control.setAttribute('aria-pressed', String(Number(control.dataset.day) === day));
    const entries = dates.get(day) || [];
    details.replaceChildren(element('h4', '', label(day) + ' · ' + entries.length + ' 条记录'));
    if (!entries.length) details.append(element('p', 'muted', '这一天没有记录。'));
    const countLabel = Object.entries(activityTypes).flatMap(([type, name]) => {
      const count = entries.filter((entry) => (entry.experiment ? 'result' : entry.type) === type).length;
      return count ? [name + ' ' + count] : [];
    }).join(' · ');
    if (countLabel) details.append(element('p', 'muted', countLabel));
    const other = entries.filter(({ experiment }) => !experiment);
    const disclosure = element('details', 'disclosure other-records');
    disclosure.append(element('summary', '', '查看当天其他记录（' + other.length + '）'));
    for (const entry of entries.slice().reverse()) {
      const item = element('article', 'activity-record');
      const type = entry.experiment ? 'result' : entry.type;
      const metadata = element('div', 'activity-record-meta');
      const key = element('span', 'activity-key', recordKind(entry));
      key.dataset.type = type;
      metadata.append(key, evidenceButton(entry, '记录 #' + entry.id));
      item.append(metadata);
      const facts = entry.experiment && resultFacts(entry);
      item.append(facts ? resultBreakdown(facts) : element('p', 'evidence-note', entry.text));
      (entry.experiment ? details : disclosure).append(item);
    }
    if (other.length) details.append(disclosure);
  }
  for (const day of days) {
    const entries = dates.get(day) || [];
    const counts = Object.fromEntries(Object.keys(activityTypes).map((type) => [type, 0]));
    for (const entry of entries) counts[entry.experiment ? 'result' : entry.type]++;
    const control = button('', 'activity-day', () => showDay(day));
    control.disabled = false;
    control.dataset.day = day;
    control.setAttribute('aria-controls', details.id);
    const breakdown = Object.entries(counts).filter(([, count]) => count)
      .map(([type, count]) => activityTypes[type] + ' ' + count + ' 条');
    control.setAttribute('aria-label', [label(day) + '，' + entries.length + ' 条记录', ...breakdown].join('，'));
    const column = element('span', 'activity-column');
    const marks = element('span', 'activity-marks');
    marks.style.height = (entries.length ? 80 * entries.length / peak : 3) + '%';
    if (entries.some(({ id }) => id === activityNewId)) marks.classList.add('activity-added');
    if (entries.length) {
      marks.append(element('span', 'activity-count', String(entries.length)));
      for (const [type, count] of Object.entries(counts)) {
        if (!count) continue;
        const segment = element('span', 'activity-segment');
        segment.dataset.type = type;
        segment.style.flexGrow = count;
        marks.append(segment);
      }
    }
    if (counts.result) column.classList.add('has-result');
    column.append(marks);
    control.append(column, element('span', 'activity-date', label(day)));
    chart.append(control);
  }
  showDay(activitySelected);
  activityNewId = undefined;
  graph.append(header, chart, legend);
  layout.append(graph, details);
  panel.append(layout);
  return panel;
}

function resultCard(entry) {
  const card = element('section', 'route-side-card latest-result');
  card.append(element('h3', '', '最新实验结果'));
  if (!entry) {
    card.append(element('p', 'muted', '完成行动后，在这里回看你的结果。'));
    return card;
  }
  const facts = resultFacts(entry);
  card.append(element('p', 'result-meta', '记录 #' + entry.id + ' · ' + resultLabel(entry)));
  if (facts?.action) card.append(element('p', 'result-summary', facts.action.replace(/^【模拟(?:自检)?】/, '')));
  card.append(element('p', facts?.action ? 'muted result-summary' : 'result-summary', facts?.outcome || entry.text));
  const investment = investmentSummary(facts?.investment);
  if (investment) card.append(element('p', 'muted result-summary', '实际投入 ' + investment));
  card.append(evidenceButton(entry, '查看原文'));
  return card;
}

function routeUpdate(strategy) {
  const listed = sessions.find(({ mode }) => mode === 'strategy');
  const latest = current?.mode === 'strategy'
    && (!listed || listed.id === current.id || !sessions.some(({ id }) => id === current.id)) ? current : listed;
  if (generatingStrategy) {
    const status = element('div', 'route-run-status');
    status.setAttribute('role', 'status');
    const focus = generatingStrategy.focusId;
    status.append(element('strong', '', '正在生成实验草案'),
      element('p', '', focus ? '记录 #' + focus + ' 已保存，可以先回看档案。' : '可以先回看档案或现行路线。'));
    return status;
  }
  if (latest && latest.status !== 'completed') {
    const label = latest.status === 'waiting_approval' ? (strategy ? '查看待审更新' : '审阅首个实验')
      : latest.status === 'model_error' || latest.status === 'step_limit' ? '继续上次生成' : '查看生成进度';
    return button(label, 'secondary', () => perform(async () => {
      setCurrent(await api('/' + latest.id));
      page = 'chat';
    }));
  }
  if (failedStrategy) {
    const status = element('div', 'route-run-status');
    const focusId = failedStrategy.focusId;
    status.append(element('strong', '', '生成连接中断'),
      element('p', '', focusId ? '记录 #' + focusId + ' 已保存。' : '档案已保存。'),
      button('重新请求草案', strategy ? 'secondary' : 'primary', () => perform(() => generateStrategy(focusId))));
    return status;
  }
  const hasResult = dossier.entries.some((entry) => entry.experiment && entry.id > (strategy?.revision || 0));
  const update = button(strategy ? (hasResult ? '根据结果更新' : '更新规划') : '生成实验',
    strategy ? 'secondary' : 'primary', () => perform(() => generateStrategy()));
  update.disabled = busy || !dossier.entries.length || !modelConnected;
  return update;
}

function editLimitsButton() {
  const control = button('设置投入上限', 'secondary', () => {
    const { weeklyMinutes, cashCents } = dossier.limits || {};
    byId('weekly-minutes').value = weeklyMinutes ?? '';
    byId('cash-budget').value = cashCents === undefined ? '' : cashCents / 100;
    byId('limits-error').hidden = true;
    limitsDialog.showModal();
    byId('weekly-minutes').focus();
  });
  control.id = 'edit-limits';
  return control;
}

function renderPortfolio() {
  const strategy = dossier.strategy;
  if (!strategy?.content) {
    const empty = element('section', 'route-empty');
    empty.append(element('h2', '', '从一件做过的事开始'), element('p', 'subhead', dossier.entries.length
      ? '用档案里的经历生成一个本周能完成的小实验。'
      : '记下一段做过的事，为你的第一个副业实验留一条依据。'));
    if (dossier.entries.length) empty.append(routeUpdate(null));
    else empty.append(button('记录经历', 'primary', () => openJournalCapture('experience')));
    if (dossier.entries.length && !modelConnected) empty.append(element('p', 'muted', '连接模型后即可生成实验。'));
    empty.append(editLimitsButton());
    portfolio.replaceChildren(empty);
    return;
  }

  const revision = strategy.revision || 0;
  const summary = experimentSummary(strategy.content);
  const { direction, weeks, sections } = actionRoute(strategy.content);
  const recorded = strategy.hash && dossier.entries.findLast((entry) => entry.experiment?.planHash === strategy.hash);
  const latestResult = dossier.entries.findLast(({ experiment }) => experiment);
  const source = dossier.entries.find(({ id }) => id === revision);
  const intro = element('header', 'route-intro');
  intro.append(element('p', 'section-label', '当前方向'), element('h2', '', direction || '我的行动路线'));
  if (source) intro.append(evidenceButton(source, '依据 #' + source.id));
  intro.append(editLimitsButton());
  const panels = element('nav', 'route-panels');
  panels.setAttribute('aria-label', '副业路线视图');
  for (const [key, label] of [['steps', '行动路线'], ['analysis', '方向分析'], ['activity', '记录图']]) {
    const tab = button(label, 'route-tab', () => {
      routePanel = key;
      renderPortfolio();
      portfolio.querySelector('.route-tab[aria-pressed=true]')?.focus({ preventScroll: true });
    });
    tab.disabled = false;
    tab.setAttribute('aria-pressed', String(routePanel === key));
    panels.append(tab);
  }
  portfolio.replaceChildren(intro, panels);
  if (routePanel === 'activity') {
    portfolio.append(activityView(strategy));
    return;
  }
  if (routePanel === 'analysis') {
    portfolio.append(analysisView(sections, strategy.revision), fullPlan(strategy));
    return;
  }

  const layout = element('div', 'route-layout');
  const focus = element('div', 'route-focus');
  const card = element('section', 'current-experiment');
  const action = summary?.action ?? weeks.find(({ week }) => week === 1)?.text;
  const title = element('div', 'action-copy');
  const kicker = element('div', 'action-kicker');
  kicker.append(element('span', '', '今天先做'));
  const time = action?.match(/(?:用|花|先拿出)\s*(\d+(?:\.\d+)?\s*(?:分钟|小时))/)?.[1];
  if (time) kicker.append(element('span', 'action-time', time));
  const firstLine = action?.split('\n')[0].replace(/^(?:(?:今天|现在|今晚|先)\s*)?(?:用|花|先拿出)\s*\d+(?:\.\d+)?\s*(?:分钟|小时)(?:内)?[，,、；：:\s]+/, '');
  const sentence = firstLine?.match(/^.{10,64}?[。！？]/)?.[0];
  const headline = summary?.actionTitle || sentence || firstLine;
  title.append(kicker, element('h3', headline?.length > 34 ? 'long-action' : '', headline || '查看本周实验'));
  if (headline && headline !== action) {
    const detail = element('details', 'action-details');
    detail.append(element('summary', '', '查看完整操作'), element('p', '', action));
    title.append(detail);
  }
  if (strategy.hash) title.append(button('记录结果', 'primary route-cta', () => openResult(strategy)));
  card.append(title);
  if (!action) card.append(fullPlan(strategy));
  focus.append(card);
  if (summary?.title || summary?.signal) {
    const target = element('section', 'route-target');
    target.append(element('h3', '', '本周要验证'),
      element('p', '', summary.title || summary.signal));
    const detail = element('details', 'disclosure');
    detail.append(element('summary', '', '观察信号与判定范围'));
    const facts = element('dl');
    for (const [key, label] of [['signal', '观察什么'], ['scope', '能说明什么'], ['channel', '在哪验证']]) {
      if (summary[key]) facts.append(row(label, summary[key]));
    }
    if (facts.childElementCount) {
      detail.append(facts);
      target.append(detail);
    }
    focus.append(target);
  }

  const side = element('aside', 'route-side');
  const result = resultCard(latestResult);
  if (latestResult && !recorded) {
    result.append(element('p', 'muted result-meta', '当前规划尚无结果。'));
  }
  result.append(routeUpdate(strategy));
  side.append(result);
  if (summary?.budget) {
    const budget = element('section', 'route-side-card route-budget');
    budget.append(element('h3', '', '本周投入'), element('p', '', summary.budget));
    if (summary.investment) budget.append(investmentDetails(summary.investment));
    side.append(budget);
  }
  const roadmap = element('div', 'route-roadmap');
  if (weeks.length) roadmap.append(weeklyTimeline(weeks, recorded, summary?.condition));
  else if (sections.roadmap) {
    const timeline = element('section', 'route-timeline');
    timeline.append(element('h3', '', '30 天路线'), formatted(sections.roadmap));
    roadmap.append(timeline);
  }
  const records = dossier.entries.filter((entry) => entry.experiment);
  if (records.length) roadmap.append(routeHistory(records));
  if (action) roadmap.append(fullPlan(strategy));
  layout.append(focus, side, roadmap);
  portfolio.append(layout);
}

function fullPlan(strategy) {
  const details = element('details', 'full-preview route-full');
  details.append(element('summary', '', '查看完整规划'), formatted(strategy.content));
  return details;
}

function renderHistory() {
  history.replaceChildren();
  const search = sessionSearch.value.trim().toLocaleLowerCase();
  const matching = sessions.filter((session) => !search || session.title?.toLocaleLowerCase().includes(search));
  if (!matching.length) history.append(element('p', 'muted', search ? '没有匹配的会话' : '还没有会话'));
  for (const session of (search ? matching : matching.slice(0, 6))) {
    const item = button('', 'session', () => perform(async () => {
      setCurrent(await api('/' + session.id));
      page = 'chat';
      prompt.value = '';
    }));
    item.append(element('span', 'conversation-icon', '▱'), element('span', '', session.title || '未命名会话'));
    item.firstElementChild.setAttribute('aria-hidden', 'true');
    item.dataset.state = session.status;
    item.title = session.title || '未命名会话';
    if (session.id === current?.id) item.setAttribute('aria-current', 'true');
    history.append(item);
  }
}

function renderRunDetails() {
  const paused = current?.status === 'waiting_approval';
  list(byId('plan'), paused ? [] : (current?.plan || []).map((item) => ({
    title: item.title, status: steps[item.status], state: item.status,
  })), paused ? '草案已就绪，等待你的确认。' : '任务开始规划后会在这里显示。');
  list(byId('events'), (current?.events || []).slice(-30).reverse().map((event) => {
    const kind = event.type === 'approval.resolved' && event.ok && event.decision === 'approve'
      ? '已批准并写入'
      : eventLabels[event.type] || event.type;
    const usage = [['input', '输入'], ['output', '输出'], ['cacheHit', '缓存命中'], ['cacheMiss', '缓存未命中']]
      .filter(([key]) => event.usage?.[key] !== undefined).map(([key, label]) => label + ' ' + event.usage[key]);
    const evidence = event.evidenceId && (event.reused ? '引用记录 #' : '记录 #') + event.evidenceId;
    return {
      title: [kind, tools[event.name] || event.name || event.path, evidence, usage.length && usage.join(' / ') + ' Token', event.ok === false && '未成功'].filter(Boolean).join(' · '),
      state: event.ok === false || event.type === 'model.error' ? 'error'
        : (event.type.startsWith('approval.') || event.type === 'tool.started' ? 'approval' : 'done'),
      time: event.time,
    };
  }), '模型调用、工具结果和审批决定会显示在这里。');
}

function render(scrollToEnd = false) {
  const isChat = page === 'chat';
  const isWelcome = isChat && !current && !busy;
  const main = byId('main');
  main.className = isWelcome ? 'welcome-view' : isChat ? (current?.pending && current.mode === 'strategy' ? 'review-view' : 'chat-view')
    : page === 'experiment' ? 'document-view route-view' : 'document-view journal-view';
  for (const [id, selected] of [['new', isChat && chatMode === 'coach'], ['portfolio-button', page === 'experiment'],
    ['journal-button', page === 'journal']]) {
    byId(id).disabled = busy && id === 'new';
    byId(id).setAttribute('aria-current', selected ? 'page' : 'false');
  }
  byId('workspace-chat').disabled = busy;
  const state = byId('session-state');
  state.dataset.state = busy ? 'running' : (current?.status || 'new');
  state.textContent = busy ? '处理中' : (labels[current?.status] || '');
  state.hidden = !isChat || (!busy && (!current || current.status === 'completed'));
  byId('view-title').textContent = page === 'experiment' ? '副业路线' : page === 'journal' ? '副业档案'
    : chatMode === 'coach' ? (current ? '副业对话' : '开始探索') : chatMode === 'strategy' ? '规划更新' : '工作区对话';
  renderHistory();
  const toolsPanel = byId('run-tools');
  toolsPanel.hidden = !isChat || !current?.events?.length;
  if (!toolsPanel.hidden) renderRunDetails();
  if (inputArea.parentElement !== composerDock) composerDock.append(inputArea);
  portfolio.hidden = isChat;
  feed.hidden = !isChat;
  inputArea.hidden = !isChat || !modelConnected || Boolean(current?.pending);
  if (!isChat) {
    byId('capture-status').hidden = true;
    if (page === 'journal') renderJournal();
    else renderPortfolio();
    return;
  }

  feed.replaceChildren();
  if (isWelcome) {
    const welcome = chatMode === 'coach' ? coachWelcome() : workspaceWelcome();
    if (modelConnected) welcome.append(inputArea);
    if (chatMode === 'coach') {
      const footer = element('div', 'welcome-actions');
      footer.append(button(modelConnected ? '直接存入档案' : '记录经历',
        modelConnected ? 'text-button' : 'primary', () => openJournalCapture('experience')));
      if (modelConnected) footer.append(element('span', 'composer-shortcut', 'Enter 发送'));
      welcome.append(footer);
    }
    feed.append(welcome);
  }
  const canCapture = !busy && current?.mode === 'coach';
  const savedTurns = new Set(canCapture ? dossier.entries
    .filter(({ source }) => source?.sessionId === current.id)
    .flatMap(({ source }) => source.turns ?? [source.turn]) : []);
  const unsaved = [];
  if (!(current?.mode === 'strategy' && current.pending)) {
    for (const item of current?.messages || []) {
      if (canCapture && item.role === 'user') {
        const saved = savedTurns.has(item.turn);
        if (!saved) unsaved.push(item);
        feed.append(message(item, saved ? 'saved' : 'available'));
      } else feed.append(message(item));
    }
  }
  if (unsaved.length > 1) {
    feed.append(button('合并存档（' + unsaved.length + ' 条）', 'secondary', () => openCapture(unsaved)));
  }
  if (outgoing) feed.append(message({ role: 'user', content: outgoing }));
  prompt.placeholder = chatMode === 'coach' ? (isWelcome ? '讲一个真实的小例子…' : '继续聊这个例子…')
    : '描述一个目标，或问问当前项目…';
  if (busy) {
    const last = current?.events.at(-1);
    const activity = last?.type === 'tool.started' ? (tools[last.name] || last.name) : '正在处理';
    feed.append(element('p', 'working', chatMode === 'strategy'
      ? (current?.pending ? '准备审阅草案…' : '正在整理记录并拟定实验…')
      : activity + '…'));
  } else if (current?.pending) feed.append(approval(current.pending));
  else if (current && current.status !== 'completed') {
    const outcome = element('section', 'approval run-outcome');
    const planSaved = current.mode === 'strategy' && current.events.some((event) => event.type === 'approval.resolved'
      && event.decision === 'approve' && event.ok);
    outcome.append(element('h2', '', labels[current.status] || '会话未结束'));
    if (current.status === 'model_error') {
      const strategy = current.mode === 'strategy';
      const message = planSaved ? '规划已经保存。模型还没完成最后的回复，可以查看规划或继续原任务。'
        : strategy ? '这次规划生成暂停了。档案和已有规划都已保留，可以从上次保存的进度继续。'
        : '模型暂时没有完成回复。你的消息已保存，可以继续原任务。';
      const notice = element('p', 'subhead', message);
      notice.setAttribute('role', 'status');
      outcome.append(notice);
    }
    if (current.status === 'running') {
      outcome.append(button('刷新状态', 'secondary', () => perform(async () => setCurrent(await api('/' + current.id)))));
    }
    const actions = element('div', 'outcome-actions');
    const resume = button('继续原任务', current.status === 'model_error' ? 'primary' : 'secondary', retry);
    resume.disabled = !modelConnected;
    actions.append(resume);
    if (current.status === 'model_error') {
      actions.append(button(planSaved ? '查看已保存的规划' : '查看副业档案', 'secondary',
        () => openDocument(planSaved ? 'experiment' : 'journal')));
    }
    outcome.append(actions);
    if (current.error) {
      const details = element('details', 'disclosure');
      details.append(element('summary', '', '查看错误详情'), element('p', 'error', current.error));
      outcome.append(details);
    }
    feed.append(outcome);
  }

  if (!modelConnected) {
    const notice = element('p', 'model-notice', '未配置模型。配置 DeepSeek 或兼容模型后，即可开始对话和生成规划。');
    (isWelcome ? feed.firstElementChild : feed).append(notice);
  }
  prompt.disabled = busy || !modelConnected || Boolean(current && current.status !== 'completed');
  byId('send').disabled = prompt.disabled;
  if (scrollToEnd && !isWelcome) requestAnimationFrame(() => {
    const scroll = byId('scroll');
    scroll.scrollTop = current?.pending ? 0 : scroll.scrollHeight;
  });
}

sessionSearch.addEventListener('input', renderHistory);

async function openDocument(view) {
  recordHighlight = undefined;
  page = view;
  render();
  byId('scroll').scrollTop = 0;
  if (busy) return;
  try {
    const updated = await request('/api/side-hustle');
    if (!busy && page === view) {
      dossier = updated;
      render();
    }
  } catch (error) {
    if (page === view) showError(error.message);
  }
}
byId('portfolio-button').addEventListener('click', () => openDocument('experiment'));
byId('journal-button').addEventListener('click', () => openDocument('journal'));
window.addEventListener('hashchange', () => {
  if (location.hash === '#route' && page !== 'experiment') openDocument('experiment');
});

function beginChat(mode) {
  setCurrent(undefined);
  chatMode = mode;
  page = 'chat';
  prompt.value = '';
  showError();
  byId('capture-status').hidden = true;
  render();
  prompt.focus();
}

byId('new').addEventListener('click', () => beginChat('coach'));
byId('workspace-chat').addEventListener('click', () => beginChat('workspace'));
evidenceDialog.addEventListener('close', () => {
  if (evidenceDialog.open) return;
  if (evidenceOpener?.isConnected) evidenceOpener.focus({ preventScroll: true });
  evidenceOpener = undefined;
});
byId('cancel-limits').addEventListener('click', () => limitsDialog.close());
byId('limits-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const save = byId('save-limits');
  if (save.disabled) return;
  const time = byId('weekly-minutes');
  const cash = byId('cash-budget');
  const error = byId('limits-error');
  save.disabled = true;
  error.hidden = true;
  try {
    dossier.limits = await request('/api/side-hustle/limits', {
      weeklyMinutes: time.value === '' ? null : time.valueAsNumber,
      cashCents: cash.value === '' ? null : Math.round(cash.valueAsNumber * 100),
    });
    limitsDialog.close();
    renderPortfolio();
    byId('edit-limits')?.focus();
  } catch (failure) {
    error.textContent = failure.message;
    error.hidden = false;
  } finally {
    save.disabled = false;
  }
});
byId('cancel-result').addEventListener('click', () => resultDialog.close());
byId('no-reply').addEventListener('click', () => {
  const outcome = byId('result-outcome');
  if (!outcome.value.trim()) outcome.value = '截至复盘，没有收到回复。';
  outcome.focus();
});
byId('result-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const control = byId('save-result');
  const feedback = byId('result-error');
  const minutes = byId('result-minutes');
  const cash = byId('result-cash');
  control.disabled = true;
  feedback.hidden = true;
  try {
    const result = await request('/api/side-hustle/result', {
      ...resultSubmission, action: byId('result-action').value, outcome: byId('result-outcome').value,
      actual: {
        minutes: minutes.value === '' ? null : minutes.valueAsNumber,
        cashCents: cash.value === '' ? null : Math.round(cash.valueAsNumber * 100),
      },
    });
    await loadPortfolio();
    activityWeeksBack = 0;
    activitySelected = calendarDay(result.time);
    activityNewId = result.id;
    resultDialog.close();
    render();
    portfolio.querySelector('.route-cta, .activity-day[aria-pressed=true]')?.focus();
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    control.disabled = false;
  }
});

byId('cancel-capture').addEventListener('click', () => captureDialog.close());
byId('capture-text').addEventListener('input', updateCaptureLength);
byId('capture-type').addEventListener('change', updateCaptureLength);
byId('capture-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const control = byId('save-capture');
  const feedback = byId('capture-error');
  const field = byId('capture-text');
  const typeField = byId('capture-type');
  const type = typeField.value;
  const text = field.value.trim();
  if (!text || text.length > 2400 || control.disabled) return;
  control.disabled = true;
  field.readOnly = true;
  typeField.disabled = true;
  feedback.hidden = true;
  try {
    const saved = await request('/api/side-hustle', { type, text, source: captureSource });
    await loadPortfolio();
    captureDialog.close();
    const status = byId('capture-status');
    status.replaceChildren(element('span', '', '已保存' + categories[saved.type] + ' #' + saved.id),
      recordLink(saved, '查看记录'));
    if (modelConnected) status.append(button('用这条记录生成实验', 'primary', () => perform(() => generateStrategy(saved.id))));
    status.hidden = false;
    render(true);
    (status.querySelector('.primary') || status.querySelector('.record-link'))?.focus({ preventScroll: true });
  } catch (error) {
    feedback.textContent = error.message;
    feedback.hidden = false;
  } finally {
    field.readOnly = false;
    typeField.disabled = false;
    updateCaptureLength();
  }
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
  if (!draft || busy || !modelConnected) return;
  prompt.value = '';
  perform(async () => {
    const path = current ? '/' + current.id + '/resume' : '';
    setCurrent(await api(path, current ? { prompt: draft } : { prompt: draft, mode: chatMode }));
  }, draft);
});

async function launch() {
  let config;
  try {
    config = await request('/api/account');
  } catch (error) {
    accountUnavailable(error.message);
    return;
  }
  signedIn = config.account;
  if (config.mode === 'accounts') {
    showAccount(config, request);
    if (!signedIn) return;
  }
  byId('workspace-shell').hidden = false;
  try {
    await Promise.all([refresh(), loadPortfolio()]);
    const last = localStorage.getItem(lastSessionKey());
    if (sessions.some(({ id, status }) => id === last && status !== 'completed')) setCurrent(await api('/' + last));
    if (location.hash === '#route') page = 'experiment';
  } catch (error) {
    showError(error.message);
  }
  render(true);
}

await launch();
