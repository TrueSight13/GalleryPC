export function findSurvivingAnchorPath(
  prevOrder: readonly string[],
  anchorIndex: number,
  nextPathSet: ReadonlySet<string>,
): string | null {
  if (prevOrder.length === 0 || nextPathSet.size === 0) {
    return null;
  }
  const start = Math.max(0, Math.min(anchorIndex, prevOrder.length - 1));
  for (let i = start; i < prevOrder.length; i++) {
    const candidate = prevOrder[i];
    if (nextPathSet.has(candidate)) {
      return candidate;
    }
  }
  for (let i = start - 1; i >= 0; i--) {
    const candidate = prevOrder[i];
    if (nextPathSet.has(candidate)) {
      return candidate;
    }
  }
  return null;
}

export function computeRowTopOffset<T>(
  rows: readonly T[],
  targetRowIndex: number,
  getRowHeight: (row: T, idx: number) => number,
): number {
  const limit = Math.max(0, Math.min(targetRowIndex, rows.length));
  let offset = 0;
  for (let i = 0; i < limit; i++) {
    offset += getRowHeight(rows[i], i);
  }
  return offset;
}
