import { formatGroupHeading, getDateGroupKey } from "@/lib/format";
import {
  buildJustifiedRows,
  computeJustifiedTargetHeight,
} from "@/lib/justifiedLayout";
import type { ArchiveItem, MediaItem, SubfolderNode } from "@/lib/tauri";
import type { DateAxis, GroupGranularity } from "@/stores/appStore";

export type VirtualRow =
  | {
      kind: "zipHeader";
      key: string;
      count: number;
      itemPaths: string[];
      collapsed: boolean;
    }
  | { kind: "zipRow"; key: string; archives: ArchiveItem[] }
  | {
      kind: "subfolderHeader";
      key: string;
      count: number;
      itemPaths: string[];
      collapsed: boolean;
    }
  | { kind: "subfolderRow"; key: string; folders: SubfolderNode[] }
  | {
      kind: "contentHeader";
      key: string;
      count: number;
      collapsed: boolean;
    }
  | {
      kind: "groupHeader";
      key: string;
      title: string;
      shortLabel: string;
      startIndex: number;
      count: number;
    }
  | {
      kind: "mediaRow";
      key: string;
      items: Array<{ item: MediaItem; index: number }>;
    }
  | {
      kind: "justifiedRow";
      key: string;
      mediaHeight: number;
      rowHeight: number;
      items: Array<{ item: MediaItem; index: number; width: number }>;
    };

export interface ScrubberStop {
  rowIndex: number;
  label: string;
  shortLabel: string;
}

export interface CollapsedSections {
  zips: boolean;
  subfolders: boolean;
  contents: boolean;
}

export interface BuildRowsParams {
  items: MediaItem[];
  subfolders: SubfolderNode[];
  archives: ArchiveItem[];
  collapsedSections: CollapsedSections;
  columnCount: number;
  justified?: boolean;
  containerWidth?: number;
  gapPx?: number;
  captionExtra?: number;
  groupByDate: boolean;
  dateAxis: DateAxis;
  granularity: GroupGranularity;
  lang: "vi" | "en";
}

function itemTimestamp(item: MediaItem, axis: DateAxis): number {
  if (axis === "created") return item.createdAt;
  if (axis === "modified") return item.modifiedAt;
  return item.takenAt ?? item.modifiedAt;
}

export function buildVirtualRows(params: BuildRowsParams): {
  rows: VirtualRow[];
  scrubberStops: ScrubberStop[];
} {
  const {
    items,
    subfolders,
    archives,
    collapsedSections,
    columnCount,
    justified = false,
    containerWidth = 0,
    gapPx = 4,
    captionExtra = 0,
    groupByDate,
    dateAxis,
    granularity,
    lang,
  } = params;

  const rows: VirtualRow[] = [];
  const scrubberStops: ScrubberStop[] = [];
  const cols = Math.max(1, columnCount);

  // 1. Zips (Archives)
  if (archives.length > 0) {
    rows.push({
      kind: "zipHeader",
      key: "zips-hdr",
      count: archives.length,
      itemPaths: archives.map((a) => a.path),
      collapsed: collapsedSections.zips,
    });
    if (!collapsedSections.zips) {
      for (let i = 0; i < archives.length; i += cols) {
        rows.push({
          kind: "zipRow",
          key: `zip-row-${i}`,
          archives: archives.slice(i, i + cols),
        });
      }
    }
  }

  // 2. Subfolders
  if (subfolders.length > 0) {
    rows.push({
      kind: "subfolderHeader",
      key: "subfolders-hdr",
      count: subfolders.length,
      itemPaths: subfolders.map((sf) => sf.path),
      collapsed: collapsedSections.subfolders,
    });
    if (!collapsedSections.subfolders) {
      for (let i = 0; i < subfolders.length; i += cols) {
        rows.push({
          kind: "subfolderRow",
          key: `sub-row-${i}`,
          folders: subfolders.slice(i, i + cols),
        });
      }
    }
  }

  // 3. Contents (Photos & Videos)
  if (items.length > 0) {
    rows.push({
      kind: "contentHeader",
      key: "contents-hdr",
      count: items.length,
      collapsed: collapsedSections.contents,
    });
    if (collapsedSections.contents) {
      return { rows, scrubberStops };
    }
  }

  const useJustified = justified && containerWidth > 0;
  const justifiedTargetHeight = useJustified
    ? computeJustifiedTargetHeight(containerWidth)
    : 0;

  if (!groupByDate) {
    if (useJustified) {
      const entries = items.map((item, index) => ({ item, index }));
      const jRows = buildJustifiedRows(
        entries,
        containerWidth,
        justifiedTargetHeight,
        gapPx,
        captionExtra,
      );
      jRows.forEach((jr, rowIdx) => {
        rows.push({
          kind: "justifiedRow",
          key: `jrow-flat-${rowIdx}`,
          mediaHeight: jr.mediaHeight,
          rowHeight: jr.rowHeight,
          items: jr.items,
        });
      });
      return { rows, scrubberStops };
    }

    for (let i = 0; i < items.length; i += cols) {
      const end = Math.min(i + cols, items.length);
      const slice: Array<{ item: MediaItem; index: number }> = [];
      for (let k = i; k < end; k++) {
        slice.push({ item: items[k], index: k });
      }
      rows.push({
        kind: "mediaRow",
        key: `flat-${i}`,
        items: slice,
      });
    }
    return { rows, scrubberStops };
  }

  // Group items preserving current sort order into contiguous date buckets
  const groups: Array<{
    key: string;
    startIndex: number;
    items: Array<{ item: MediaItem; index: number }>;
  }> = [];

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const gKey = getDateGroupKey(itemTimestamp(item, dateAxis), granularity);
    const last = groups[groups.length - 1];
    if (last && last.key === gKey) {
      last.items.push({ item, index: i });
    } else {
      groups.push({ key: gKey, startIndex: i, items: [{ item, index: i }] });
    }
  }

  const now = new Date();
  const todayKey = getDateGroupKey(Math.floor(now.getTime() / 1000), "day");
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const yestKey = getDateGroupKey(Math.floor(yesterday.getTime() / 1000), "day");
  const refKeys = { todayKey, yestKey };

  groups.forEach((group, groupIdx) => {
    const { title, shortLabel } = formatGroupHeading(
      group.key,
      granularity,
      lang,
      group.items.length,
      refKeys,
    );
    const headerRowIndex = rows.length;
    rows.push({
      kind: "groupHeader",
      key: `grp-${group.key}-${groupIdx}`,
      title,
      shortLabel,
      startIndex: group.startIndex,
      count: group.items.length,
    });
    scrubberStops.push({
      rowIndex: headerRowIndex,
      label: title.split(" • ")[0],
      shortLabel,
    });

    if (useJustified) {
      const jRows = buildJustifiedRows(
        group.items,
        containerWidth,
        justifiedTargetHeight,
        gapPx,
        captionExtra,
      );
      jRows.forEach((jr, rowIdx) => {
        rows.push({
          kind: "justifiedRow",
          key: `jrow-${group.key}-${groupIdx}-${rowIdx}`,
          mediaHeight: jr.mediaHeight,
          rowHeight: jr.rowHeight,
          items: jr.items,
        });
      });
    } else {
      for (let i = 0; i < group.items.length; i += cols) {
        rows.push({
          kind: "mediaRow",
          key: `m-${group.key}-${groupIdx}-${i}`,
          items: group.items.slice(i, i + cols),
        });
      }
    }
  });

  return { rows, scrubberStops };
}
