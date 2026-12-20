import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDownWideNarrow,
  ArrowLeft,
  ArrowRight,
  ArrowUpNarrowWide,
  Calendar,
  Captions,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileType2,
  FolderKanban,
  FolderPlus,
  HardDrive,
  Heart,
  Home,
  Layers,
  MoreVertical,
  RotateCw,
  Scissors,
  Search,
  SlidersHorizontal,
  Trash2,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import {
  type GroupGranularity,
  type SortField,
  isDateSortField,
  useAppStore,
} from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

const DATE_PRESET_KEYS = [
  "today",
  "yesterday",
  "this_week",
  "last_week",
  "this_month",
  "last_month",
  "this_year",
  "last_year",
  "older",
] as const;

const SIZE_BUCKET_KEYS = ["tiny", "small", "medium", "large", "huge"] as const;

const DENSITY_PRESETS = [
  { cols: 12, label: "12" },
  { cols: 8, label: "8" },
  { cols: 4, label: "4" },
  { cols: 3, label: "3" },
] as const;

type OpenPopover = null | "date" | "type" | "size" | "sort" | "more";

const SORT_FIELD_KEYS: readonly SortField[] = [
  "date_modified",
  "date_taken",
  "date_created",
  "name",
  "size",
  "type",
];

function DensityIcon({ cols }: { cols: number }) {
  if (cols === 12) {
    return (
      <svg viewBox="0 0 16 16" className="h-[15px] w-[15px] fill-current">
        {[1, 5, 9, 13].map((y) =>
          [1, 5, 9, 13].map((x) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="2.2" height="2.2" rx="0.4" />
          )),
        )}
      </svg>
    );
  }
  if (cols === 8) {
    return (
      <svg viewBox="0 0 16 16" className="h-[15px] w-[15px] fill-current">
        {[1.5, 6.2, 10.9].map((y) =>
          [1.5, 6.2, 10.9].map((x) => (
            <rect key={`${x}-${y}`} x={x} y={y} width="3.5" height="3.5" rx="0.6" />
          )),
        )}
      </svg>
    );
  }
  if (cols === 4) {
    return (
      <svg viewBox="0 0 16 16" className="h-[15px] w-[15px] fill-none stroke-current stroke-[1.5]">
        <rect x="2" y="2" width="5" height="5" rx="0.8" />
        <rect x="9" y="2" width="5" height="5" rx="0.8" />
        <rect x="2" y="9" width="5" height="5" rx="0.8" />
        <rect x="9" y="9" width="5" height="5" rx="0.8" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="h-[15px] w-[15px] fill-none stroke-current stroke-[1.4]">
      <rect x="1.5" y="2" width="7.2" height="5" rx="0.8" />
      <rect x="10.5" y="2" width="4" height="5" rx="0.8" />
      <rect x="1.5" y="9" width="4.2" height="5" rx="0.8" />
      <rect x="7.5" y="9" width="7" height="5" rx="0.8" />
    </svg>
  );
}

const ScanProgressPill = memo(function ScanProgressPill() {
  const scanProgress = useGalleryStore((s) => s.scanProgress);
  if (!scanProgress?.active || scanProgress.total <= 0) return null;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#0072DE]/10 px-2.5 py-1 text-[11px] font-medium tabular-nums text-[#0072DE] dark:bg-blue-500/15 dark:text-blue-300">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#0072DE]" />
      {scanProgress.processed}/{scanProgress.total}
    </span>
  );
});

