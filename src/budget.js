const fields = {
  weeklyMinutes: { label: '每周时间', max: 7 * 24 * 60, unit: '分钟' },
  cashCents: { label: '现金预算', max: Number.MAX_SAFE_INTEGER, unit: '分（人民币）' },
};

export function parseBudget(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => !Object.hasOwn(fields, key))) {
    throw new Error('请提交有效的时间和现金上限。');
  }
  const budget = {};
  for (const [key, { label, max, unit }] of Object.entries(fields)) {
    const amount = input[key];
    if (amount === undefined || amount === null) continue;
    if (!Number.isSafeInteger(amount) || amount < 0 || amount > max) throw new Error(label + '须以' + unit + '填写非负整数。');
    budget[key] = amount;
  }
  return budget;
}

export function parseActualInvestment(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some((key) => key !== 'minutes' && key !== 'cashCents')) {
    throw new Error('请提交有效的实际耗时和支出。');
  }
  const actual = {};
  for (const [key, label] of [['minutes', '实际耗时（分钟）'], ['cashCents', '实际支出（人民币分）']]) {
    const amount = input[key];
    if (amount === undefined || amount === null) continue;
    if (!Number.isSafeInteger(amount) || amount < 0) throw new Error(label + '须填写非负整数。');
    actual[key] = amount;
  }
  return actual;
}

const numeral = '(\\d+(?:\\.\\d+)?|[零〇一二两三四五六七八九十]+|半)';
const weekly = new RegExp('^(?:我(?:本人)?\\s*)?每周\\s*(?:最多|只能|仅有|仅|可投入|可以投入|能投入|可用|不超过|上限(?:为)?)\\s*' + numeral + '\\s*(小时|分钟)$');
const cash = new RegExp('^(?:我(?:的)?\\s*)?(?:本周)?(?:现金)?预算(?:上限)?\\s*(?:是|为|最多|不超过|[:：])?\\s*' + numeral + '\\s*元$');

function number(value) {
  if (/^\d/.test(value)) return Number(value);
  if (value === '半') return 0.5;
  const digit = (text) => '零一二三四五六七八九'.indexOf(text === '两' ? '二' : text === '〇' ? '零' : text);
  if (/^[零〇一二两三四五六七八九]$/.test(value)) return digit(value);
  if (/^[一二两三四五六七八九]?十[一二三四五六七八九]?$/.test(value)) {
    const [tens, units] = value.split('十');
    return (tens ? digit(tens) : 1) * 10 + (units ? digit(units) : 0);
  }
  return NaN;
}

function bounded(key, amount) {
  return Number.isSafeInteger(amount) && amount >= 0 && amount <= fields[key].max ? amount : undefined;
}

export function budgetFromRecords(entries) {
  const budget = {};
  for (const { text, type } of entries.slice().reverse()) {
    if (Object.keys(budget).length === Object.keys(fields).length) break;
    for (const clause of text.normalize('NFKC').split(/[。!?;,、\n]/).reverse()) {
      const statement = clause.trim();
      if (type === 'feedback' && !statement.startsWith('我')) continue;
      const time = weekly.exec(statement);
      const money = cash.exec(statement);
      if (time && !Object.hasOwn(budget, 'weeklyMinutes')) {
        const total = bounded('weeklyMinutes', number(time[1]) * (time[2] === '小时' ? 60 : 1));
        if (total !== undefined) budget.weeklyMinutes = total;
      }
      if (money && !Object.hasOwn(budget, 'cashCents')) {
        const total = number(money[1]) * 100;
        const rounded = Math.round(total);
        if (Math.abs(rounded - total) < 0.001 && bounded('cashCents', rounded) !== undefined) budget.cashCents = rounded;
      }
    }
  }
  return budget;
}

function display(key, amount) {
  const cents = amount % 100;
  const cash = Math.floor(amount / 100) + (cents ? '.' + String(cents).padStart(2, '0').replace(/0$/, '') : '');
  const value = key === 'cashCents' ? cash + ' 元' : amount + ' 分钟';
  return fields[key].label + ' ' + value;
}

export function budgetPrompt(limits) {
  const caps = Object.entries(limits).map(([key, amount]) => display(key, amount)).join('、');
  return '本轮投入上限为 ' + caps + '。用 propose_file 的 budget.steps 按顺序提交本周各项动作及用户的投入估计，'
    + '例如准备材料、联系、整理结果，算上必要的跟进。每项仅填上限已知的维度，weeklyMinutes 的单位是分钟，cashCents 的单位是人民币分。'
    + '按动作估算，不必用满上限。若没有支出，填写 0。区分用户占用的工时与对方独立试用的时间。'
    + '正文写具体安排，时间与成本总额及投入明细由系统生成。保留「## 7 天验证」标题。';
}

