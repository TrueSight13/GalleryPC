/**
 * Rewrites `raw` when it equals `oldClean` or is a descendant path of `oldClean`
 * (case-insensitive, Windows/POSIX separator aware) without touching sibling
 * prefixes such as `D:\Photo` vs `D:\Photos\a.jpg`.
 */
export function rewritePathPrefix(
  raw: string,
  oldClean: string,
  oldLower: string,
  newClean: string,
): string {
  const trimmed = raw.replace(/[\\/]+$/, "");
  const lower = trimmed.toLowerCase();
  if (lower === oldLower) return newClean;
  if (lower.startsWith(`${oldLower}\\`) || lower.startsWith(`${oldLower}/`)) {
    return `${newClean}${trimmed.slice(oldClean.length)}`;
  }
  return raw;
}

export interface RangeSelectionResult {
  selectedPaths: Set<string>;
  anchorPath: string;
  focusPath: string;
}

/**
 * Computes Windows Explorer-style Shift-selection range from `anchorPath` to
 * `targetPath` within `ordered`. Keeps `anchorPath` fixed while `focusPath`
 * tracks the moving cursor so reversing direction shrinks selection cleanly.
 */
export function computeRangeSelection(
  ordered: readonly string[],
  anchorPath: string | null,
  targetPath: string,
  existingSelected: ReadonlySet<string>,
  additive = false,
): RangeSelectionResult | null {
  const endIdx = ordered.indexOf(targetPath);
  if (endIdx < 0) return null;
  const startIdx = anchorPath ? ordered.indexOf(anchorPath) : endIdx;
  const resolvedStart = startIdx >= 0 ? startIdx : endIdx;
  const low = Math.min(resolvedStart, endIdx);
  const high = Math.max(resolvedStart, endIdx);
  const next = additive ? new Set<string>(existingSelected) : new Set<string>();
  for (let i = low; i <= high; i++) {
    next.add(ordered[i]);
  }
  return {
    selectedPaths: next,
    anchorPath: ordered[resolvedStart],
    focusPath: targetPath,
  };
}
