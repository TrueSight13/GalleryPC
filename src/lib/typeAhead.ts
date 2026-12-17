import type { VirtualRow } from "@/features/gallery/buildVirtualRows";

export interface TypeAheadCandidate {
  path: string;
  name: string;
  normName: string;
  rowIndex: number;
  itemIndex: number;
}

export interface TypeAheadStepResult {
  match: TypeAheadCandidate | null;
  nextBuffer: string;
  nextCycling: boolean;
}

/**
 * Normalizes a file/folder name or keyboard query for Windows Explorer-style
 * prefix matching: case-insensitive and Vietnamese diacritic-insensitive
 * (e.g. "Ảnh" -> "anh", "Đà Lạt" -> "da lat").
 */
export function normalizeTypeAhead(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[đĐ]/g, "d")
    .toLowerCase();
}

/**
 * Extracts visible selectable items from virtual rows in display order:
 * Zips -> Subfolders -> Contents, automatically skipping collapsed sections.
 */
export function buildTypeAheadCandidates(rows: VirtualRow[]): TypeAheadCandidate[] {
  const out: TypeAheadCandidate[] = [];
  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (row.kind === "zipRow") {
      for (const a of row.archives) {
        out.push({
          path: a.path,
          name: a.name,
          normName: normalizeTypeAhead(a.name),
          rowIndex,
          itemIndex: -1,
        });
      }
    } else if (row.kind === "subfolderRow") {
      for (const sf of row.folders) {
        out.push({
          path: sf.path,
          name: sf.name,
          normName: normalizeTypeAhead(sf.name),
          rowIndex,
          itemIndex: -1,
        });
      }
    } else if (row.kind === "mediaRow" || row.kind === "justifiedRow") {
      for (const entry of row.items) {
        out.push({
          path: entry.item.path,
          name: entry.item.name,
          normName: normalizeTypeAhead(entry.item.name),
          rowIndex,
          itemIndex: entry.index,
        });
      }
    }
  }
  return out;
}

function findPrefixFrom(
  candidates: TypeAheadCandidate[],
  normQuery: string,
  startIdx: number,
): TypeAheadCandidate | null {
  const total = candidates.length;
  if (total === 0 || !normQuery) return null;
  for (let offset = 0; offset < total; offset++) {
    const candidate = candidates[(startIdx + offset) % total];
    if (candidate.normName.startsWith(normQuery)) {
      return candidate;
    }
  }
  return null;
}

export interface GridNavCell {
  path: string;
  rowIndex: number;
  itemIndex: number;
}

export type GridArrowKey = "ArrowLeft" | "ArrowRight" | "ArrowUp" | "ArrowDown";

/**
 * Computes the next item to focus when pressing Left/Right/Up/Down on the
 * virtualized grid (spanning open Zips -> Subfolders -> Contents sections,
 * clamping column index across ragged last rows or section transitions).
 */
export function findGridArrowTarget(
  rows: VirtualRow[],
  currentPath: string | null,
  key: GridArrowKey,
): GridNavCell | null {
  const gridRows: GridNavCell[][] = [];

  for (let rowIndex = 0; rowIndex < rows.length; rowIndex++) {
    const row = rows[rowIndex];
    if (row.kind === "zipRow" && row.archives.length > 0) {
      gridRows.push(
        row.archives.map((a) => ({ path: a.path, rowIndex, itemIndex: -1 })),
      );
    } else if (row.kind === "subfolderRow" && row.folders.length > 0) {
      gridRows.push(
        row.folders.map((sf) => ({ path: sf.path, rowIndex, itemIndex: -1 })),
      );
    } else if (
      (row.kind === "mediaRow" || row.kind === "justifiedRow") &&
      row.items.length > 0
    ) {
      gridRows.push(
        row.items.map((entry) => ({
          path: entry.item.path,
          rowIndex,
          itemIndex: entry.index,
        })),
      );
    }
  }

  if (gridRows.length === 0) return null;

  let curRow = -1;
  let curCol = -1;
  if (currentPath) {
    const targetLower = currentPath.toLowerCase();
    for (let r = 0; r < gridRows.length; r++) {
      const c = gridRows[r].findIndex(
        (cell) => cell.path.toLowerCase() === targetLower,
      );
      if (c >= 0) {
        curRow = r;
        curCol = c;
        break;
      }
    }
  }

  if (curRow < 0) {
    if (key === "ArrowLeft" || key === "ArrowUp") {
      const lastRow = gridRows[gridRows.length - 1];
      return lastRow[lastRow.length - 1];
    }
    return gridRows[0][0];
  }

  if (key === "ArrowRight") {
    if (curCol + 1 < gridRows[curRow].length) {
      return gridRows[curRow][curCol + 1];
    }
    if (curRow + 1 < gridRows.length) {
      return gridRows[curRow + 1][0];
    }
    return null;
  }

  if (key === "ArrowLeft") {
    if (curCol > 0) {
      return gridRows[curRow][curCol - 1];
    }
    if (curRow > 0) {
      const prevRow = gridRows[curRow - 1];
      return prevRow[prevRow.length - 1];
    }
    return null;
  }

  if (key === "ArrowDown") {
    if (curRow + 1 < gridRows.length) {
      const nextRow = gridRows[curRow + 1];
      return nextRow[Math.min(curCol, nextRow.length - 1)];
    }
    return null;
  }

  // ArrowUp
  if (curRow > 0) {
    const prevRow = gridRows[curRow - 1];
    return prevRow[Math.min(curCol, prevRow.length - 1)];
  }
  return null;
}

