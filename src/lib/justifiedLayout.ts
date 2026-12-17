export const MIN_JUSTIFIED_AR = 0.45;
export const MAX_JUSTIFIED_AR = 2.8;

export interface JustifiedItem<T> {
  item: T;
  index: number;
  width: number;
}

export interface JustifiedRow<T> {
  mediaHeight: number;
  rowHeight: number;
  items: JustifiedItem<T>[];
}

export function computeJustifiedTargetHeight(containerWidth: number): number {
  return Math.round(Math.min(300, Math.max(210, containerWidth * 0.25)));
}

/**
 * Arranges media entries into Google Photos-style equal-height justified rows,
 * preserving aspect ratios and strict left-to-right item order.
 */
export function buildJustifiedRows<
  T extends { width: number | null; height: number | null },
>(
  entries: ReadonlyArray<{ item: T; index: number }>,
  containerWidth: number,
  targetRowHeight: number,
  gapPx: number,
  captionExtra: number,
): JustifiedRow<T>[] {
  if (entries.length === 0 || containerWidth <= 0) return [];

  const rows: JustifiedRow<T>[] = [];
  let current: Array<{ item: T; index: number; ar: number }> = [];
  let sumAr = 0;

  const flushRow = (isLastRow: boolean) => {
    if (current.length === 0) return;

    const availWidth = Math.max(1, containerWidth - gapPx * (current.length - 1));
    const rawHeight = availWidth / sumAr;
    const maxAllowedHeight = Math.round(targetRowHeight * 1.45);
    const isUnfilledLast = isLastRow && rawHeight > targetRowHeight * 1.15;

    let mediaHeight: number;
    const items: JustifiedItem<T>[] = [];

    if (isUnfilledLast || rawHeight > maxAllowedHeight) {
      mediaHeight = isUnfilledLast
        ? Math.max(120, Math.round(targetRowHeight))
        : maxAllowedHeight;
      let usedWidth = 0;
      for (let i = 0; i < current.length; i++) {
        const entry = current[i];
        let w = Math.max(1, Math.round(mediaHeight * entry.ar));
        if (usedWidth + w > availWidth) {
          w = Math.max(1, availWidth - usedWidth);
        }
        usedWidth += w;
        items.push({ item: entry.item, index: entry.index, width: w });
      }
    } else {
      mediaHeight = Math.max(120, Math.round(rawHeight));
      let usedWidth = 0;
      for (let i = 0; i < current.length; i++) {
        const entry = current[i];
        const w =
          i === current.length - 1
            ? Math.max(1, availWidth - usedWidth)
            : Math.max(1, Math.round((entry.ar / sumAr) * availWidth));
        usedWidth += w;
        items.push({ item: entry.item, index: entry.index, width: w });
      }
    }

    rows.push({
      mediaHeight,
      rowHeight: mediaHeight + captionExtra + gapPx,
      items,
    });
    current = [];
    sumAr = 0;
  };

  for (let i = 0; i < entries.length; i++) {
    const { item, index } = entries[i];
    const rawAr =
      item.width && item.height && item.width > 0 && item.height > 0
        ? item.width / item.height
        : 1;
    const ar = Math.min(MAX_JUSTIFIED_AR, Math.max(MIN_JUSTIFIED_AR, rawAr));

    if (current.length === 0) {
      current.push({ item, index, ar });
      sumAr = ar;
      continue;
    }

    const len = current.length;
    const hWithout = Math.max(1, containerWidth - gapPx * (len - 1)) / sumAr;
    const hWith = Math.max(1, containerWidth - gapPx * len) / (sumAr + ar);

    if (hWith >= targetRowHeight) {
      current.push({ item, index, ar });
      sumAr += ar;
    } else if (
      Math.abs(hWith - targetRowHeight) < Math.abs(hWithout - targetRowHeight) &&
      hWith >= targetRowHeight * 0.65
    ) {
      current.push({ item, index, ar });
      sumAr += ar;
      flushRow(false);
    } else {
      flushRow(false);
      current.push({ item, index, ar });
      sumAr = ar;
    }
  }
  flushRow(true);

  return rows;
}
