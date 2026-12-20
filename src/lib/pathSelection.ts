export function getParentDir(rawPath: string): string | null {
  const clean = rawPath.replace(/[\\/]+$/, "");
  const sep = Math.max(clean.lastIndexOf("\\"), clean.lastIndexOf("/"));
  if (sep <= 0) return null;
  const parent = clean.slice(0, sep);
  return /^[a-zA-Z]:$/.test(parent) ? `${parent}\\` : parent;
}

export function isSameDrive(srcPath: string, dstPath: string): boolean {
  const m1 = /^([a-zA-Z]):/.exec(srcPath.trim());
  const m2 = /^([a-zA-Z]):/.exec(dstPath.trim());
  return !!m1 && !!m2 && m1[1].toLowerCase() === m2[1].toLowerCase();
}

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

export interface PathNameEntry {
  path: string;
  name: string;
}

export function orderSelectedEntries(
  selectedPaths: ReadonlySet<string>,
  archives: readonly PathNameEntry[],
  subfolders: readonly PathNameEntry[],
  items: readonly PathNameEntry[],
  includeSubfolders: boolean,
): PathNameEntry[] {
  const out: PathNameEntry[] = [];
  for (const a of archives) {
    if (selectedPaths.has(a.path)) out.push(a);
  }
  if (includeSubfolders) {
    for (const s of subfolders) {
      if (selectedPaths.has(s.path)) out.push(s);
    }
  }
  for (const it of items) {
    if (selectedPaths.has(it.path)) out.push(it);
  }
  return out;
}