/**
 * Resolves a single keystroke into the target candidate and updated buffer
 * matching Windows 11 File Explorer behavior:
 *
 * 1. Key hold (`isRepeat === true`):
 *    - Never accumulates "aa"/"aaa"; continuously cycles forward from the
 *      current selection through items starting with that character.
 *
 * 2. Fresh single key (`prevBuffer === ""`):
 *    - If current item already starts with `normChar`, advances to the NEXT
 *      matching item (`curIdx + 1` wrapping) in cycling mode.
 *    - Otherwise jumps deterministically to the first match from index 0
 *      across open sections (Zips -> Subfolders -> Contents).
 *
 * 3. Repeated tap of the same single letter within timeout:
 *    - If already cycling (`prevCycling`) or already on an `"aa..."` item,
 *      keeps stepping forward cleanly (no bounce-back between `aa_01` and `ab_01`).
 *    - Otherwise checks if a literal `"aa..."` prefix exists; if so jumps to it,
 *      else steps forward through all `a*` items.
 *
 * 4. Multi-char typing (`prevBuffer + normChar`):
 *    - Matches the combined prefix (`"img"`, `"da lat"`, etc.) starting at `curIdx`.
 *    - If nothing matches, immediately falls back to searching `normChar` alone.
 */
export function resolveTypeAheadStep(
  candidates: TypeAheadCandidate[],
  prevBuffer: string,
  rawKey: string,
  currentPath: string | null,
  isRepeat = false,
  prevCycling = false,
): TypeAheadStepResult {
  const normChar = normalizeTypeAhead(rawKey);
  if (candidates.length === 0 || !normChar) {
    return { match: null, nextBuffer: prevBuffer, nextCycling: prevCycling };
  }

  const total = candidates.length;
  const curIdx = currentPath
    ? candidates.findIndex(
        (c) => c.path.toLowerCase() === currentPath.toLowerCase(),
      )
    : -1;
  const currentItem = curIdx >= 0 ? candidates[curIdx] : null;
  const forwardStart = curIdx >= 0 ? (curIdx + 1) % total : 0;

  // Case 1: Holding down a key (key repeat) always cycles smoothly forward
  if (isRepeat) {
    const match = findPrefixFrom(candidates, normChar, forwardStart);
    return { match, nextBuffer: normChar, nextCycling: true };
  }

  // Case 2: Fresh single-character search (buffer was empty)
  if (prevBuffer.length === 0) {
    const alreadyMatches = Boolean(
      currentItem && currentItem.normName.startsWith(normChar),
    );
    const match = findPrefixFrom(
      candidates,
      normChar,
      alreadyMatches ? forwardStart : 0,
    );
    return { match, nextBuffer: normChar, nextCycling: alreadyMatches };
  }

  // Case 3: Repeated tap of the same single letter within timeout (e.g. 'a' -> 'a')
  if (prevBuffer.length === 1 && prevBuffer === normChar) {
    const doubleQuery = prevBuffer + normChar;
    const onDoublePrefix = Boolean(
      currentItem && currentItem.normName.startsWith(doubleQuery),
    );
    if (!prevCycling && !onDoublePrefix) {
      const doubleMatch = findPrefixFrom(
        candidates,
        doubleQuery,
        curIdx >= 0 ? curIdx : 0,
      );
      if (doubleMatch) {
        return { match: doubleMatch, nextBuffer: doubleQuery, nextCycling: false };
      }
    }
    const cycleMatch = findPrefixFrom(candidates, normChar, forwardStart);
    return { match: cycleMatch, nextBuffer: normChar, nextCycling: true };
  }

  // Case 4: Multi-char prefix continuation (e.g. 'i' -> 'm' -> 'g', or 'da lat')
  const combined = prevBuffer + normChar;
  const combinedMatch = findPrefixFrom(
    candidates,
    combined,
    curIdx >= 0 ? curIdx : 0,
  );
  if (combinedMatch) {
    return { match: combinedMatch, nextBuffer: combined, nextCycling: false };
  }

  // Instant fallback: treat `normChar` as a fresh single-char jump instead of stalling
  const alreadyMatches = Boolean(
    currentItem && currentItem.normName.startsWith(normChar),
  );
  const fallbackMatch = findPrefixFrom(
    candidates,
    normChar,
    alreadyMatches ? forwardStart : 0,
  );
  return {
    match: fallbackMatch,
    nextBuffer: fallbackMatch ? normChar : "",
    nextCycling: fallbackMatch ? alreadyMatches : false,
  };
}