export function proposalBudgetSchema(parameters, limits, itemized) {
  const properties = Object.fromEntries(Object.keys(limits).map((key) => [
    key, { type: 'integer', minimum: 0, maximum: limits[key], description: '计划投入，单位：' + fields[key].unit },
  ]));
  const totals = { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
  const step = {
    ...totals,
    properties: { action: { type: 'string', minLength: 1, maxLength: 60, description: '一项具体动作，单行，不含用量或记录编号' }, ...properties },
    required: ['action', ...totals.required],
  };
  const budget = itemized ? { type: 'object', additionalProperties: false, required: ['steps'], properties: {
    steps: { type: 'array', minItems: 1, maxItems: 8, items: step },
  } } : totals;
  return {
    ...parameters,
    properties: { ...parameters.properties, budget },
    required: [...parameters.required, 'budget'],
  };
}

function plannedSteps(input, limits) {
  if (Object.keys(input ?? {}).length !== 1 || !Array.isArray(input.steps) || input.steps.length < 1 || input.steps.length > 8) {
    throw new Error('请在 budget.steps 中按顺序填写 1–8 项本周动作和对应的投入估计。');
  }
  const keys = Object.keys(limits);
  return input.steps.map((entry) => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) throw new Error('每项投入明细必须包含动作与投入数值。');
    const { action, ...amounts } = entry;
    if (typeof action !== 'string' || !action.trim() || action.length > 60 || /[\p{Cc}\p{Zl}\p{Zp}<>]|#\d/u.test(action)) {
      throw new Error('投入明细的动作须为不带记录编号的 1–60 字单行文本。');
    }
    const budget = parseBudget(amounts);
    if (Object.keys(budget).length !== keys.length || keys.some((key) => budget[key] === undefined)) {
      throw new Error('每项动作都须填写且仅填写已知上限的投入维度。没有投入请填 0。');
    }
    checkActionTotals(action.normalize('NFKC'), budget);
    return { action: action.trim(), budget };
  });
}

const weeklyHeading = /^##[ \t]+(?:7[ \t]*天(?:验证|实验)|本周(?:主)?实验)[ \t]*$/m;
const cashUnknown = /(?:预算(?:上限|数据|信息)?(?:尚|仍|暂)?(?:未知|未定|不明|未(?:提供|明确|说明))|(?:没有|暂无|未提供|缺少|无(?:任何)?)[^。！？；\n]{0,30}预算(?:信息|数据|上限))/;
const timeUnknown = /(?:每周(?:可用)?时间|时间上限|工时上限)(?:尚|仍|暂)?(?:未知|未定|不明|未(?:提供|明确|说明))/;
const explicitAmount = new RegExp('^\\s*(?:[-*+]\\s*)?(时间预算|每周工时|总工时|现金预算|预算|工时上限|时间上限|现金上限|预算上限)(?:\\s*(\\(上限\\)))?\\s*[:：]\\s*(约|预计|最多|不超过|≤)?\\s*' + numeral + '\\s*(分钟|小时|元)', 'gm');
const outlay = new RegExp('(?:花费|花掉|花|支付|支出|购买|投入|使用|用时|耗时|耗费|需要|用|(?:费用|成本|[\\p{Script=Han}]{1,5}费)\\s*:)\\s*'
  + '(?:约\\s*)?(人民币|¥)?\\s*' + numeral + '\\s*(?:[-~至到]\\s*' + numeral + '\\s*)?(分钟|小时|元|块钱)?', 'gu');
const recurringDays = new RegExp('(?:连续\\s*)?' + numeral + '\\s*天\\s*(?:每天|每日|各)\\s*$');
const firstWeek = /^[ \t]*(?:[-+|]\s*)?第\s*[一1]\s*周\s*[:|]/m;
const nextWeek = /^##\s+|^[ \t]*(?:[-+|]\s*)?第\s*[二三四234]\s*周\s*[:|]/m;

export function plannedInvestment(content) {
  const heading = weeklyHeading.exec(content);
  if (!heading) return {};
  const row = /^\r?\n时间与成本：([^\r\n]+)/.exec(content.slice(heading.index + heading[0].length))?.[1];
  if (!row) return {};
  const plan = {};
  const minutes = /(?:^|、)计划每周时间 (\d+) 分钟（上限 /.exec(row);
  const cash = /(?:^|、)计划现金预算 (\d+)(?:\.(\d{1,2}))? 元（上限 /.exec(row);
  if (minutes) plan.minutes = Number(minutes[1]);
  if (cash) plan.cashCents = Number(cash[1]) * 100 + Number((cash[2] || '').padEnd(2, '0'));
  return parseActualInvestment(Object.fromEntries(Object.entries(plan).filter(([, amount]) => Number.isSafeInteger(amount))));
}

function quantity(raw, unit) {
  return Math.round(number(raw) * (unit === '元' ? 100 : unit === '小时' ? 60 : 1));
}