export function Toolbar() {
  const t = useT();
  const searchQuery = useAppStore((s) => s.searchQuery);
  const setSearchQuery = useAppStore((s) => s.setSearchQuery);
  const datePresets = useAppStore((s) => s.datePresets);
  const mediaTypes = useAppStore((s) => s.mediaTypes);
  const extensions = useAppStore((s) => s.extensions);
  const sizeBuckets = useAppStore((s) => s.sizeBuckets);
  const favoritesOnly = useAppStore((s) => s.favoritesOnly);
  const toggleFilterValue = useAppStore((s) => s.toggleFilterValue);
  const toggleFavoritesOnly = useAppStore((s) => s.toggleFavoritesOnly);
  const clearFilters = useAppStore((s) => s.clearFilters);
  const filterBarOpen = useAppStore((s) => s.filterBarOpen);
  const toggleFilterBar = useAppStore((s) => s.toggleFilterBar);

  const sortField = useAppStore((s) => s.sortField);
  const setSortField = useAppStore((s) => s.setSortField);
  const sortDirection = useAppStore((s) => s.sortDirection);
  const toggleSortDirection = useAppStore((s) => s.toggleSortDirection);
  const groupByDate = useAppStore((s) => s.groupByDate);
  const toggleGroupByDate = useAppStore((s) => s.toggleGroupByDate);
  const groupGranularity = useAppStore((s) => s.groupGranularity);
  const setGroupGranularity = useAppStore((s) => s.setGroupGranularity);
  const showFilenames = useAppStore((s) => s.showFilenames);
  const toggleShowFilenames = useAppStore((s) => s.toggleShowFilenames);
  const recursiveFolderView = useAppStore((s) => s.recursiveFolderView);
  const toggleRecursiveFolderView = useAppStore(
    (s) => s.toggleRecursiveFolderView,
  );
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const navHistory = useAppStore((s) => s.navHistory);
  const navHistoryIndex = useAppStore((s) => s.navHistoryIndex);
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const columnCount = useAppStore((s) => s.columnCount);
  const setColumnCount = useAppStore((s) => s.setColumnCount);

  const folders = useGalleryStore((s) => s.folders);
  const tempFolderRoot = useAppStore(
    (s) => s.tabs.find((tab) => tab.id === s.activeTabId)?.tempFolderRoot ?? null,
  );
  const addFolders = useGalleryStore((s) => s.addFolders);
  const clearTempFolder = useGalleryStore((s) => s.clearTempFolder);
  const availableExtensions = useGalleryStore((s) => s.availableExtensions);
  const scanning = useGalleryStore((s) => s.scanning);
  const rescanAll = useGalleryStore((s) => s.rescanAll);
  const selectedPaths = useGalleryStore((s) => s.selectedPaths);
  const items = useGalleryStore((s) => s.items);
  const archives = useGalleryStore((s) => s.archives);
  const subfolders = useGalleryStore((s) => s.subfolders);
  const clearSelection = useGalleryStore((s) => s.clearSelection);
  const copyPaths = useGalleryStore((s) => s.copyPaths);
  const cutSelectedPaths = useGalleryStore((s) => s.cutSelectedPaths);
  const toggleFavoritePaths = useGalleryStore((s) => s.toggleFavoritePaths);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const setContextMenu = useGalleryStore((s) => s.setContextMenu);
  const setNewFolderParent = useGalleryStore((s) => s.setNewFolderParent);
  const showToast = useGalleryStore((s) => s.showToast);

  const [openPopover, setOpenPopover] = useState<OpenPopover>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpenPopover(null);
      }
    };
    document.addEventListener("mousedown", onDocClick);
    return () => document.removeEventListener("mousedown", onDocClick);
  }, []);

  const { breadcrumbs, isTempFolder } = useMemo(() => {
    type Crumb =
      | { kind: "this_pc"; key: string; name: string }
      | { kind: "folder"; key: string; name: string; path: string; rootId: string | null };

    if (activeNav === "this_pc") {
      return {
        breadcrumbs: [
          { kind: "this_pc" as const, key: "this_pc", name: t.sidebar.thisPc },
        ],
        isTempFolder: false,
      };
    }
    if (activeNav !== "folder" || !activeFolderPath) {
      return { breadcrumbs: [] as Crumb[], isTempFolder: false };
    }

    const root = folders.find((f) => {
      const rp = f.path.toLowerCase();
      const ap = activeFolderPath.toLowerCase();
      return ap === rp || ap.startsWith(rp.endsWith("\\") ? rp : `${rp}\\`);
    });

    if (root) {
      const crumbs: Crumb[] = [
        { kind: "this_pc", key: "this_pc", name: t.sidebar.thisPc },
        {
          kind: "folder",
          key: root.path,
          name: root.name,
          path: root.path,
          rootId: root.id,
        },
      ];
      const rel = activeFolderPath.slice(root.path.length).replace(/^\\+/, "");
      if (rel) {
        let acc = root.path;
        for (const seg of rel.split("\\").filter(Boolean)) {
          acc = acc.endsWith("\\") ? `${acc}${seg}` : `${acc}\\${seg}`;
          crumbs.push({
            kind: "folder",
            key: acc,
            name: seg,
            path: acc,
            rootId: root.id,
          });
        }
      }
      return { breadcrumbs: crumbs, isTempFolder: false };
    }

    if (tempFolderRoot) {
      const tp = tempFolderRoot.replace(/[\\/]+$/, "").toLowerCase();
      const ap = activeFolderPath.replace(/[\\/]+$/, "").toLowerCase();
      if (ap === tp || ap.startsWith(`${tp}\\`)) {
        const tempName =
          tempFolderRoot.split("\\").filter(Boolean).pop() || tempFolderRoot;
        const crumbs: Crumb[] = [
          {
            kind: "folder",
            key: tempFolderRoot,
            name: tempName,
            path: tempFolderRoot,
            rootId: null,
          },
        ];
        const rel = activeFolderPath
          .slice(tempFolderRoot.replace(/[\\/]+$/, "").length)
          .replace(/^\\+/, "");
        if (rel) {
          let acc = tempFolderRoot.replace(/[\\/]+$/, "");
          for (const seg of rel.split("\\").filter(Boolean)) {
            acc = acc.endsWith("\\") ? `${acc}${seg}` : `${acc}\\${seg}`;
            crumbs.push({
              kind: "folder",
              key: acc,
              name: seg,
              path: acc,
              rootId: null,
            });
          }
        }
        return { breadcrumbs: crumbs, isTempFolder: true };
      }
    }

    return {
      breadcrumbs: [
        { kind: "this_pc" as const, key: "this_pc", name: t.sidebar.thisPc },
        {
          kind: "folder" as const,
          key: activeFolderPath,
          name: activeFolderPath,
          path: activeFolderPath,
          rootId: null,
        },
      ],
      isTempFolder: false,
    };
  }, [activeNav, activeFolderPath, folders, tempFolderRoot, t.sidebar.thisPc]);

  const activeFilterCount =
    datePresets.length +
    mediaTypes.length +
    extensions.length +
    sizeBuckets.length +
    (favoritesOnly ? 1 : 0);

  const selectedArray = useMemo(
    () => (selectedPaths.size > 0 ? Array.from(selectedPaths) : []),
    [selectedPaths],
  );
  const anyUnfavorited = useMemo(() => {
    if (selectedPaths.size === 0) return false;
    for (let i = 0; i < items.length; i++) {
      if (selectedPaths.has(items[i].path) && !items[i].isFavorite) return true;
    }
    for (let i = 0; i < archives.length; i++) {
      if (selectedPaths.has(archives[i].path) && !archives[i].isFavorite) return true;
    }
    for (let i = 0; i < subfolders.length; i++) {
      if (selectedPaths.has(subfolders[i].path) && !subfolders[i].isFavorite) return true;
    }
    return false;
  }, [selectedPaths, items, archives, subfolders]);

  const canGoBack = navHistoryIndex > 0;
  const canGoForward =
    navHistoryIndex >= 0 && navHistoryIndex < navHistory.length - 1;

  // Closest active density icon highlight
  const activePresetCols =
    columnCount >= 10 ? 12 : columnCount >= 6 ? 8 : columnCount >= 4 ? 4 : 3;

  return (
    <header
      ref={rootRef}
      className="relative z-30 bg-white dark:bg-[#202020]"
    >
      {/* Row 1: Top Navigation Bar (Back/Forward + Breadcrumbs on left; Refresh + Search Pill + Filter + More on right) */}
      <div className="flex h-14 items-center justify-between gap-3 px-5">
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto text-[14px]">
          <div className="mr-1.5 flex shrink-0 items-center gap-1">
            <button
              type="button"
              disabled={!canGoBack}
              onClick={goBack}
              title={t.toolbar.navBack}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-700 transition hover:bg-black/[0.06] disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <ArrowLeft className="h-[18px] w-[18px] stroke-[1.9]" />
            </button>
            <button
              type="button"
              disabled={!canGoForward}
              onClick={goForward}
              title={t.toolbar.navForward}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-700 transition hover:bg-black/[0.06] disabled:pointer-events-none disabled:opacity-30 dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <ArrowRight className="h-[18px] w-[18px] stroke-[1.9]" />
            </button>
            <button
              type="button"
              onClick={() => void rescanAll()}
              title={scanning ? t.toolbar.scanning : t.toolbar.refresh}
              className="flex h-8 w-8 items-center justify-center rounded-lg text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <RotateCw
                className={`h-[17px] w-[17px] stroke-[1.9] ${scanning ? "animate-spin text-[#0072DE]" : ""}`}
              />
            </button>
            <button
              type="button"
              onClick={() => setActiveView("this_pc")}
              title={t.sidebar.thisPc}
              className={`flex h-8 w-8 items-center justify-center rounded-lg transition ${
                activeNav === "this_pc"
                  ? "text-[#0072DE] dark:text-blue-400"
                  : "text-neutral-700 hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
              }`}
            >
              <Home className="h-[17px] w-[17px] stroke-[1.9]" />
            </button>
          </div>

          {breadcrumbs.map((crumb, idx) => (
            <div key={crumb.key} className="flex shrink-0 items-center gap-1">
              {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-neutral-400" />}
              <button
                type="button"
                onClick={() => {
                  if (crumb.kind === "this_pc") {
                    setActiveView("this_pc");
                  } else {
                    setActiveView("folder", crumb.rootId, crumb.path);
                  }
                }}
                onContextMenu={(e) => {
                  if (crumb.kind !== "folder") return;
                  e.preventDefault();
                  e.stopPropagation();
                  setContextMenu({
                    x: e.clientX,
                    y: e.clientY,
                    kind: "sidebar-folder",
                    sidebarFolder: {
                      path: crumb.path,
                      name: crumb.name,
                    },
                  });
                }}
                className={`rounded-lg px-1.5 py-0.5 transition ${
                  idx === breadcrumbs.length - 1
                    ? "font-semibold text-neutral-900 dark:text-neutral-100"
                    : "text-neutral-500 hover:bg-black/[0.04] hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-white"
                }`}
              >
                {crumb.name}
              </button>
            </div>
          ))}

          {isTempFolder && tempFolderRoot && (
            <div className="ml-1 flex shrink-0 items-center gap-1.5">
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                {t.toolbar.tempBadge}
              </span>
              <button
                type="button"
                onClick={() => {
                  void addFolders([tempFolderRoot]).then(() => {
                    clearTempFolder();
                    showToast(t.toasts.folderAdded);
                  });
                }}
                className="rounded-full border border-[#0072DE]/30 bg-[#0072DE]/10 px-2 py-0.5 text-[11px] font-medium text-[#0072DE] transition hover:bg-[#0072DE]/20 dark:text-blue-400"
              >
                {t.toolbar.addTempToLibrary}
              </button>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <ScanProgressPill />

          {/* Pill Search Bar */}
          <div className="relative">
            <input
              id="gallery-search-input"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  if (searchQuery) setSearchQuery("");
                  e.currentTarget.blur();
                }
              }}
              placeholder={t.toolbar.searchPlaceholder}
              className="h-9 w-32 rounded-full bg-[#EFEFEF] pl-3.5 pr-8 text-[14px] text-neutral-900 transition-all duration-150 placeholder:text-neutral-500 focus:w-44 focus:outline-none focus:ring-2 focus:ring-[#0072DE]/40 dark:bg-[#2D2D2D] dark:text-neutral-100 dark:placeholder:text-neutral-400"
            />
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
              >
                <X className="h-4 w-4" />
              </button>
            ) : (
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500 dark:text-neutral-400" />
            )}
          </div>

          {/* Filter Toggle Button (reveals Explorer Filter & Sort strip) */}
          <button
            type="button"
            onClick={toggleFilterBar}
            title={t.toolbar.filterToggle}
            className={`relative inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition ${
              filterBarOpen || activeFilterCount > 0
                ? "bg-[#0072DE]/12 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                : "text-neutral-600 hover:bg-black/[0.05] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
            }`}
          >
            <SlidersHorizontal className="h-4 w-4" />
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-[#0072DE] px-1.5 text-[10px] text-white">
                {activeFilterCount}
              </span>
            )}
          </button>

          {/* More Menu (⋮) */}
          <div className="relative">
            <button
              type="button"
              onClick={() =>
                setOpenPopover((p) => (p === "more" ? null : "more"))
              }
              title={t.toolbar.moreOptions}
              className="flex h-8 w-8 items-center justify-center rounded-full text-neutral-600 transition hover:bg-black/[0.05] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
            >
              <MoreVertical className="h-4 w-4" />
            </button>
            {openPopover === "more" && (
              <div className="absolute right-0 top-10 z-50 w-56 rounded-2xl border border-neutral-200/80 bg-white p-1.5 text-xs shadow-xl dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
                <button
                  type="button"
                  onClick={() => {
                    toggleShowFilenames();
                    setOpenPopover(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    <Captions className="h-3.5 w-3.5" />
                    {t.toolbar.showFilenames}
                  </span>
                  {showFilenames && <span className="h-2 w-2 rounded-full bg-[#0072DE]" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleGroupByDate();
                    setOpenPopover(null);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2">
                    <Layers className="h-3.5 w-3.5" />
                    {t.toolbar.groupByDate}
                  </span>
                  {groupByDate && <span className="h-2 w-2 rounded-full bg-[#0072DE]" />}
                </button>

                {activeNav === "folder" && activeFolderPath && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        toggleRecursiveFolderView();
                        setOpenPopover(null);
                      }}
                      className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                    >
                      <span className="flex items-center gap-2">
                        <FolderKanban className="h-3.5 w-3.5" />
                        {t.toolbar.recursiveView}
                      </span>
                      {recursiveFolderView && (
                        <span className="h-2 w-2 rounded-full bg-[#0072DE]" />
                      )}
                    </button>

                    <div className="my-1 border-t border-neutral-200 dark:border-[#3D3D3D]" />

                    <button
                      type="button"
                      onClick={() => {
                        setNewFolderParent(activeFolderPath);
                        setOpenPopover(null);
                      }}
                      className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                    >
                      <FolderPlus className="h-3.5 w-3.5 text-amber-500" />
                      <span>{t.toolbar.newFolder}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Collapsible Explorer Filter & Sort Strip */}
      {filterBarOpen && (
        <div className="mx-5 mb-2 flex flex-nowrap items-center justify-between gap-2 rounded-xl bg-[#F5F5F7] px-3 py-1.5 dark:bg-[#272727]">
          <div className="flex min-w-0 flex-nowrap items-center gap-1.5">
            {/* Date Filter */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === "date" ? null : "date"))
                }
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition ${
                  datePresets.length > 0 || openPopover === "date"
                    ? "bg-[#0072DE]/15 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                    : "bg-white text-neutral-700 hover:bg-neutral-200/60 dark:bg-[#262628] dark:text-neutral-300 dark:hover:bg-[#323236]"
                }`}
              >
                <Calendar className="h-3.5 w-3.5" />
                <span>{t.toolbar.filterDate}</span>
                {datePresets.length > 0 && (
                  <span className="rounded-full bg-[#0072DE] px-1.5 text-[10px] text-white">
                    {datePresets.length}
                  </span>
                )}
              </button>
              {openPopover === "date" && (
                <div className="absolute left-0 top-9 z-50 w-52 rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
                  {DATE_PRESET_KEYS.map((key) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <input
                        type="checkbox"
                        checked={datePresets.includes(key)}
                        onChange={() => toggleFilterValue("datePresets", key)}
                        className="accent-[#0072DE]"
                      />
                      <span>{t.toolbar.datePresets[key]}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Type & Extension Filter */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === "type" ? null : "type"))
                }
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition ${
                  mediaTypes.length + extensions.length > 0 ||
                  openPopover === "type"
                    ? "bg-[#0072DE]/15 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                    : "bg-white text-neutral-700 hover:bg-neutral-200/60 dark:bg-[#262628] dark:text-neutral-300 dark:hover:bg-[#323236]"
                }`}
              >
                <FileType2 className="h-3.5 w-3.5" />
                <span>{t.toolbar.filterType}</span>
                {mediaTypes.length + extensions.length > 0 && (
                  <span className="rounded-full bg-[#0072DE] px-1.5 text-[10px] text-white">
                    {mediaTypes.length + extensions.length}
                  </span>
                )}
              </button>
              {openPopover === "type" && (
                <div className="absolute left-0 top-9 z-50 w-56 rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
                  {(["image", "video"] as const).map((mt) => (
                    <label
                      key={mt}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-xs font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <input
                        type="checkbox"
                        checked={mediaTypes.includes(mt)}
                        onChange={() => toggleFilterValue("mediaTypes", mt)}
                        className="accent-[#0072DE]"
                      />
                      <span>{t.toolbar.mediaTypes[mt]}</span>
                    </label>
                  ))}

                  {availableExtensions.length > 0 && (
                    <>
                      <div className="my-1.5 border-t border-neutral-200 dark:border-[#3D3D3D]" />
                      <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-neutral-400">
                        {t.toolbar.extensionsHeading}
                      </div>
                      <div className="max-h-48 overflow-y-auto">
                        {availableExtensions.map((ext) => (
                          <label
                            key={ext}
                            className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-300 dark:hover:bg-neutral-800"
                          >
                            <input
                              type="checkbox"
                              checked={extensions.includes(ext)}
                              onChange={() => toggleFilterValue("extensions", ext)}
                              className="accent-[#0072DE]"
                            />
                            <span className="font-mono uppercase">.{ext}</span>
                          </label>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              )}
            </div>

            {/* Size Filter */}
            <div className="relative">
              <button
                type="button"
                onClick={() =>
                  setOpenPopover((p) => (p === "size" ? null : "size"))
                }
                className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition ${
                  sizeBuckets.length > 0 || openPopover === "size"
                    ? "bg-[#0072DE]/15 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                    : "bg-white text-neutral-700 hover:bg-neutral-200/60 dark:bg-[#262628] dark:text-neutral-300 dark:hover:bg-[#323236]"
                }`}
              >
                <HardDrive className="h-3.5 w-3.5" />
                <span>{t.toolbar.filterSize}</span>
                {sizeBuckets.length > 0 && (
                  <span className="rounded-full bg-[#0072DE] px-1.5 text-[10px] text-white">
                    {sizeBuckets.length}
                  </span>
                )}
              </button>
              {openPopover === "size" && (
                <div className="absolute left-0 top-9 z-50 w-56 rounded-2xl border border-neutral-200 bg-white p-2 shadow-xl dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
                  {SIZE_BUCKET_KEYS.map((key) => (
                    <label
                      key={key}
                      className="flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-xs text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                    >
                      <input
                        type="checkbox"
                        checked={sizeBuckets.includes(key)}
                        onChange={() => toggleFilterValue("sizeBuckets", key)}
                        className="accent-[#0072DE]"
                      />
                      <span>{t.toolbar.sizeBuckets[key]}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Favorite Filter Toggle Chip */}
            <button
              type="button"
              onClick={toggleFavoritesOnly}
              className={`inline-flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-[13px] font-medium transition ${
                favoritesOnly
                  ? "bg-rose-500/15 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400"
                  : "bg-white text-neutral-700 hover:bg-neutral-200/60 dark:bg-[#262628] dark:text-neutral-300 dark:hover:bg-[#323236]"
              }`}
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  favoritesOnly ? "fill-rose-500 text-rose-500" : ""
                }`}
              />
              <span>{t.toolbar.filterFavorite}</span>
            </button>

            {(activeFilterCount > 0 || searchQuery.trim()) && (
              <button
                type="button"
                onClick={clearFilters}
                className="inline-flex h-7 items-center gap-1 rounded-lg bg-rose-500/10 px-2 text-xs font-medium text-rose-500 hover:bg-rose-500/20"
              >
                <X className="h-3 w-3" />
                <span>{t.toolbar.clearFilters}</span>
              </button>
            )}
          </div>

          <div className="flex shrink-0 flex-nowrap items-center gap-1.5">
            {/* Day / Month / Year Granularity */}
            {groupByDate && isDateSortField(sortField) && (
              <div className="inline-flex h-8 shrink-0 items-center rounded-lg bg-white p-0.5 dark:bg-[#262628]">
                {(["day", "month", "year"] as GroupGranularity[]).map((g) => (
                  <button
                    key={g}
                    type="button"
                    onClick={() => setGroupGranularity(g)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium transition ${
                      groupGranularity === g
                        ? "bg-[#0072DE] text-white"
                        : "text-neutral-500 hover:text-neutral-900 dark:text-neutral-400 dark:hover:text-white"
                    }`}
                  >
                    {t.toolbar.granularity[g]}
                  </button>
                ))}
              </div>
            )}

            {/* Custom Centered Sort Dropdown + Direction */}
            <div className="inline-flex h-8 shrink-0 items-center rounded-lg bg-white dark:bg-[#262628]">
              <div className="relative h-full">
                <button
                  type="button"
                  aria-label={t.toolbar.sortBy}
                  onClick={() =>
                    setOpenPopover((p) => (p === "sort" ? null : "sort"))
                  }
                  className={`inline-flex h-full items-center gap-1.5 rounded-l-lg px-2.5 text-[13px] font-medium transition ${
                    openPopover === "sort"
                      ? "bg-[#0072DE]/15 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                      : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#323236]"
                  }`}
                >
                  <span className="whitespace-nowrap">
                    {t.toolbar.sortFields[sortField]}
                  </span>
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                </button>

                {openPopover === "sort" && (
                  <div className="absolute left-1/2 top-10 z-50 w-44 -translate-x-1/2 rounded-2xl border border-neutral-200 bg-white p-1.5 shadow-xl dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
                    {(activeNav === "this_pc"
                      ? ([...SORT_FIELD_KEYS, "freeform"] as readonly SortField[])
                      : SORT_FIELD_KEYS
                    ).map((field) => {
                      const active = sortField === field;
                      return (
                        <button
                          key={field}
                          type="button"
                          onClick={() => {
                            setSortField(field);
                            setOpenPopover(null);
                          }}
                          className={`flex w-full items-center justify-between rounded-xl px-2.5 py-1.5 text-left text-[13px] transition ${
                            active
                              ? "bg-[#0072DE]/12 font-semibold text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                              : "text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
                          }`}
                        >
                          <span>{t.toolbar.sortFields[field]}</span>
                          {active && <Check className="h-3.5 w-3.5" />}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={sortField === "freeform"}
                onClick={toggleSortDirection}
                title={
                  sortDirection === "desc"
                    ? t.toolbar.sortDirDesc
                    : t.toolbar.sortDirAsc
                }
                className="flex h-full items-center rounded-r-lg border-l border-neutral-200 px-2 text-neutral-600 hover:bg-neutral-100 disabled:pointer-events-none disabled:opacity-35 dark:border-neutral-700 dark:text-neutral-300 dark:hover:bg-neutral-700"
              >
                {sortDirection === "desc" ? (
                  <ArrowDownWideNarrow className="h-3.5 w-3.5" />
                ) : (
                  <ArrowUpNarrowWide className="h-3.5 w-3.5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Row 2: Compact Selection Bar (when selected) + 4-icon Grid Density Strip */}
      <div className="flex h-10 items-center justify-end gap-2 px-5 pb-1.5">
        {selectedArray.length > 0 && (
          <div className="no-scrollbar flex min-w-0 flex-1 flex-nowrap items-center justify-between gap-2 overflow-x-auto rounded-xl bg-[#0072DE]/10 px-2.5 py-1 text-[12px] dark:bg-blue-500/15">
            <span className="shrink-0 whitespace-nowrap font-medium text-[#0072DE] dark:text-blue-300">
              {t.toolbar.selectedCount}: {selectedArray.length} {t.toolbar.itemsUnit}
            </span>
            <div className="flex shrink-0 flex-nowrap items-center gap-0.5">
              <button
                type="button"
                onClick={async () => {
                  await copyPaths(selectedArray);
                  showToast(
                    t.toasts.copied.replace("{count}", String(selectedArray.length)),
                  );
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-neutral-800 hover:bg-white/70 dark:text-neutral-100 dark:hover:bg-white/10"
              >
                <Copy className="h-3.5 w-3.5" />
                <span>{t.actions.copyShort}</span>
              </button>
              <button
                type="button"
                onClick={async () => {
                  await cutSelectedPaths(selectedArray);
                  showToast(
                    t.toasts.cut.replace("{count}", String(selectedArray.length)),
                  );
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-neutral-800 hover:bg-white/70 dark:text-neutral-100 dark:hover:bg-white/10"
              >
                <Scissors className="h-3.5 w-3.5" />
                <span>{t.actions.cutShort}</span>
              </button>
              <button
                type="button"
                onClick={() => void toggleFavoritePaths(selectedArray, anyUnfavorited)}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-neutral-800 hover:bg-white/70 dark:text-neutral-100 dark:hover:bg-white/10"
              >
                <Heart
                  className={`h-3.5 w-3.5 ${anyUnfavorited ? "text-rose-500" : ""}`}
                />
                <span>{anyUnfavorited ? t.actions.favorite : t.actions.unfavorite}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (activeNav === "this_pc") {
                    const selectedSet = new Set(
                      selectedArray.map((p) => p.toLowerCase()),
                    );
                    const matched = folders.filter((f) =>
                      selectedSet.has(f.path.toLowerCase()),
                    );
                    if (matched.length > 0) {
                      setConfirmDelete({
                        kind: "remove_roots",
                        folderIds: matched.map((f) => f.id),
                        names: matched.map((f) => f.name),
                      });
                    }
                    return;
                  }
                  setConfirmDelete({ kind: "recycle", paths: selectedArray });
                }}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 font-medium text-rose-600 hover:bg-rose-500/15 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t.actions.deleteShort}</span>
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1 text-neutral-500 hover:bg-white/60 dark:text-neutral-400 dark:hover:bg-white/10"
              >
                <X className="h-3.5 w-3.5" />
                <span>{t.actions.clearSelection}</span>
              </button>
            </div>
          </div>
        )}

        <div className="flex shrink-0 items-center gap-0.5">
          {DENSITY_PRESETS.map((preset) => {
            const isActive = activePresetCols === preset.cols;
            return (
              <button
                key={preset.cols}
                type="button"
                onClick={() => setColumnCount(preset.cols)}
                title={
                  preset.cols === 3
                    ? "Justified (4)"
                    : `${preset.cols} ${t.toolbar.columns}`
                }
                className={`flex h-7 w-7 items-center justify-center rounded-lg transition ${
                  isActive
                    ? "text-[#0072DE] dark:text-blue-400"
                    : "text-neutral-400 hover:bg-black/[0.04] hover:text-neutral-700 dark:text-neutral-500 dark:hover:bg-white/[0.06] dark:hover:text-neutral-300"
                }`}
              >
                <DensityIcon cols={preset.cols} />
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
}
