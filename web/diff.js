const MAX_COMPARISONS = 250_000;
const CONTEXT = 3;

function lines(value) {
  return (value ?? '').match(/[^\n]*\n|[^\n]+$/g) || [];
}

export function reviewDiff(before, after) {
  const oldLines = lines(before);
  const newLines = lines(after);
  if (oldLines.length + newLines.length > 3000 || oldLines.length * newLines.length > MAX_COMPARISONS) return null;
  const scores = Array.from({ length: oldLines.length + 1 }, () => new Uint16Array(newLines.length + 1));
  for (let from = oldLines.length - 1; from >= 0; from--) {
    for (let to = newLines.length - 1; to >= 0; to--) {
      scores[from][to] = oldLines[from] === newLines[to]
        ? 1 + scores[from + 1][to + 1]
        : Math.max(scores[from + 1][to], scores[from][to + 1]);
    }
  }

  const rows = [];
  let from = 0;
  let to = 0;
  let added = 0;
  let removed = 0;
  while (from < oldLines.length || to < newLines.length) {
    if (from < oldLines.length && to < newLines.length && oldLines[from] === newLines[to]) {
      rows.push({ type: 'same', text: oldLines[from], before: ++from, after: ++to });
    } else if (from < oldLines.length && (to === newLines.length || scores[from + 1][to] >= scores[from][to + 1])) {
      rows.push({ type: 'remove', text: oldLines[from], before: ++from });
      removed++;
    } else {
      rows.push({ type: 'add', text: newLines[to], after: ++to });
      added++;
    }
  }

  const excerpt = [];
  let cursor = 0;
  while (cursor < rows.length) {
    if (rows[cursor].type !== 'same') {
      excerpt.push(rows[cursor++]);
      continue;
    }
    const start = cursor;
    while (cursor < rows.length && rows[cursor].type === 'same') cursor++;
    const first = start === 0 ? 0 : CONTEXT;
    const last = cursor === rows.length ? 0 : CONTEXT;
    if (cursor - start <= first + last) {
      excerpt.push(...rows.slice(start, cursor));
    } else {
      excerpt.push(...rows.slice(start, start + first));
      excerpt.push({ type: 'skip', count: cursor - start - first - last });
      excerpt.push(...rows.slice(cursor - last, cursor));
    }
  }
  return { rows: excerpt, added, removed };
}