function checkActionTotals(section, budget) {
  const totals = { weeklyMinutes: 0, cashCents: 0 };
  for (const clause of section.split(/[。!?;，,、\n]/)) {
    for (const match of clause.matchAll(outlay)) {
      const [, currency, start, end, unit] = match;
      if (!currency && !unit) continue;
      const before = clause.slice(0, match.index);
      if (/(?:不|未|无需|不必|禁止|不得|避免|不用|免)(?:要|会|再|额外|主动|提前|计划|预计|需要|准备){0,2}\s*$/.test(before)) continue;
      if (/(?:客户|对方|潜在买家|试用者|受访者)\s*(?:本人|自己|自行|可|要|需|会|实际|愿意){0,2}\s*$/.test(before)) continue;
      const key = currency || ['元', '块钱'].includes(unit) ? 'cashCents' : 'weeklyMinutes';
      const amount = quantity(end ?? start, key === 'cashCents' ? '元' : unit);
      if (budget[key] === undefined || Number.isNaN(amount)) continue;
      const recurring = recurringDays.exec(before);
      const count = recurring ? number(recurring[1]) : 1;
      totals[key] += amount * (Number.isFinite(count) ? count : 1);
      if (totals[key] > budget[key]) {
        throw new Error('本周动作的累计投入超过已申报的预算：' + display(key, budget[key]) + '。请统一预算和行动。');
      }
    }
  }
}

export function withProposalBudget(content, proposed, limits, itemized = false) {
  const keys = Object.keys(limits);
  const steps = itemized ? plannedSteps(proposed, limits) : undefined;
  const budget = steps
    ? Object.fromEntries(keys.map((key) => [key, steps.reduce((total, step) => total + step.budget[key], 0)]))
    : parseBudget(proposed);
  for (const key of keys) {
    if (budget[key] === undefined) throw new Error('请在 budget 参数中提供' + fields[key].label + '的本周计划值。');
    if (budget[key] > limits[key]) throw new Error('本周计划超过上限：' + display(key, limits[key]) + '。请缩小实验后重新提交。');
  }
  for (const key of Object.keys(budget)) {
    if (!Object.hasOwn(limits, key)) throw new Error('budget 参数只填写已提供上限的字段。');
  }
  const normalized = content.normalize('NFKC').replace(/[*_]/g, '');
  if (itemized && /^[ \t]*(?:[-+]\s*)?(?:#{3,6}\s+)?(?:投入明细|时间与成本)(?:[ \t]*:|[ \t]*$)/m.test(normalized)) {
    throw new Error('请省略正文中的「时间与成本」和「投入明细」，系统会根据 budget.steps 生成。');
  }
  const ownStatements = normalized.split(/[。!?;,\n]/).filter((statement) =>
    !/(?:客户|对方|外部|潜在买家)(?:的|自身|侧)?(?:预算|每周(?:可用)?时间)/.test(statement));
  if (limits.cashCents !== undefined && ownStatements.some((line) => cashUnknown.test(line))) {
    throw new Error('正文称现金预算未知，但本轮已有上限：' + display('cashCents', limits.cashCents) + '。请修订。');
  }
  if (limits.weeklyMinutes !== undefined && ownStatements.some((line) => timeUnknown.test(line))) {
    throw new Error('正文称时间上限未知，但本轮已有上限：' + display('weeklyMinutes', limits.weeklyMinutes) + '。请修订。');
  }
  for (const [, label, limitLabel, modifier, raw, unit] of normalized.matchAll(explicitAmount)) {
    const key = unit === '元' ? 'cashCents' : 'weeklyMinutes';
    if (budget[key] === undefined) continue;
    const amount = quantity(raw, unit);
    const upper = Boolean(limitLabel) || label.endsWith('上限') || ['最多', '不超过', '≤'].includes(modifier);
    const consistent = upper ? amount >= budget[key] && amount <= limits[key] : amount === budget[key];
    if (!consistent) throw new Error('正文的' + label + '与已校验的预算不一致。请统一 budget 参数与正文。');
  }
  const heading = weeklyHeading.exec(content);
  if (!heading) throw new Error('请保留「## 7 天验证」标题，供工作台显示本周投入。');
  const weeklyPlan = content.slice(heading.index + heading[0].length).split(/^##\s+/m, 1)[0];
  checkActionTotals(weeklyPlan.normalize('NFKC').replace(/[*_]/g, ''), budget);
  const week = firstWeek.exec(normalized);
  if (week) checkActionTotals(normalized.slice(week.index + week[0].length).split(nextWeek, 1)[0], budget);
  const summary = keys.map((key) => '计划' + display(key, budget[key]) + '（上限 ' + display(key, limits[key]) + '）').join('、');
  const lines = ['时间与成本：' + summary + '。'];
  if (steps) {
    lines.push('投入明细：', ...steps.map((step) => '- ' + step.action + ' · ' + keys.map((key) => display(key, step.budget[key])).join(' · ')));
  }
  return content.replace(weeklyHeading, (heading) => heading + '\n' + lines.join('\n') + '\n');
}
