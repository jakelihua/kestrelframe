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
    title: /^(?:(?:本周|核心)?实验(?:目标|问题|假设)?|唯一假设|要验证的假设|证伪的假设|要证伪的核心假设)$/,
    budget: /^(?:时间与成本|时间预算|工时预算|工时|总工时|总时间|(?:最大)?可承受(?:投入|损失)?|预算|上限|时间)(?:\s*[（(][^)）]*[)）])?$/,
    action: /^(?:先做什么|下一步|第一步|第一件事|立即触发(?:的动作)?|触发点(?:与动作)?|动作|交付物|实验单)(?:\s*[（(][^)）]*[)）])?$/,
    signal: /^(?:观察什么|观察信号|行为信号|成功信号|指标|验证指标|继续条件)(?:\s*[（(][^)）]*[)）])?$/,
  };
  const result = { text: experiment.text };
  let awaiting;
  for (const line of experiment.text.split('\n')) {
    const listItem = /^\s*(?:[-*+]\s+|\d+[.)、]\s*)/.test(line);
    const clean = line.trim().replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '').replace(/\*\*/g, '').trim();
    if (!clean) continue;
    const pair = /^([^：:]{1,31})[：:]\s*(.*)$/.exec(clean);
    if (pair) {
      const key = Object.keys(labels).find((name) => labels[name].test(pair[1].trim()));
      awaiting = key && !result[key] && !pair[2] ? key : undefined;
      if (key && pair[2] && !result[key]) result[key] = pair[2];
      continue;
    }
    if (awaiting && listItem) result[awaiting] = clean;
    awaiting = undefined;
  }
  return result;
}
