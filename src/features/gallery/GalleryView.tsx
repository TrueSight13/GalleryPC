import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  Check,
  ChevronDown,
  ChevronRight,
  FileArchive,
  Folder,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Minus,
  PlaySquare,
  Plus,
  SearchX,
} from "lucide-react";
import { ThumbImage } from "@/components/ThumbImage";
import { useT } from "@/i18n";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import { startPendingNativeFileDrag } from "@/lib/nativeFileDrag";
import {
  type ArchiveItem,
  type MediaItem,
  type SubfolderNode,
  winOpenDefaultApp,
} from "@/lib/tauri";
import {
  buildTypeAheadCandidates,
  findGridArrowTarget,
  type GridArrowKey,
  resolveTypeAheadStep,
} from "@/lib/typeAhead";
import { computeRowTopOffset, findSurvivingAnchorPath } from "@/lib/viewportAnchor";
import {
  DEFAULT_SECTION_COLLAPSE,
  getViewSortKey,
  isDateSortField,
  navScrollPositions,
  useAppStore,
} from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";
import { buildVirtualRows, type VirtualRow } from "./buildVirtualRows";

function getFirstPathInRow(
  row: VirtualRow | undefined,
  items: readonly MediaItem[],
): string | null {
  if (!row) return null;
  if (row.kind === "mediaRow" || row.kind === "justifiedRow") {
    return row.items[0]?.item.path ?? null;
  }
  if (row.kind === "subfolderRow") {
    return row.folders[0]?.path ?? null;
  }
  if (row.kind === "zipRow") {
    return row.archives[0]?.path ?? null;
  }
  if (row.kind === "groupHeader") {
    return items[row.startIndex]?.path ?? null;
  }
  if (row.kind === "zipHeader" || row.kind === "subfolderHeader") {
    return row.itemPaths[0] ?? null;
  }
  if (row.kind === "contentHeader") {
    return items[0]?.path ?? null;
  }
  return null;
}

function findRowIndexForPath(rows: readonly VirtualRow[], targetPath: string): number {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (r.kind === "mediaRow" || r.kind === "justifiedRow") {
      if (r.items.some((entry) => entry.item.path === targetPath)) return i;
    } else if (r.kind === "subfolderRow") {
      if (r.folders.some((f) => f.path === targetPath)) return i;
    } else if (r.kind === "zipRow") {
      if (r.archives.some((a) => a.path === targetPath)) return i;
    }
  }
  return -1;
}

function areOrdersEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

interface GalleryViewProps {
  onAddFolderClick: () => void;
}

interface MarqueeBox {
  startX: number;
  startY: number;
  curX: number;
  curY: number;
  baseSelection: Set<string> | null;
}

