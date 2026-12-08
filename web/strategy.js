const sections = [
  { id: 'experiment', label: '本周实验', matches: /7\s*天|本周实验/ },
  { id: 'strengths', label: '优势画像', matches: /优势画像/ },
  { id: 'options', label: '方向排序', matches: /方向排序/ },
  { id: 'roadmap', label: '30 天路线', matches: /30\s*天|月度路线/ },
  { id: 'review', label: '复盘', matches: /下一次复盘|复盘节点/ },
];

export function strategySections(content) {
  const linesBySection = new Map();
  let fenced = false;
  let current;
  for (const line of content.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const heading = fenced ? null : /^##\s+(.+)$/.exec(line);
    if (heading) {
      const match = sections.find(({ matches }) => matches.test(heading[1]));
      current = match?.id;
      if (current && !linesBySection.has(current)) linesBySection.set(current, []);
    } else if (current) {
      linesBySection.get(current).push(line);
    }
  }
  return [
    ...sections.flatMap(({ id, label }) => {
      const text = linesBySection.get(id)?.join('\n').trim();
      return text ? [{ id, label, text }] : [];
    }),
    { id: 'full', label: '完整规划', text: content },
  ];
}

export function experimentSummary(content) {
  const sections = strategySections(content);
  const experiment = sections.find(({ id }) => id === 'experiment');
  if (!experiment) return null;

  const labels = {
    title: /^(?:(?:本周|核心)?实验(?:目标|问题|假设)?|只验一件事|只验证一件事|唯一假设|要验证的假设|证伪的假设|要证伪的核心假设)$/,
    budget: /^(?:时间与成本|时间预算|工时预算|工时|总工时|总时间|(?:最大)?可承受(?:投入|损失)?|预算|上限|时间)(?:\s*[（(][^)）]*[)）])?$/,
    investment: /^投入明细$/,
    action: /^(?:先做什么|下一步|第一步|第一件事|立即触发(?:的动作)?|触发点(?:与动作)?)(?:\s*[（(][^)）]*[)）])?$/,
    actionTitle: /^行动标题$/,
    deliverable: /^(?:动作|交付物|实验单)(?:\s*[（(][^)）]*[)）])?$/,
    signal: /^(?:观察什么|观察信号|行为信号|成功信号|指标|验证指标)(?:\s*[（(][^)）]*[)）])?$/,
    scope: /^判定范围$/,
    channel: /^(?:渠道|验证渠道|触达方式)$/,
    condition: /^(?:继续|进入下一阶段|继续条件)(?:\s*[（(][^)）]*[)）])?$/,
    stop: /^(?:停止|止损|停止或调整|停止\/调整|停止条件)(?:\s*[（(][^)）]*[)）])?$/,
    reason: /^(?:为什么调整|调整依据|本次改动依据|相较上一版|对上一版的说明)$/,
    evidence: /^沿用证据$/,
  };
  const result = { text: experiment.text };
  let field;
  let deliverable;
  const lines = [];
  function finishField() {
    const value = lines.join('\n').trim();
    if (value && field === 'deliverable') deliverable ||= value;
    else if (value && field && !result[field]) result[field] = value;
    lines.length = 0;
  }
  for (const line of proseLines(experiment.text)) {
    const clean = line.trim().replace(/^#{3,6}\s+|^[-*+]\s+|^\d+[.)、]\s*/, '').replace(/\*\*/g, '').trim();
    if (!clean) continue;
    if (field === 'investment' && /^\s*-\s+.+ · /.test(line)) {
      lines.push(clean);
      continue;
    }
    const pair = /^([^：:]{1,31})[：:]\s*(.*)$/.exec(clean);
    const key = Object.keys(labels).find((name) => labels[name].test(pair?.[1].trim() || clean));
    if (key) {
      finishField();
      field = key;
      if (pair?.[2]) lines.push(pair[2]);
      continue;
    }
    const nested = /^\s*(?:[-*+]\s+|\d+[.)、]\s*)/.test(line);
    // An unknown peer field ends the summary, but colons inside instructions or lists are content.
    const labeledBullet = /^\s*[-*+]\s+\*\*(?:[^*]{1,31}[：:]\*\*|[^*]{1,31}\*\*\s*[：:])/.test(line);
    if ((labeledBullet || (!nested && (pair || /^#{3,6}\s/.test(line)))) && lines.length) {
      finishField();
      field = undefined;
      continue;
    }
    if (field && (!lines.length || (nested && field !== 'title' && field !== 'budget'))) {
      lines.push(line.trim().replace(/\*\*/g, ''));
    }
  }
  finishField();
  if (!result.action && deliverable) result.action = deliverable;
  if (!result.reason) {
    const review = sections.find(({ id }) => id === 'review');
    for (const line of proseLines(review?.text || '')) {
      const pair = /^\s*(?:[-*+]\s+)?([^：:]{1,31})[：:]\s*(.+)$/.exec(line.replace(/\*\*/g, ''));
      if (pair && labels.reason.test(pair[1].trim())) {
        result.reason = pair[2];
        break;
      }
    }
  }
  if (Object.hasOwn(result, 'action') && !result.action.includes('\n')) {
    result.action = result.action.replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '');
  }
  return result;
}

export function actionRoute(content) {
  const sections = Object.fromEntries(strategySections(content).map(({ id, text }) => [id, text]));
  const ranked = /^(?:#{3,6}\s+)?(?:[-*+]\s+)?\*{0,2}1[.、)．）]\s*(.+?)\*{0,2}\s*$/m.exec(proseLines(sections.options || '').join('\n'));
  const direction = ranked?.[1].replace(/\*\*/g, '').trim();
  const weeks = [];
  for (const line of proseLines(sections.roadmap || '')) {
    const match = /^(?:[-*+]\s+)?(?:#{3,6}\s+)?第\s*([一二三四1-4])\s*周\s*[：:]\s*(.+)$/.exec(line.trim().replace(/\*\*/g, ''));
    if (!match) continue;
    const week = Number(match[1]) || '一二三四'.indexOf(match[1]) + 1;
    if (!weeks.some((item) => item.week === week)) weeks.push({ week, text: match[2] });
  }
  weeks.sort((a, b) => a.week - b.week);
  return { direction, weeks, sections };
}

function proseLines(text) {
  let fenced = false;
  return text.split('\n').filter((line) => {
    if (/^\s*```/.test(line)) {
      fenced = !fenced;
      return false;
    }
    return !fenced;
  });
}

export function citedRecords(text) {
  return [...new Set(Array.from(proseLines(text).join('\n').matchAll(/(?:^|[^#])#(\d+)/g), (match) => Number(match[1])))];
}

export function experimentWarning(summary) {
  const method = (value = '') => ({
    beforeAfter: /(?:前后.{0,9}各.{0,6}(?:打分|评分|一次)|(?:改前.{0,12}改后|修改前.{0,12}修改后).{0,12}(?:各|一次|打分))/.test(value),
    repeat: /(?:同一版|同版|新版|v\d+|修订后|改后).{0,24}(?:两次|2\s*次)|(?:两次|2\s*次).{0,24}(?:同一版|同版|新版|v\d+)/i.test(value),
  });
  const target = method(summary?.title);
  const signal = method(summary?.signal);
  if ((target.beforeAfter && signal.repeat && !signal.beforeAfter)
    || (signal.beforeAfter && target.repeat && !target.beforeAfter)) {
    return '实验步骤待澄清。请核对目标和观察信号，是比较改前与改后，还是在同一版打两次。';
  }
  return '';
}

export function resultFacts(entry) {
  if (entry.experiment?.action && entry.experiment?.outcome) {
    const { action, outcome, investment } = entry.experiment;
    return { action, outcome, ...(investment && { investment }) };
  }
  const match = /^我实际做了什么：([\s\S]+?)\n对方实际做了什么：([\s\S]+)$/.exec(entry.text);
  return match ? { action: match[1], outcome: match[2] } : null;
}

export function investmentSummary({ actual, planned } = {}) {
  const units = {
    minutes: (value) => value + ' 分钟',
    cashCents: (value) => {
      const cents = value % 100;
      return Math.floor(value / 100) + (cents ? '.' + String(cents).padStart(2, '0').replace(/0$/, '') : '') + ' 元';
    },
  };
  return Object.entries(units).filter(([key]) => actual?.[key] !== undefined).map(([key, format]) =>
    format(actual[key]) + (planned?.[key] === undefined ? '' : '（原计划 ' + format(planned[key]) + '）')).join(' · ');
}
