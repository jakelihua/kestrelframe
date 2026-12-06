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