export function GalleryView({ onAddFolderClick }: GalleryViewProps) {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openNewTab = useAppStore((s) => s.openNewTab);
  const columnCount = useAppStore((s) => s.columnCount);
  const setColumnCount = useAppStore((s) => s.setColumnCount);
  const groupByDate = useAppStore((s) => s.groupByDate);
  const sortField = useAppStore((s) => s.sortField);
  const sortDirection = useAppStore((s) => s.sortDirection);
  const recursiveFolderView = useAppStore((s) => s.recursiveFolderView);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const dateAxis = useAppStore((s) => s.dateAxis);
  const groupGranularity = useAppStore((s) => s.groupGranularity);
  const showFilenames = useAppStore((s) => s.showFilenames);
  const navHistory = useAppStore((s) => s.navHistory);
  const navHistoryIndex = useAppStore((s) => s.navHistoryIndex);
  const currentEntryId = navHistory[navHistoryIndex]?.entryId ?? 0;
  const folderCollapsedSections = useAppStore((s) => s.folderCollapsedSections);
  const toggleSection = useAppStore((s) => s.toggleSectionCollapsed);
  const viewKey = getViewSortKey(activeNav, activeFolderPath);
  const collapsedSections =
    folderCollapsedSections[viewKey] ?? DEFAULT_SECTION_COLLAPSE;

  const folders = useGalleryStore((s) => s.folders);
  const tempFolderRoot = useAppStore(
    (s) => s.tabs.find((tab) => tab.id === s.activeTabId)?.tempFolderRoot ?? null,
  );
  const loading = useGalleryStore((s) => s.loading);
  const items = useGalleryStore((s) => s.items);
  const subfolders = useGalleryStore((s) => s.subfolders);
  const archives = useGalleryStore((s) => s.archives);
  const lightboxIndex = useGalleryStore((s) => s.lightboxIndex);
  const quickLookIndex = useGalleryStore((s) => s.quickLookIndex);
  const selectedPaths = useGalleryStore((s) => s.selectedPaths);
  const cutPaths = useGalleryStore((s) => s.cutPaths);
  const selectSingle = useGalleryStore((s) => s.selectSingle);
  const toggleSelect = useGalleryStore((s) => s.toggleSelect);
  const selectRangeToPath = useGalleryStore((s) => s.selectRangeToPath);
  const toggleGroupSelection = useGalleryStore((s) => s.toggleGroupSelection);
  const setSelectionSet = useGalleryStore((s) => s.setSelectionSet);
  const clearSelection = useGalleryStore((s) => s.clearSelection);
  const setLightboxIndex = useGalleryStore((s) => s.setLightboxIndex);
  const setContextMenu = useGalleryStore((s) => s.setContextMenu);
  const setAddFolderModalOpen = useGalleryStore((s) => s.setAddFolderModalOpen);
  const toggleFavoritePaths = useGalleryStore((s) => s.toggleFavoritePaths);
  const nativeDropTargetPath = useGalleryStore((s) => s.nativeDropTargetPath);
  const nativeDropTargetZone = useGalleryStore((s) => s.nativeDropTargetZone);
  const folderDragSource = useGalleryStore(
    (s) => s.folderDrag?.sourcePath ?? null,
  );

  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollRestorePendingForRef = useRef<number | null>(null);
  const viewportAnchorRef = useRef<{
    contextKey: string;
    order: string[];
    anchorIndex: number;
    offsetInRow: number;
    scrollTop: number;
  } | null>(null);
  const prevLayoutMetricsRef = useRef<{
    mediaRowHeight: number;
    subfolderRowHeight: number;
    isJustified: boolean;
    innerWidth: number;
  } | null>(null);
  const marqueeDraggedRef = useRef(false);
  const marqueeRef = useRef<MarqueeBox | null>(null);
  const wheelLastStepRef = useRef(0);
  const wheelDeltaAccRef = useRef(0);
  const pendingScrollRatioRef = useRef<number | null>(null);
  const zoomPillTimerRef = useRef<number | null>(null);
  const [innerContainerWidth, setInnerContainerWidth] = useState(920);
  const [marquee, setMarquee] = useState<MarqueeBox | null>(null);
  const [zoomPill, setZoomPill] = useState<number | null>(null);
  // shortcut: videos in Temporary Folders without DB metadata stay 1:1 in Justified mode until added to This PC (image dimensions hydrate live via ThumbImage)
  const [liveDims, setLiveDims] = useState<Record<string, { w: number; h: number }>>({});
  const pendingDimsRef = useRef<Record<string, { w: number; h: number }>>({});
  const dimsFlushTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (dimsFlushTimerRef.current !== null) {
      window.clearTimeout(dimsFlushTimerRef.current);
      dimsFlushTimerRef.current = null;
    }
    pendingDimsRef.current = {};
    setLiveDims({});
  }, [activeNav, activeFolderPath]);

  useEffect(() => {
    return () => {
      if (dimsFlushTimerRef.current !== null) {
        window.clearTimeout(dimsFlushTimerRef.current);
      }
    };
  }, []);

  const handleImageDimensions = useCallback(
    (path: string, width: number, height: number) => {
      pendingDimsRef.current[path] = { w: width, h: height };
      if (dimsFlushTimerRef.current !== null) return;
      dimsFlushTimerRef.current = window.setTimeout(() => {
        dimsFlushTimerRef.current = null;
        const batch = pendingDimsRef.current;
        pendingDimsRef.current = {};
        const entries = Object.entries(batch);
        if (entries.length === 0) return;
        setLiveDims((prev) => {
          let changed = false;
          let next: Record<string, { w: number; h: number }> | null = null;
          for (const [p, dim] of entries) {
            const cur = prev[p];
            if (!cur || cur.w !== dim.w || cur.h !== dim.h) {
              if (!next) next = { ...prev };
              next[p] = dim;
              changed = true;
            }
          }
          return changed && next ? next : prev;
        });
      }, 60);
    },
    [],
  );

  const horizontalPad = 40; // px-5 * 2
  const hasGridContent =
    (folders.length > 0 || !!tempFolderRoot) &&
    (items.length > 0 || subfolders.length > 0 || archives.length > 0);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const nextW = Math.max(240, Math.floor(entry.contentRect.width));
        setInnerContainerWidth((prev) => (prev === nextW ? prev : nextW));
      }
    });
    ro.observe(el);
    setInnerContainerWidth(
      Math.max(240, Math.floor(el.clientWidth - horizontalPad)),
    );
    return () => ro.disconnect();
  }, [hasGridContent]);

  const effectiveGroupByDate = groupByDate && isDateSortField(sortField);
  const isJustified = columnCount <= 3;
  const gridCols = Math.max(4, columnCount);

  const gapPx = 4;
  const innerWidth = Math.max(240, innerContainerWidth);
  const cellWidth = (innerWidth - gapPx * (gridCols - 1)) / gridCols;
  const captionExtra = showFilenames ? 24 : 0;
  const mediaRowHeight = Math.ceil(cellWidth + captionExtra + gapPx);
  const subfolderRowHeight = Math.ceil(cellWidth + 42 + gapPx);

  const effectiveItems = useMemo(() => {
    if (!isJustified) return items;
    let changed = false;
    const next = items.map((it) => {
      if (it.width && it.height) return it;
      const dim = liveDims[it.path];
      if (!dim) return it;
      changed = true;
      return { ...it, width: dim.w, height: dim.h };
    });
    return changed ? next : items;
  }, [isJustified, items, liveDims]);

  const { rows } = useMemo(
    () =>
      buildVirtualRows({
        items: effectiveItems,
        subfolders,
        archives,
        collapsedSections,
        columnCount: gridCols,
        justified: isJustified,
        containerWidth: innerWidth,
        gapPx,
        captionExtra,
        groupByDate: effectiveGroupByDate,
        dateAxis,
        granularity: groupGranularity,
        lang: language,
      }),
    [
      effectiveItems,
      subfolders,
      archives,
      collapsedSections,
      gridCols,
      isJustified,
      innerWidth,
      captionExtra,
      effectiveGroupByDate,
      dateAxis,
      groupGranularity,
      language,
    ],
  );

  const getRowHeight = useCallback(
    (row: VirtualRow | undefined, idx: number): number => {
      if (!row) return mediaRowHeight;
      if (row.kind === "zipHeader") return 34;
      if (row.kind === "zipRow") return subfolderRowHeight;
      if (row.kind === "subfolderHeader") return archives.length > 0 ? 44 : 34;
      if (row.kind === "subfolderRow") return subfolderRowHeight;
      if (row.kind === "contentHeader")
        return subfolders.length > 0 || archives.length > 0 ? 44 : 34;
      if (row.kind === "groupHeader") return idx === 0 ? 32 : 44;
      if (row.kind === "justifiedRow") return row.rowHeight;
      return mediaRowHeight;
    },
    [mediaRowHeight, subfolderRowHeight, archives.length, subfolders.length],
  );

  const rowVirtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (idx) => getRowHeight(rows[idx], idx),
    overscan: 3,
  });

  // Flatten visible selectable items across open sections (Zips -> Subfolders -> Contents)
  const typeAheadCandidates = useMemo(
    () => buildTypeAheadCandidates(rows),
    [rows],
  );
  const visibleOrder = useMemo(
    () => typeAheadCandidates.map((c) => c.path),
    [typeAheadCandidates],
  );

  const anchorContextKey = `${viewKey}|${sortField}|${sortDirection}|${recursiveFolderView ? 1 : 0}|${searchQuery}|${effectiveGroupByDate ? 1 : 0}|${dateAxis}|${groupGranularity}|${collapsedSections.zips ? 1 : 0}|${collapsedSections.subfolders ? 1 : 0}|${collapsedSections.contents ? 1 : 0}`;

  const captureViewportAnchor = useCallback(() => {
    const el = scrollRef.current;
    if (!el || rows.length === 0 || visibleOrder.length === 0) {
      viewportAnchorRef.current = null;
      return;
    }
    const scrollTop = el.scrollTop;
    let anchorRowIdx = 0;
    let offsetInRow = 0;
    const vItems = rowVirtualizer.getVirtualItems();
    const firstVisible = vItems.find((v) => v.end > scrollTop + 1);
    if (firstVisible) {
      anchorRowIdx = firstVisible.index;
      offsetInRow = Math.max(0, scrollTop - firstVisible.start);
    } else {
      let acc = 0;
      for (let i = 0; i < rows.length; i++) {
        const h = getRowHeight(rows[i], i);
        if (acc + h > scrollTop + 1 || i === rows.length - 1) {
          anchorRowIdx = i;
          offsetInRow = Math.max(0, scrollTop - acc);
          break;
        }
        acc += h;
      }
    }
    const firstPath = getFirstPathInRow(rows[anchorRowIdx], items);
    const anchorIndex = firstPath ? visibleOrder.indexOf(firstPath) : 0;
    viewportAnchorRef.current = {
      contextKey: anchorContextKey,
      order: visibleOrder,
      anchorIndex: anchorIndex >= 0 ? anchorIndex : 0,
      offsetInRow,
      scrollTop,
    };
  }, [rows, visibleOrder, rowVirtualizer, getRowHeight, items, anchorContextKey]);

  // Measure virtual rows synchronously before paint; preserve ratio on zoom and surviving anchor on in-place deletion
  useLayoutEffect(() => {
    rowVirtualizer.measure();
    const el = scrollRef.current;
    const ratio = pendingScrollRatioRef.current;
    const prevMetrics = prevLayoutMetricsRef.current;
    const layoutMetricsUnchanged =
      prevMetrics !== null &&
      prevMetrics.mediaRowHeight === mediaRowHeight &&
      prevMetrics.subfolderRowHeight === subfolderRowHeight &&
      prevMetrics.isJustified === isJustified &&
      prevMetrics.innerWidth === innerWidth;
    prevLayoutMetricsRef.current = {
      mediaRowHeight,
      subfolderRowHeight,
      isJustified,
      innerWidth,
    };

    if (ratio !== null && el) {
      pendingScrollRatioRef.current = null;
      const maxScroll = Math.max(0, rowVirtualizer.getTotalSize() - el.clientHeight);
      el.scrollTop = Math.round(ratio * maxScroll);
      if (currentEntryId > 0) {
        navScrollPositions.set(currentEntryId, el.scrollTop);
      }
      captureViewportAnchor();
      return;
    }

    if (
      layoutMetricsUnchanged &&
      scrollRestorePendingForRef.current === null &&
      el
    ) {
      const prev = viewportAnchorRef.current;
      if (
        prev &&
        prev.contextKey === anchorContextKey &&
        prev.scrollTop > 0 &&
        visibleOrder.length > 0 &&
        !areOrdersEqual(prev.order, visibleOrder)
      ) {
        const nextPathSet = new Set(visibleOrder);
        const surviving = findSurvivingAnchorPath(
          prev.order,
          prev.anchorIndex,
          nextPathSet,
        );
        if (surviving) {
          const targetRowIdx = findRowIndexForPath(rows, surviving);
          if (targetRowIdx >= 0) {
            const rowTop = computeRowTopOffset(rows, targetRowIdx, getRowHeight);
            const totalHeight = computeRowTopOffset(rows, rows.length, getRowHeight);
            const maxScroll = Math.max(0, totalHeight - el.clientHeight);
            const nextTop = Math.max(
              0,
              Math.min(maxScroll, Math.round(rowTop + prev.offsetInRow)),
            );
            el.scrollTop = nextTop;
            if (currentEntryId > 0) {
              navScrollPositions.set(currentEntryId, nextTop);
            }
          }
        }
      }
    }

    captureViewportAnchor();
  }, [
    mediaRowHeight,
    subfolderRowHeight,
    isJustified,
    innerWidth,
    rows,
    visibleOrder,
    anchorContextKey,
    currentEntryId,
    rowVirtualizer,
    getRowHeight,
    captureViewportAnchor,
  ]);
  const typeAheadBufferRef = useRef("");
  const typeAheadCyclingRef = useRef(false);
  const typeAheadTimerRef = useRef<number | null>(null);

  const resetTypeAhead = useCallback(() => {
    typeAheadBufferRef.current = "";
    typeAheadCyclingRef.current = false;
    if (typeAheadTimerRef.current) {
      window.clearTimeout(typeAheadTimerRef.current);
      typeAheadTimerRef.current = null;
    }
  }, []);

  // Track scroll position per NavHistoryEntry (0 re-renders) and restore on Back/Forward/Tab switch
  useEffect(() => {
    scrollRestorePendingForRef.current = currentEntryId;
  }, [currentEntryId]);

  useLayoutEffect(() => {
    if (scrollRestorePendingForRef.current === currentEntryId && !loading) {
      scrollRestorePendingForRef.current = null;
      const savedTop = navScrollPositions.get(currentEntryId) ?? 0;
      if (scrollRef.current) {
        scrollRef.current.scrollTop = savedTop;
      }
      captureViewportAnchor();
    }
  }, [currentEntryId, loading, rows.length, captureViewportAnchor]);

  // Keep grid scrolled in sync when stepping through items inside Quickpeek
  useEffect(() => {
    if (quickLookIndex === null) return;
    const targetItem = items[quickLookIndex];
    if (!targetItem) return;
    const targetLower = targetItem.path.toLowerCase();
    const matchRow = rows.findIndex(
      (r) =>
        (r.kind === "mediaRow" || r.kind === "justifiedRow") &&
        r.items.some((entry) => entry.item.path.toLowerCase() === targetLower),
    );
    if (matchRow < 0) return;
    const el = scrollRef.current;
    const vRow = rowVirtualizer
      .getVirtualItems()
      .find((v) => v.index === matchRow);
    const alreadyVisible =
      el !== null &&
      vRow !== undefined &&
      vRow.start >= el.scrollTop + 16 &&
      vRow.end <= el.scrollTop + el.clientHeight - 16;
    if (!alreadyVisible) {
      rowVirtualizer.scrollToIndex(matchRow, { align: "center" });
    }
  }, [quickLookIndex, items, rows, rowVirtualizer]);

  // Reset Type-Ahead buffer when switching folder / view
  useEffect(() => {
    resetTypeAhead();
  }, [viewKey, resetTypeAhead]);

  // Silent Windows Explorer-style Type-Ahead keyboard search (a, b, c...) & 4-way Arrow navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }

      const g = useGalleryStore.getState();
      if (
        g.lightboxIndex !== null ||
        g.quickLookIndex !== null ||
        g.addFolderModalOpen ||
        g.renameTarget !== null ||
        g.newFolderParent !== null ||
        g.confirmDelete !== null ||
        g.pendingFolderDrop !== null ||
        g.pendingConflict !== null ||
        g.pendingExtractPassword !== null ||
        g.folderPicker !== null ||
        useAppStore.getState().settingsOpen
      ) {
        return;
      }

      const arrowOrigin =
        g.focusPath && g.selectedPaths.has(g.focusPath)
          ? g.focusPath
          : g.anchorPath && g.selectedPaths.has(g.anchorPath)
            ? g.anchorPath
            : g.selectedPaths.size > 0
              ? ([...g.selectedPaths][0] ?? null)
              : null;

      if (
        e.key === "ArrowLeft" ||
        e.key === "ArrowRight" ||
        e.key === "ArrowUp" ||
        e.key === "ArrowDown"
      ) {
        const navTarget = findGridArrowTarget(
          rows,
          arrowOrigin,
          e.key as GridArrowKey,
        );
        if (!navTarget) return;
        e.preventDefault();
        resetTypeAhead();
        if (e.shiftKey) {
          selectRangeToPath(navTarget.path, false, visibleOrder);
        } else {
          selectSingle(navTarget.path, navTarget.itemIndex);
        }

        const el = scrollRef.current;
        const vRow = rowVirtualizer
          .getVirtualItems()
          .find((v) => v.index === navTarget.rowIndex);
        const alreadyVisible =
          el !== null &&
          vRow !== undefined &&
          vRow.start >= el.scrollTop + 16 &&
          vRow.end <= el.scrollTop + el.clientHeight - 16;
        if (!alreadyVisible) {
          rowVirtualizer.scrollToIndex(navTarget.rowIndex, { align: "auto" });
        }
        return;
      }

      if ((e.key === "Home" || e.key === "End") && typeAheadCandidates.length > 0) {
        const jumpTarget =
          e.key === "Home"
            ? typeAheadCandidates[0]
            : typeAheadCandidates[typeAheadCandidates.length - 1];
        e.preventDefault();
        resetTypeAhead();
        if (e.shiftKey) {
          selectRangeToPath(jumpTarget.path, false, visibleOrder);
        } else {
          selectSingle(jumpTarget.path, jumpTarget.itemIndex);
        }
        rowVirtualizer.scrollToIndex(jumpTarget.rowIndex, {
          align: e.key === "Home" ? "start" : "end",
        });
        return;
      }

      // Allow Backspace to trim active type-ahead buffer cleanly (also works with UniKey)
      if (e.key === "Backspace" && typeAheadBufferRef.current.length > 0) {
        e.preventDefault();
        const nextBuf = typeAheadBufferRef.current.slice(0, -1);
        typeAheadBufferRef.current = nextBuf;
        typeAheadCyclingRef.current = false;
        if (typeAheadTimerRef.current) {
          window.clearTimeout(typeAheadTimerRef.current);
          typeAheadTimerRef.current = null;
        }
        if (nextBuf.length > 0) {
          typeAheadTimerRef.current = window.setTimeout(() => {
            typeAheadBufferRef.current = "";
            typeAheadCyclingRef.current = false;
            typeAheadTimerRef.current = null;
          }, 1000);
        }
        return;
      }

      if (e.key.length !== 1) return;

      // Let Space open Quickpeek when not actively typing a multi-word filename
      if (e.key === " " && typeAheadBufferRef.current.length === 0) {
        return;
      }

      if (typeAheadCandidates.length === 0) return;

      const { match, nextBuffer, nextCycling } = resolveTypeAheadStep(
        typeAheadCandidates,
        typeAheadBufferRef.current,
        e.key,
        arrowOrigin,
        e.repeat,
        typeAheadCyclingRef.current,
      );

      e.preventDefault();
      if (e.key === " ") {
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
      typeAheadBufferRef.current = nextBuffer;
      typeAheadCyclingRef.current = nextCycling;

      if (typeAheadTimerRef.current) {
        window.clearTimeout(typeAheadTimerRef.current);
      }
      typeAheadTimerRef.current = window.setTimeout(() => {
        typeAheadBufferRef.current = "";
        typeAheadCyclingRef.current = false;
        typeAheadTimerRef.current = null;
      }, 1000);

      if (match) {
        selectSingle(match.path, match.itemIndex);

        // Smart scroll: stay still if row is already comfortably inside viewport;
        // smooth edge scroll while holding key, center on discrete jump.
        const el = scrollRef.current;
        const vRow = rowVirtualizer
          .getVirtualItems()
          .find((v) => v.index === match.rowIndex);
        const alreadyVisible =
          el !== null &&
          vRow !== undefined &&
          vRow.start >= el.scrollTop + 16 &&
          vRow.end <= el.scrollTop + el.clientHeight - 16;

        if (!alreadyVisible) {
          rowVirtualizer.scrollToIndex(match.rowIndex, {
            align: e.repeat ? "auto" : "center",
          });
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (typeAheadTimerRef.current) {
        window.clearTimeout(typeAheadTimerRef.current);
        typeAheadTimerRef.current = null;
      }
    };
  }, [
    rows,
    typeAheadCandidates,
    visibleOrder,
    selectSingle,
    selectRangeToPath,
    rowVirtualizer,
    resetTypeAhead,
  ]);

  // Ctrl + Wheel instant Explorer-grade column zoom (12..3) coalesced per animation frame
  useEffect(() => {
    let rafId: number | null = null;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey || lightboxIndex !== null) return;
      const el = scrollRef.current;
      if (!el || !el.contains(e.target as Node)) return;
      e.preventDefault();

      const now = performance.now();
      if (
        now - wheelLastStepRef.current > 160 ||
        (wheelDeltaAccRef.current !== 0 &&
          Math.sign(wheelDeltaAccRef.current) !== Math.sign(e.deltaY))
      ) {
        wheelDeltaAccRef.current = 0;
      }
      wheelDeltaAccRef.current += e.deltaY;

      if (
        Math.abs(wheelDeltaAccRef.current) < 28 ||
        now - wheelLastStepRef.current < 25
      ) {
        return;
      }
      if (rafId !== null) return;

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const delta = wheelDeltaAccRef.current;
        wheelDeltaAccRef.current = 0;
        wheelLastStepRef.current = performance.now();

        const cur = useAppStore.getState().columnCount;
        const next = delta < 0 ? Math.min(12, cur + 1) : Math.max(3, cur - 1);
        if (next !== cur) {
          const maxScroll = Math.max(1, el.scrollHeight - el.clientHeight);
          pendingScrollRatioRef.current = el.scrollTop / maxScroll;
          setColumnCount(next);
          setZoomPill(next);
          if (zoomPillTimerRef.current) window.clearTimeout(zoomPillTimerRef.current);
          zoomPillTimerRef.current = window.setTimeout(() => setZoomPill(null), 800);
        }
      });
    };
    window.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      window.removeEventListener("wheel", onWheel);
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      if (zoomPillTimerRef.current) window.clearTimeout(zoomPillTimerRef.current);
    };
  }, [lightboxIndex, setColumnCount]);

  // Marquee drag selection over background; plain click on empty space deselects
  const isMarqueeActive = marquee !== null;
  useEffect(() => {
    if (!isMarqueeActive) return;
    let rafId: number | null = null;
    let latestClientX = 0;
    let latestClientY = 0;

    const onMouseMove = (e: MouseEvent) => {
      const box = marqueeRef.current;
      if (!box) return;
      if (Math.hypot(e.clientX - box.startX, e.clientY - box.startY) < 6) {
        return;
      }
      marqueeDraggedRef.current = true;
      latestClientX = e.clientX;
      latestClientY = e.clientY;
      if (rafId !== null) return;

      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        const activeBox = marqueeRef.current;
        if (!activeBox) return;
        const updated: MarqueeBox = {
          ...activeBox,
          curX: latestClientX,
          curY: latestClientY,
        };
        marqueeRef.current = updated;
        setMarquee(updated);
        const container = scrollRef.current;
        if (!container) return;

        const left = Math.min(updated.startX, updated.curX);
        const right = Math.max(updated.startX, updated.curX);
        const top = Math.min(updated.startY, updated.curY);
        const bottom = Math.max(updated.startY, updated.curY);

        const cards = container.querySelectorAll<HTMLElement>(
          "[data-media-path], [data-archive-path], [data-subfolder-path]",
        );
        const next = updated.baseSelection
          ? new Set<string>(updated.baseSelection)
          : new Set<string>();
        cards.forEach((card) => {
          const r = card.getBoundingClientRect();
          const intersects =
            r.right >= left && r.left <= right && r.bottom >= top && r.top <= bottom;
          const p =
            card.dataset.mediaPath ??
            card.dataset.archivePath ??
            card.dataset.subfolderPath;
          if (intersects && p) {
            next.add(p);
          }
        });
        setSelectionSet(next, updated.baseSelection ? undefined : null);
      });
    };

    const onMouseUp = (e: MouseEvent) => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
      const activeBox = marqueeRef.current;
      if (
        !marqueeDraggedRef.current &&
        !activeBox?.baseSelection &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey
      ) {
        clearSelection();
      }
      marqueeDraggedRef.current = false;
      marqueeRef.current = null;
      setMarquee(null);
    };

    window.addEventListener("mousemove", onMouseMove);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [isMarqueeActive, setSelectionSet, clearSelection]);

  const handleCardClick = (e: React.MouseEvent, item: MediaItem, index: number) => {
    e.stopPropagation();
    resetTypeAhead();
    if (e.shiftKey) {
      selectRangeToPath(item.path, e.ctrlKey || e.metaKey, visibleOrder);
    } else if (e.ctrlKey || e.metaKey) {
      toggleSelect(item.path, index);
    } else {
      selectSingle(item.path, index);
    }
  };

  const handleArchiveClick = (e: React.MouseEvent, arc: ArchiveItem) => {
    e.stopPropagation();
    resetTypeAhead();
    if (e.shiftKey) {
      selectRangeToPath(arc.path, e.ctrlKey || e.metaKey, visibleOrder);
    } else if (e.ctrlKey || e.metaKey) {
      toggleSelect(arc.path, -1);
    } else {
      selectSingle(arc.path, -1);
    }
  };

  const resolveDragPaths = (primaryPath: string, itemIndex = -1): string[] => {
    const curSel = useGalleryStore.getState().selectedPaths;
    if (curSel.has(primaryPath)) {
      return [...curSel];
    }
    selectSingle(primaryPath, itemIndex);
    return [primaryPath];
  };

  // Empty state: no watched folders yet
  if (folders.length === 0 && !tempFolderRoot) {
    return (
      <main className="flex flex-1 items-center justify-center bg-white p-8 dark:bg-[#202020]">
        <div className="max-w-md text-center">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#F3F3F3] text-[#0072DE] dark:bg-[#2D2D2D] dark:text-blue-400">
            <ImageIcon className="h-7 w-7 stroke-[1.6]" />
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            {t.gallery.emptyTitle}
          </h2>
          <p className="mt-2 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {t.gallery.emptySubtitle}
          </p>

          <button
            type="button"
            onClick={onAddFolderClick}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-[#0072DE] px-5 py-2 text-[13px] font-medium text-white shadow-sm transition hover:bg-[#0062BF] active:scale-[0.99]"
          >
            <FolderPlus className="h-4 w-4" />
            <span>{t.gallery.addFirstFolder}</span>
          </button>

          <p className="mt-3 text-xs text-neutral-400 dark:text-neutral-500">
            {t.gallery.emptyDropHint}
          </p>
        </div>
      </main>
    );
  }

  // Empty state: Favorites or filtered empty
  if (items.length === 0 && subfolders.length === 0 && archives.length === 0) {
    const isFav = activeNav === "favorites";
    return (
      <main
        className="flex flex-1 items-center justify-center bg-white p-8 dark:bg-[#202020]"
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, kind: "empty" });
        }}
      >
        <div className="max-w-sm text-center">
          <div
            className={`mx-auto mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl ${
              isFav
                ? "bg-rose-500/10 text-rose-500"
                : "bg-[#F3F3F3] text-neutral-400 dark:bg-[#2D2D2D]"
            }`}
          >
            {isFav ? <Heart className="h-6 w-6" /> : <SearchX className="h-6 w-6" />}
          </div>
          <h2 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            {isFav ? t.gallery.favoritesEmptyTitle : t.gallery.noMatchTitle}
          </h2>
          <p className="mt-1.5 text-[13px] leading-relaxed text-neutral-500 dark:text-neutral-400">
            {isFav ? t.gallery.favoritesEmptySubtitle : t.gallery.noMatchSubtitle}
          </p>
        </div>
      </main>
    );
  }

  const renderMediaCard = (
    item: MediaItem,
    index: number,
    justified?: {
      width: number;
      mediaHeight: number;
    },
  ) => {
    const isSelected = selectedPaths.has(item.path);
    const isCut = cutPaths.has(item.path);
    const tooltip = `${item.name}\n${formatBytes(item.size)} • ${item.ext.toUpperCase()}\n${formatDateTime(item.takenAt ?? item.modifiedAt, language)}`;

    return (
      <div
        key={item.id}
        data-media-path={item.path}
        onPointerDown={(e) =>
          startPendingNativeFileDrag(e, () => resolveDragPaths(item.path, index))
        }
        onClick={(e) => handleCardClick(e, item, index)}
        onDoubleClick={(e) => {
          e.stopPropagation();
          setLightboxIndex(index);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!selectedPaths.has(item.path)) {
            selectSingle(item.path, index);
          }
          setContextMenu({
            x: e.clientX,
            y: e.clientY,
            kind: "media",
            item,
          });
        }}
        title={tooltip}
        style={justified ? { width: justified.width } : undefined}
        className={`group relative cursor-pointer ${
          justified ? "shrink-0" : ""
        } ${isCut ? "opacity-45" : ""}`}
      >
        <div
          style={justified ? { height: justified.mediaHeight } : undefined}
          className={`relative w-full overflow-hidden rounded-[4px] bg-neutral-100 transition dark:bg-[#2B2B2B] ${
            justified ? "" : "aspect-square"
          } ${
            isSelected
              ? "ring-2 ring-[#0072DE] ring-offset-1 ring-offset-white dark:ring-offset-[#202020]"
              : ""
          }`}
        >
          <ThumbImage
            path={item.path}
            mtime={item.modifiedAt}
            size={item.size}
            mediaType={item.mediaType}
            preferFullImage={Boolean(justified && item.mediaType === "image")}
            onDimensions={
              justified && (!item.width || !item.height)
                ? handleImageDimensions
                : undefined
            }
            alt={item.name}
          />

          {/* Top-left selection checkbox (hover or selected) */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleSelect(item.path, index);
            }}
            className={`absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border transition ${
              isSelected
                ? "border-[#0072DE] bg-[#0072DE] text-white opacity-100"
                : "border-white/80 bg-black/35 text-transparent opacity-0 group-hover:opacity-100"
            }`}
          >
            <Check className="h-3 w-3 stroke-[3]" />
          </button>

          {/* Top-right favorite heart */}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFavoritePaths([item.path], !item.isFavorite);
            }}
            className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full transition ${
              item.isFavorite
                ? "bg-black/40 text-rose-500 opacity-100"
                : "bg-black/35 text-white/85 opacity-0 hover:text-rose-400 group-hover:opacity-100"
            }`}
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                item.isFavorite ? "fill-rose-500" : ""
              }`}
            />
          </button>

          {/* Video duration badge — BOTTOM-LEFT */}
          {item.mediaType === "video" && (
            <div className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-[4px] bg-black/60 px-1.5 py-0.5 text-[11px] font-medium leading-none text-white backdrop-blur-[2px]">
              <PlaySquare className="h-3 w-3 stroke-[1.8]" />
              <span>{formatDuration(item.durationMs) || "00:00"}</span>
            </div>
          )}
        </div>

        {showFilenames && (
          <div className="mt-1 truncate px-0.5 text-center text-[11px] text-neutral-600 dark:text-neutral-300">
            {item.name}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="relative flex min-h-0 flex-1 flex-col bg-white dark:bg-[#202020]">
      <div
        ref={scrollRef}
        onScroll={(e) => {
          if (scrollRestorePendingForRef.current === null && currentEntryId > 0) {
            navScrollPositions.set(currentEntryId, e.currentTarget.scrollTop);
          }
          captureViewportAnchor();
        }}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          const el = scrollRef.current;
          if (el) {
            const rect = el.getBoundingClientRect();
            // Ignore clicks/drags on native vertical/horizontal scrollbars so scrolling
            // never starts a marquee or clears the active selection / Shift anchor.
            if (
              e.clientX >= rect.left + el.clientWidth ||
              e.clientY >= rect.top + el.clientHeight
            ) {
              return;
            }
          }
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-media-path]") ||
            target.closest("[data-archive-path]") ||
            target.closest("[data-subfolder-path]") ||
            target.closest("[data-group-checkbox]") ||
            target.closest("button")
          ) {
            return;
          }
          marqueeDraggedRef.current = false;
          resetTypeAhead();
          const preserveExisting = e.ctrlKey || e.metaKey || e.shiftKey;
          const initialBox: MarqueeBox = {
            startX: e.clientX,
            startY: e.clientY,
            curX: e.clientX,
            curY: e.clientY,
            baseSelection: preserveExisting
              ? new Set(useGalleryStore.getState().selectedPaths)
              : null,
          };
          marqueeRef.current = initialBox;
          setMarquee(initialBox);
        }}
        onContextMenu={(e) => {
          const target = e.target as HTMLElement;
          if (
            target.closest("[data-media-path]") ||
            target.closest("[data-archive-path]") ||
            target.closest("[data-subfolder-path]") ||
            target.closest("[data-group-checkbox]")
          ) {
            return;
          }
          e.preventDefault();
          setContextMenu({ x: e.clientX, y: e.clientY, kind: "empty" });
        }}
        className="relative flex-1 select-none overflow-y-scroll px-5 pb-6 pt-1"
      >
        <div
          style={{
            height: `${rowVirtualizer.getTotalSize()}px`,
            width: "100%",
            position: "relative",
          }}
        >
          {rowVirtualizer.getVirtualItems().map((vRow) => {
            const row = rows[vRow.index];
            if (!row) return null;

            return (
              <div
                key={row.key}
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: "100%",
                  height: `${vRow.size}px`,
                  transform: `translateY(${vRow.start}px)`,
                }}
              >
                {row.kind === "zipHeader" && (() => {
                  const selectedInZips = row.itemPaths.reduce(
                    (acc, p) => (selectedPaths.has(p) ? acc + 1 : acc),
                    0,
                  );
                  const allSelected =
                    row.itemPaths.length > 0 &&
                    selectedInZips === row.itemPaths.length;
                  const someSelected =
                    selectedInZips > 0 &&
                    selectedInZips < row.itemPaths.length;

                  return (
                    <div className="flex h-full items-end gap-2 pb-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSection("zips");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-[13px] font-semibold text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                      >
                        {row.collapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
                        )}
                        <span>
                          {t.gallery.zipsHeading} ({row.count})
                        </span>
                      </button>
                      <button
                        type="button"
                        data-group-checkbox="true"
                        title={
                          allSelected
                            ? t.gallery.deselectGroup
                            : t.gallery.selectGroup
                        }
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleGroupSelection(row.itemPaths);
                        }}
                        className={`mb-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border transition ${
                          allSelected || someSelected
                            ? "border-[#0072DE] bg-[#0072DE] text-white"
                            : "border-neutral-300 bg-white text-transparent hover:border-[#0072DE] dark:border-neutral-600 dark:bg-[#2B2B2B]"
                        }`}
                      >
                        {allSelected ? (
                          <Check className="h-3 w-3 stroke-[3]" />
                        ) : someSelected ? (
                          <Minus className="h-3 w-3 stroke-[3]" />
                        ) : null}
                      </button>
                    </div>
                  );
                })()}

                {row.kind === "zipRow" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      gap: `${gapPx}px`,
                    }}
                  >
                    {row.archives.map((arc: ArchiveItem) => {
                      const isSelected = selectedPaths.has(arc.path);
                      const isCut = cutPaths.has(arc.path);
                      return (
                        <div
                          key={arc.path}
                          data-archive-path={arc.path}
                          onPointerDown={(e) =>
                            startPendingNativeFileDrag(e, () =>
                              resolveDragPaths(arc.path, -1),
                            )
                          }
                          onClick={(e) => handleArchiveClick(e, arc)}
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            void winOpenDefaultApp(arc.path);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!selectedPaths.has(arc.path)) {
                              selectSingle(arc.path, -1);
                            }
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              kind: "archive",
                              archive: arc,
                            });
                          }}
                          title={`${arc.name}\n${formatBytes(arc.size)} • ${arc.ext.toUpperCase()}\n${formatDateTime(arc.modifiedAt, language)}`}
                          className={`group relative cursor-pointer ${
                            isCut ? "opacity-45" : ""
                          }`}
                        >
                          <div
                            className={`relative flex aspect-square w-full flex-col items-center justify-center overflow-hidden rounded-[4px] bg-[#F2F2F5] transition group-hover:brightness-95 dark:bg-[#2D2D2D] ${
                              isSelected
                                ? "ring-2 ring-[#0072DE] ring-offset-1 ring-offset-white dark:ring-offset-[#202020]"
                                : ""
                            }`}
                          >
                            <FileArchive className="h-10 w-10 stroke-[1.5] text-amber-500 dark:text-amber-400" />

                            {/* Top-left selection checkbox */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(arc.path, -1);
                              }}
                              className={`absolute left-1.5 top-1.5 flex h-5 w-5 items-center justify-center rounded-full border transition ${
                                isSelected
                                  ? "border-[#0072DE] bg-[#0072DE] text-white opacity-100"
                                  : "border-white/80 bg-black/35 text-transparent opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[3]" />
                            </button>

                            {/* Top-right favorite heart */}
                            <button
                              type="button"
                              title={
                                arc.isFavorite
                                  ? t.actions.unfavorite
                                  : t.actions.favorite
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleFavoritePaths(
                                  [arc.path],
                                  !arc.isFavorite,
                                );
                              }}
                              className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full transition ${
                                arc.isFavorite
                                  ? "bg-black/45 text-rose-500 opacity-100"
                                  : "bg-black/35 text-white/85 opacity-0 hover:text-rose-400 group-hover:opacity-100"
                              }`}
                            >
                              <Heart
                                className={`h-3.5 w-3.5 ${
                                  arc.isFavorite ? "fill-rose-500" : ""
                                }`}
                              />
                            </button>

                            <div className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center rounded-[4px] bg-black/55 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white backdrop-blur-[2px]">
                              .{arc.ext}
                            </div>
                          </div>

                          <div className="mt-1 px-0.5">
                            <div className="truncate text-[12px] font-medium leading-tight text-neutral-900 dark:text-neutral-100">
                              {arc.name}
                            </div>
                            <div className="text-[11px] leading-tight text-neutral-400 dark:text-neutral-500">
                              {formatBytes(arc.size)}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {row.kind === "subfolderHeader" && (() => {
                  const selectedInSubs = row.itemPaths.reduce(
                    (acc, p) => (selectedPaths.has(p) ? acc + 1 : acc),
                    0,
                  );
                  const allSelected =
                    row.itemPaths.length > 0 &&
                    selectedInSubs === row.itemPaths.length;
                  const someSelected =
                    selectedInSubs > 0 &&
                    selectedInSubs < row.itemPaths.length;

                  return (
                    <div className="flex h-full items-end gap-2 pb-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSection("subfolders");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-[13px] font-semibold text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                      >
                        {row.collapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
                        )}
                        <span>
                          {activeNav === "this_pc"
                            ? t.gallery.thisPcHeading
                            : t.gallery.subfoldersHeading}{" "}
                          ({row.count})
                        </span>
                      </button>
                      <button
                        type="button"
                        data-group-checkbox="true"
                        title={
                          allSelected
                            ? t.gallery.deselectGroup
                            : t.gallery.selectGroup
                        }
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleGroupSelection(row.itemPaths);
                        }}
                        className={`mb-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border transition ${
                          allSelected || someSelected
                            ? "border-[#0072DE] bg-[#0072DE] text-white"
                            : "border-neutral-300 bg-white text-transparent hover:border-[#0072DE] dark:border-neutral-600 dark:bg-[#2B2B2B]"
                        }`}
                      >
                        {allSelected ? (
                          <Check className="h-3 w-3 stroke-[3]" />
                        ) : someSelected ? (
                          <Minus className="h-3 w-3 stroke-[3]" />
                        ) : null}
                      </button>
                    </div>
                  );
                })()}

                {row.kind === "subfolderRow" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      gap: `${gapPx}px`,
                    }}
                  >
                    {row.folders.map((sub: SubfolderNode) => {
                      const matchingRoot = folders.find(
                        (f) => f.path.toLowerCase() === sub.path.toLowerCase(),
                      );
                      const isSelected = selectedPaths.has(sub.path);
                      const subLower = sub.path.toLowerCase();
                      const isBeingDragged =
                        activeNav !== "this_pc" &&
                        folderDragSource?.toLowerCase() === subLower;
                      const isDropTarget =
                        nativeDropTargetZone === "grid" &&
                        nativeDropTargetPath?.toLowerCase() === subLower;
                      return (
                        <div
                          key={sub.path}
                          data-subfolder-path={sub.path}
                          data-drop-folder-path={sub.path}
                          onPointerDown={
                            activeNav === "this_pc"
                              ? undefined
                              : (e) =>
                                  startPendingNativeFileDrag(e, () =>
                                    resolveDragPaths(sub.path, -1),
                                  )
                          }
                          onDoubleClick={(e) => {
                            e.stopPropagation();
                            if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                            setActiveView("folder", matchingRoot?.id ?? null, sub.path);
                          }}
                          onMouseDown={(e) => {
                            if (e.button === 1) {
                              e.preventDefault();
                              e.stopPropagation();
                              openNewTab(
                                "folder",
                                matchingRoot?.id ?? null,
                                sub.path,
                              );
                            }
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            resetTypeAhead();
                            if (e.shiftKey) {
                              selectRangeToPath(
                                sub.path,
                                e.ctrlKey || e.metaKey,
                                visibleOrder,
                              );
                            } else if (e.ctrlKey || e.metaKey) {
                              toggleSelect(sub.path, -1);
                            } else {
                              selectSingle(sub.path, -1);
                            }
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!selectedPaths.has(sub.path)) {
                              selectSingle(sub.path, -1);
                            }
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              kind: "subfolder",
                              subfolder: sub,
                            });
                          }}
                          title={`${sub.name}\n${sub.itemCount} ${t.toolbar.itemsUnit}\n${formatBytes(sub.totalSize)}`}
                          className={`group cursor-pointer transition-opacity ${
                            isBeingDragged ? "opacity-45" : ""
                          }`}
                        >
                          <div
                            className={`relative aspect-square w-full overflow-hidden rounded-[4px] bg-[#F2F2F5] transition group-hover:brightness-95 dark:bg-[#2D2D2D] ${
                              isDropTarget || isSelected
                                ? "ring-2 ring-[#0072DE] ring-offset-1 ring-offset-white dark:ring-offset-[#202020]"
                                : ""
                            }`}
                          >
                            {/* Top-left selection checkbox on subfolder card */}
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                toggleSelect(sub.path, -1);
                              }}
                              className={`absolute left-1.5 top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full border transition ${
                                isSelected
                                  ? "border-[#0072DE] bg-[#0072DE] text-white opacity-100"
                                  : "border-white/80 bg-black/35 text-transparent opacity-0 group-hover:opacity-100"
                              }`}
                            >
                              <Check className="h-3 w-3 stroke-[3]" />
                            </button>
                            {sub.coverPath ? (
                              <ThumbImage
                                path={sub.coverPath}
                                mtime={sub.coverModifiedAt}
                                size={sub.coverSize}
                                mediaType="image"
                                alt={sub.name}
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-neutral-400 dark:text-neutral-500">
                                <Folder className="h-9 w-9 stroke-[1.4]" />
                              </div>
                            )}

                            {/* Top-right favorite heart on folder card */}
                            <button
                              type="button"
                              title={
                                sub.isFavorite
                                  ? t.actions.unfavorite
                                  : t.actions.favorite
                              }
                              onClick={(e) => {
                                e.stopPropagation();
                                void toggleFavoritePaths(
                                  [sub.path],
                                  !sub.isFavorite,
                                );
                              }}
                              className={`absolute right-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full transition ${
                                sub.isFavorite
                                  ? "bg-black/45 text-rose-500 opacity-100"
                                  : "bg-black/35 text-white/85 opacity-0 hover:text-rose-400 group-hover:opacity-100"
                              }`}
                            >
                              <Heart
                                className={`h-3.5 w-3.5 ${
                                  sub.isFavorite ? "fill-rose-500" : ""
                                }`}
                              />
                            </button>

                            <div className="pointer-events-none absolute bottom-1.5 left-1.5 inline-flex items-center gap-1 rounded-[4px] bg-black/55 px-1.5 py-0.5 text-[10px] font-medium text-white backdrop-blur-[2px]">
                              <Folder className="h-3 w-3" />
                            </div>
                          </div>

                          <div className="mt-1 px-0.5">
                            <div className="truncate text-[12px] font-medium leading-tight text-neutral-900 dark:text-neutral-100">
                              {sub.name}
                            </div>
                            <div className="text-[11px] leading-tight text-neutral-400 dark:text-neutral-500">
                              {sub.itemCount} {t.toolbar.itemsUnit}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                {row.kind === "contentHeader" && (() => {
                  let allSelected = false;
                  let someSelected = false;
                  const selSize = selectedPaths.size;
                  if (selSize > 0 && items.length > 0) {
                    const canBeAll = selSize >= items.length;
                    let selectedInContent = 0;
                    for (let i = 0; i < items.length; i++) {
                      if (selectedPaths.has(items[i].path)) {
                        selectedInContent++;
                        if (!canBeAll) break;
                      }
                    }
                    allSelected = selectedInContent === items.length;
                    someSelected =
                      selectedInContent > 0 && selectedInContent < items.length;
                  }

                  return (
                    <div className="flex h-full items-end gap-2 pb-1">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSection("contents");
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg px-1 py-0.5 text-[13px] font-semibold text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                      >
                        {row.collapsed ? (
                          <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />
                        ) : (
                          <ChevronDown className="h-3.5 w-3.5 text-neutral-400" />
                        )}
                        <span>
                          {t.gallery.contentHeading} ({row.count})
                        </span>
                      </button>
                      <button
                        type="button"
                        data-group-checkbox="true"
                        title={
                          allSelected
                            ? t.gallery.deselectGroup
                            : t.gallery.selectGroup
                        }
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleGroupSelection(items.map((it) => it.path));
                        }}
                        className={`mb-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border transition ${
                          allSelected || someSelected
                            ? "border-[#0072DE] bg-[#0072DE] text-white"
                            : "border-neutral-300 bg-white text-transparent hover:border-[#0072DE] dark:border-neutral-600 dark:bg-[#2B2B2B]"
                        }`}
                      >
                        {allSelected ? (
                          <Check className="h-3 w-3 stroke-[3]" />
                        ) : someSelected ? (
                          <Minus className="h-3 w-3 stroke-[3]" />
                        ) : null}
                      </button>
                    </div>
                  );
                })()}

                {row.kind === "groupHeader" && (() => {
                  let allSelected = false;
                  let someSelected = false;
                  const selSize = selectedPaths.size;
                  if (selSize > 0 && row.count > 0) {
                    const canBeAll = selSize >= row.count;
                    const end = Math.min(row.startIndex + row.count, items.length);
                    let selectedInGroup = 0;
                    for (let i = row.startIndex; i < end; i++) {
                      if (selectedPaths.has(items[i].path)) {
                        selectedInGroup++;
                        if (!canBeAll) break;
                      }
                    }
                    allSelected = selectedInGroup === row.count;
                    someSelected =
                      selectedInGroup > 0 && selectedInGroup < row.count;
                  }

                  return (
                    <div className="flex h-full items-end gap-2 pb-1.5">
                      <h3 className="text-[13px] font-semibold tracking-tight text-neutral-800 dark:text-neutral-200">
                        {row.title}
                      </h3>
                      <button
                        type="button"
                        data-group-checkbox="true"
                        title={
                          allSelected
                            ? t.gallery.deselectGroup
                            : t.gallery.selectGroup
                        }
                        onMouseDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          const end = Math.min(
                            row.startIndex + row.count,
                            items.length,
                          );
                          const paths: string[] = [];
                          for (let i = row.startIndex; i < end; i++) {
                            paths.push(items[i].path);
                          }
                          toggleGroupSelection(paths);
                        }}
                        className={`mb-0.5 flex h-[17px] w-[17px] shrink-0 items-center justify-center rounded-full border transition ${
                          allSelected || someSelected
                            ? "border-[#0072DE] bg-[#0072DE] text-white"
                            : "border-neutral-300 bg-white text-transparent hover:border-[#0072DE] dark:border-neutral-600 dark:bg-[#2B2B2B]"
                        }`}
                      >
                        {allSelected ? (
                          <Check className="h-3 w-3 stroke-[3]" />
                        ) : someSelected ? (
                          <Minus className="h-3 w-3 stroke-[3]" />
                        ) : null}
                      </button>
                    </div>
                  );
                })()}

                {row.kind === "mediaRow" && (
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`,
                      gap: `${gapPx}px`,
                    }}
                  >
                    {row.items.map(({ item, index }) =>
                      renderMediaCard(item, index),
                    )}
                  </div>
                )}

                {row.kind === "justifiedRow" && (
                  <div className="flex items-start" style={{ gap: `${gapPx}px` }}>
                    {row.items.map(({ item, index, width }) =>
                      renderMediaCard(item, index, {
                        width,
                        mediaHeight: row.mediaHeight,
                      }),
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Subtle Floating (+) Quick-Add Button — 45° aligned to inner bottom-right corner (20px from bottom & 20px from 6px scrollbar) */}
      <div className="absolute bottom-[20px] right-[26px] z-20 opacity-35 transition-opacity duration-200 hover:opacity-100">
        <button
          type="button"
          title={t.gallery.fabTitle}
          onClick={() => setAddFolderModalOpen(true, "fab")}
          className="flex h-11 w-11 items-center justify-center rounded-full bg-[#0072DE] text-white shadow-lg transition hover:bg-[#0062BF] active:scale-95"
        >
          <Plus className="h-5 w-5 stroke-[2.2]" />
        </button>
      </div>

      {/* Transient Ctrl+Wheel Column Indicator Pill */}
      {zoomPill !== null && (
        <div className="pointer-events-none absolute left-1/2 top-3 z-30 -translate-x-1/2 rounded-full bg-black/70 px-3 py-1 text-xs font-semibold tabular-nums text-white shadow-md backdrop-blur">
          {zoomPill <= 3 ? "Justified (4)" : `${zoomPill} ${t.toolbar.columns}`}
        </div>
      )}

      {/* Marquee Selection Overlay */}
      {marquee && (
        <div
          style={{
            left: Math.min(marquee.startX, marquee.curX),
            top: Math.min(marquee.startY, marquee.curY),
            width: Math.abs(marquee.curX - marquee.startX),
            height: Math.abs(marquee.curY - marquee.startY),
          }}
          className="pointer-events-none fixed z-40 rounded border border-[#0072DE] bg-[#0072DE]/15"
        />
      )}
    </div>
  );
}
