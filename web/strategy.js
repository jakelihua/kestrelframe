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
  const experiment = strategySections(content).find(({ id }) => id === 'experiment');
  if (!experiment) return null;

  const labels = {
    title: /^(?:(?:本周|核心)?实验(?:目标|问题|假设)?|只验一件事|只验证一件事|唯一假设|要验证的假设|证伪的假设|要证伪的核心假设)$/,
    budget: /^(?:时间与成本|时间预算|工时预算|工时|总工时|总时间|(?:最大)?可承受(?:投入|损失)?|预算|上限|时间)(?:\s*[（(][^)）]*[)）])?$/,
    action: /^(?:先做什么|下一步|第一步|第一件事|立即触发(?:的动作)?|触发点(?:与动作)?|动作|交付物|实验单)(?:\s*[（(][^)）]*[)）])?$/,
    signal: /^(?:观察什么|观察信号|行为信号|成功信号|指标|验证指标)(?:\s*[（(][^)）]*[)）])?$/,
    channel: /^(?:渠道|验证渠道|触达方式)$/,
    condition: /^(?:继续|进入下一阶段|继续条件)$/,
  };
  const result = { text: experiment.text };
  let awaiting;
  let explicitAction = false;
  for (const line of proseLines(experiment.text)) {
    const listItem = /^\s*(?:[-*+]\s+|\d+[.)、]\s*)/.test(line);
    const clean = line.trim().replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '').replace(/\*\*/g, '').trim();
    if (!clean) continue;
    const pair = /^([^：:]{1,31})[：:]\s*(.*)$/.exec(clean);
    if (pair) {
      const key = Object.keys(labels).find((name) => labels[name].test(pair[1].trim()));
      if (key === 'action' && /^(?:第一步|下一步|先做什么)/.test(pair[1]) && pair[2] && !explicitAction) {
        result.action = pair[2];
        explicitAction = true;
      }
      awaiting = key && !result[key] && !pair[2] ? key : undefined;
      if (key && pair[2] && !result[key]) result[key] = pair[2];
      continue;
    }
    if (awaiting && listItem) result[awaiting] = clean;
    awaiting = undefined;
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

export function resultFacts(entry) {
  if (entry.experiment?.action && entry.experiment?.outcome) {
    const { action, outcome } = entry.experiment;
    return { action, outcome };
  }
  const match = /^我实际做了什么：([\s\S]+?)\n对方实际做了什么：([\s\S]+)$/.exec(entry.text);
  return match ? { action: match[1], outcome: match[2] } : null;
}
