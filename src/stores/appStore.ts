import { create } from "zustand";
import { persist } from "zustand/middleware";
import { rewritePathPrefix } from "@/lib/pathSelection";

export type ThemeMode = "dark" | "light";
export type NavSection = "all" | "this_pc" | "videos" | "favorites" | "folder";
export type DateAxis = "taken" | "modified" | "created";
export type GroupGranularity = "day" | "month" | "year";
export type SortField =
  | "date_taken"
  | "date_modified"
  | "date_created"
  | "name"
  | "size"
  | "type"
  | "freeform";
export type SortDirection = "desc" | "asc";

export interface ViewSortPreference {
  sortField: SortField;
  sortDirection: SortDirection;
  groupByDate: boolean;
  dateAxis: DateAxis;
  groupGranularity: GroupGranularity;
}

export interface SectionCollapseState {
  zips: boolean;
  subfolders: boolean;
  contents: boolean;
}

export const DEFAULT_SECTION_COLLAPSE: SectionCollapseState = {
  zips: false,
  subfolders: false,
  contents: false,
};

export interface NavHistoryEntry {
  entryId: number;
  nav: NavSection;
  folderId: string | null;
  folderPath: string | null;
}

export const navScrollPositions = new Map<number, number>();
let navEntrySeq = 1;

function pruneNavScrollPositions(entries: readonly NavHistoryEntry[]) {
  for (const entry of entries) {
    navScrollPositions.delete(entry.entryId);
  }
}

export interface TabFilterState {
  searchQuery: string;
  datePresets: string[];
  mediaTypes: string[];
  extensions: string[];
  sizeBuckets: string[];
  favoritesOnly: boolean;
}

function createEmptyTabFilters(): TabFilterState {
  return {
    searchQuery: "",
    datePresets: [],
    mediaTypes: [],
    extensions: [],
    sizeBuckets: [],
    favoritesOnly: false,
  };
}

function cloneTabFilters(f: TabFilterState): TabFilterState {
  return {
    searchQuery: f.searchQuery,
    datePresets: [...f.datePresets],
    mediaTypes: [...f.mediaTypes],
    extensions: [...f.extensions],
    sizeBuckets: [...f.sizeBuckets],
    favoritesOnly: f.favoritesOnly,
  };
}

function tabFilterMirror(f: TabFilterState): TabFilterState {
  return {
    searchQuery: f.searchQuery,
    datePresets: f.datePresets,
    mediaTypes: f.mediaTypes,
    extensions: f.extensions,
    sizeBuckets: f.sizeBuckets,
    favoritesOnly: f.favoritesOnly,
  };
}

export interface GalleryTab {
  id: string;
  nav: NavSection;
  folderId: string | null;
  folderPath: string | null;
  tempFolderRoot: string | null;
  navHistory: NavHistoryEntry[];
  navHistoryIndex: number;
  filters: TabFilterState;
}

export interface PinnedFolder {
  path: string;
  name: string;
}

const DEFAULT_SORT_PREF: ViewSortPreference = {
  sortField: "date_modified",
  sortDirection: "desc",
  groupByDate: true,
  dateAxis: "modified",
  groupGranularity: "day",
};

const MAX_NAV_HISTORY = 50;

export function getViewSortKey(nav: NavSection, folderPath: string | null): string {
  if (nav === "folder" && folderPath) {
    return `folder:${folderPath.trim().replace(/[\\/]+$/, "").toLowerCase()}`;
  }
  return `nav:${nav}`;
}

function defaultSortDirection(
  nextField: SortField,
  prevField: SortField,
  prevDir: SortDirection,
): SortDirection {
  if (nextField === "name" && prevField !== "name") return "asc";
  if (nextField === "size" && prevField !== "size") return "desc";
  return prevDir;
}

interface AppStoreState {
  theme: ThemeMode;
  language: "vi" | "en";
  sidebarCollapsed: boolean;
  sidebarAlbumsOpen: boolean;
  sidebarThisPcOpen: boolean;
  sidebarPinOpen: boolean;
  sidebarExpandedFolders: Record<string, boolean>;
  activeNav: NavSection;
  activeFolderId: string | null;
  activeFolderPath: string | null;
  navHistory: NavHistoryEntry[];
  navHistoryIndex: number;
  tabs: GalleryTab[];
  activeTabId: string;
  videoVolume: number;
  videoMuted: boolean;
  columnCount: number;
  dateAxis: DateAxis;
  groupGranularity: GroupGranularity;
  groupByDate: boolean;
  sortField: SortField;
  sortDirection: SortDirection;
  folderSortPrefs: Record<string, ViewSortPreference>;
  folderCollapsedSections: Record<string, SectionCollapseState>;
  pinnedFolders: PinnedFolder[];
  showFilenames: boolean;
  recursiveFolderView: boolean;
  filterBarOpen: boolean;
  searchQuery: string;
  datePresets: string[];
  mediaTypes: string[];
  extensions: string[];
  sizeBuckets: string[];
  favoritesOnly: boolean;
  settingsOpen: boolean;

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLanguage: (language: "vi" | "en") => void;
  toggleSidebar: () => void;
  setSidebarAlbumsOpen: (open: boolean) => void;
  setSidebarThisPcOpen: (open: boolean) => void;
  setSidebarPinOpen: (open: boolean) => void;
  setSidebarFolderExpanded: (folderPath: string, expanded: boolean) => void;
  setSidebarExpandedFolders: (expanded: Record<string, boolean>) => void;
  setActiveView: (
    nav: NavSection,
    folderId?: string | null,
    folderPath?: string | null,
  ) => void;
  goBack: () => void;
  goForward: () => void;
  openNewTab: (
    nav: NavSection,
    folderId?: string | null,
    folderPath?: string | null,
    tempFolderRoot?: string | null,
    switchTo?: boolean,
  ) => string;
  switchTab: (tabId: string) => void;
  closeTab: (tabId: string) => void;
  closeOtherTabs: (tabId: string) => void;
  closeTabsToRight: (tabId: string) => void;
  duplicateTab: (tabId: string) => string;
  cycleTab: (delta: 1 | -1) => void;
  reorderTabs: (fromIndex: number, toIndex: number) => void;
  setActiveTabTempRoot: (tempFolderRoot: string | null) => void;
  setVideoVolume: (volume: number) => void;
  setVideoMuted: (muted: boolean) => void;
  setColumnCount: (count: number) => void;
  setDateAxis: (axis: DateAxis) => void;
  setGroupGranularity: (granularity: GroupGranularity) => void;
  toggleGroupByDate: () => void;
  setSortField: (field: SortField) => void;
  setViewSortField: (
    nav: NavSection,
    folderPath: string | null,
    field: SortField,
  ) => void;
  toggleSortDirection: () => void;
  pinFolder: (path: string, name: string) => void;
  unpinFolder: (path: string) => void;
  updatePathAfterRename: (oldPath: string, newPath: string) => void;
  reorderPinnedFolders: (
    sourcePath: string,
    targetPath: string,
    position?: "before" | "after",
  ) => void;
  swapPinnedFolders: (fromIndex: number, toIndex: number) => void;
  toggleSectionCollapsed: (section: keyof SectionCollapseState) => void;
  toggleShowFilenames: () => void;
  toggleRecursiveFolderView: () => void;
  toggleFilterBar: () => void;
  setSearchQuery: (query: string) => void;
  toggleFilterValue: (
    key: "datePresets" | "mediaTypes" | "extensions" | "sizeBuckets",
    value: string,
  ) => void;
  toggleFavoritesOnly: () => void;
  clearFilters: () => void;
  setSettingsOpen: (open: boolean) => void;
}

const DATE_SORT_FIELDS: ReadonlySet<SortField> = new Set([
  "date_taken",
  "date_modified",
  "date_created",
]);

export function isDateSortField(field: SortField): boolean {
  return DATE_SORT_FIELDS.has(field);
}

function clampColumns(value: number): number {
  return Math.min(12, Math.max(3, Math.round(value)));
}

let tabSeq = 1;
function createTab(
  nav: NavSection,
  folderId: string | null = null,
  folderPath: string | null = null,
  tempFolderRoot: string | null = null,
): GalleryTab {
  const resolvedFolderId = nav === "folder" ? folderId : null;
  const resolvedFolderPath = nav === "folder" ? folderPath : null;
  return {
    id: `tab-${++tabSeq}`,
    nav,
    folderId: resolvedFolderId,
    folderPath: resolvedFolderPath,
    tempFolderRoot,
    navHistory: [
      {
        entryId: ++navEntrySeq,
        nav,
        folderId: resolvedFolderId,
        folderPath: resolvedFolderPath,
      },
    ],
    navHistoryIndex: 0,
    filters: createEmptyTabFilters(),
  };
}

const INITIAL_TAB: GalleryTab = {
  id: "tab-1",
  nav: "this_pc",
  folderId: null,
  folderPath: null,
  tempFolderRoot: null,
  navHistory: [{ entryId: 1, nav: "this_pc", folderId: null, folderPath: null }],
  navHistoryIndex: 0,
  filters: createEmptyTabFilters(),
};

function updateActiveTabFilters(
  state: AppStoreState,
  updater: (f: TabFilterState) => TabFilterState,
): Partial<AppStoreState> {
  const activeTab = state.tabs.find((t) => t.id === state.activeTabId);
  const baseFilters = activeTab?.filters ?? {
    searchQuery: state.searchQuery,
    datePresets: state.datePresets,
    mediaTypes: state.mediaTypes,
    extensions: state.extensions,
    sizeBuckets: state.sizeBuckets,
    favoritesOnly: state.favoritesOnly,
  };
  const nextFilters = updater(baseFilters);
  const nextTabs = state.tabs.map((tab) =>
    tab.id === state.activeTabId ? { ...tab, filters: nextFilters } : tab,
  );
  return {
    tabs: nextTabs,
    ...tabFilterMirror(nextFilters),
  };
}

function axisForSortField(field: SortField, fallback: DateAxis): DateAxis {
  if (field === "date_taken") return "taken";
  if (field === "date_modified") return "modified";
  if (field === "date_created") return "created";
  return fallback;
}

function rewritePrefRecordByFolderKey<T>(
  record: Record<string, T>,
  oldClean: string,
  oldLower: string,
  newClean: string,
): Record<string, T> {
  let changed = false;
  const next: Record<string, T> = {};
  for (const [key, val] of Object.entries(record)) {
    if (key.startsWith("folder:")) {
      const pathPart = key.slice("folder:".length);
      const rewritten = rewritePathPrefix(pathPart, oldClean, oldLower, newClean);
      const nextKey = `folder:${rewritten.trim().replace(/[\\/]+$/, "").toLowerCase()}`;
      if (nextKey !== key) changed = true;
      next[nextKey] = val;
    } else {
      next[key] = val;
    }
  }
  return changed ? next : record;
}

export const useAppStore = create<AppStoreState>()(
  persist(
    (set) => ({
      theme: "light",
      language: "vi",
      sidebarCollapsed: false,
      sidebarAlbumsOpen: true,
      sidebarThisPcOpen: true,
      sidebarPinOpen: true,
      sidebarExpandedFolders: {},
      activeNav: "this_pc",
      activeFolderId: null,
      activeFolderPath: null,
      navHistory: [{ entryId: 1, nav: "this_pc", folderId: null, folderPath: null }],
      navHistoryIndex: 0,
      tabs: [INITIAL_TAB],
      activeTabId: INITIAL_TAB.id,
      videoVolume: 1,
      videoMuted: false,
      columnCount: 4,
      dateAxis: "modified",
      groupGranularity: "day",
      groupByDate: true,
      sortField: "date_modified",
      sortDirection: "desc",
      folderSortPrefs: {},
      folderCollapsedSections: {},
      pinnedFolders: [],
      showFilenames: true,
      recursiveFolderView: false,
      filterBarOpen: true,
      searchQuery: "",
      datePresets: [],
      mediaTypes: [],
      extensions: [],
      sizeBuckets: [],
      favoritesOnly: false,
      settingsOpen: false,

      setTheme: (theme) => set({ theme }),
      toggleTheme: () =>
        set((state) => ({ theme: state.theme === "dark" ? "light" : "dark" })),
      setLanguage: (language) => set({ language }),
      toggleSidebar: () =>
        set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
      setSidebarAlbumsOpen: (sidebarAlbumsOpen) => set({ sidebarAlbumsOpen }),
      setSidebarThisPcOpen: (sidebarThisPcOpen) => set({ sidebarThisPcOpen }),
      setSidebarPinOpen: (sidebarPinOpen) => set({ sidebarPinOpen }),
      setSidebarFolderExpanded: (folderPath, expanded) =>
        set((state) => {
          const next = { ...state.sidebarExpandedFolders };
          if (expanded) {
            next[folderPath] = true;
          } else {
            delete next[folderPath];
          }
          return { sidebarExpandedFolders: next };
        }),
      setSidebarExpandedFolders: (sidebarExpandedFolders) =>
        set({ sidebarExpandedFolders }),
      setActiveView: (nav, folderId = null, folderPath = null) =>
        set((state) => {
          const resolvedFolderId = nav === "folder" ? folderId : null;
          const resolvedFolderPath = nav === "folder" ? folderPath : null;
          const currentEntry = state.navHistory[state.navHistoryIndex] ?? {
            entryId: 1,
            nav: state.activeNav,
            folderId: state.activeFolderId,
            folderPath: state.activeFolderPath,
          };
          const navChanged =
            currentEntry.nav !== nav ||
            (nav === "folder" &&
              (currentEntry.folderPath ?? "").toLowerCase() !==
                (resolvedFolderPath ?? "").toLowerCase());
          const nextEntry: NavHistoryEntry = navChanged
            ? {
                entryId: ++navEntrySeq,
                nav,
                folderId: resolvedFolderId,
                folderPath: resolvedFolderPath,
              }
            : currentEntry;

          let nextHistory = state.navHistory;
          let nextIndex = state.navHistoryIndex;
          if (navChanged) {
            if (nextHistory.length === 0 || nextIndex < 0) {
              nextHistory = [currentEntry, nextEntry];
              nextIndex = 1;
            } else {
              if (nextIndex + 1 < nextHistory.length) {
                pruneNavScrollPositions(nextHistory.slice(nextIndex + 1));
              }
              const trimmed = nextHistory.slice(0, nextIndex + 1);
              trimmed.push(nextEntry);
              if (trimmed.length > MAX_NAV_HISTORY) {
                const evicted = trimmed.shift();
                if (evicted) navScrollPositions.delete(evicted.entryId);
              }
              nextHistory = trimmed;
              nextIndex = trimmed.length - 1;
            }
          }

          const nextKey = getViewSortKey(nav, resolvedFolderPath);
          const saved = state.folderSortPrefs[nextKey] ?? DEFAULT_SORT_PREF;
          const nextTabs = state.tabs.map((tab) => {
            if (tab.id !== state.activeTabId) return tab;
            const keepTemp =
              tab.tempFolderRoot &&
              nav === "folder" &&
              resolvedFolderPath &&
              (resolvedFolderPath.toLowerCase() ===
                tab.tempFolderRoot.toLowerCase() ||
                resolvedFolderPath
                  .toLowerCase()
                  .startsWith(
                    `${tab.tempFolderRoot.replace(/[\\/]+$/, "").toLowerCase()}\\`,
                  ));
            return {
              ...tab,
              nav,
              folderId: resolvedFolderId,
              folderPath: resolvedFolderPath,
              tempFolderRoot: keepTemp ? tab.tempFolderRoot : null,
              navHistory: nextHistory,
              navHistoryIndex: nextIndex,
              filters: navChanged
                ? { ...tab.filters, searchQuery: "" }
                : tab.filters,
            };
          });
          return {
            activeNav: nav,
            activeFolderId: resolvedFolderId,
            activeFolderPath: resolvedFolderPath,
            navHistory: nextHistory,
            navHistoryIndex: nextIndex,
            tabs: nextTabs,
            ...(navChanged ? { searchQuery: "" } : {}),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      goBack: () =>
        set((state) => {
          if (state.navHistoryIndex <= 0) return state;
          const targetIdx = state.navHistoryIndex - 1;
          const entry = state.navHistory[targetIdx];
          if (!entry) return state;
          const nextKey = getViewSortKey(entry.nav, entry.folderPath);
          const saved = state.folderSortPrefs[nextKey] ?? DEFAULT_SORT_PREF;
          const nextTabs = state.tabs.map((tab) =>
            tab.id === state.activeTabId
              ? {
                  ...tab,
                  nav: entry.nav,
                  folderId: entry.folderId,
                  folderPath: entry.folderPath,
                  navHistoryIndex: targetIdx,
                  filters: { ...tab.filters, searchQuery: "" },
                }
              : tab,
          );
          return {
            activeNav: entry.nav,
            activeFolderId: entry.folderId,
            activeFolderPath: entry.folderPath,
            navHistoryIndex: targetIdx,
            tabs: nextTabs,
            searchQuery: "",
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      goForward: () =>
        set((state) => {
          if (
            state.navHistoryIndex < 0 ||
            state.navHistoryIndex >= state.navHistory.length - 1
          ) {
            return state;
          }
          const targetIdx = state.navHistoryIndex + 1;
          const entry = state.navHistory[targetIdx];
          if (!entry) return state;
          const nextKey = getViewSortKey(entry.nav, entry.folderPath);
          const saved = state.folderSortPrefs[nextKey] ?? DEFAULT_SORT_PREF;
          const nextTabs = state.tabs.map((tab) =>
            tab.id === state.activeTabId
              ? {
                  ...tab,
                  nav: entry.nav,
                  folderId: entry.folderId,
                  folderPath: entry.folderPath,
                  navHistoryIndex: targetIdx,
                  filters: { ...tab.filters, searchQuery: "" },
                }
              : tab,
          );
          return {
            activeNav: entry.nav,
            activeFolderId: entry.folderId,
            activeFolderPath: entry.folderPath,
            navHistoryIndex: targetIdx,
            tabs: nextTabs,
            searchQuery: "",
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      openNewTab: (
        nav,
        folderId = null,
        folderPath = null,
        tempFolderRoot = null,
        switchTo = true,
      ) => {
        const nextTab = createTab(nav, folderId, folderPath, tempFolderRoot);
        set((state) => {
          const nextTabs = [...state.tabs, nextTab];
          if (!switchTo) {
            return { tabs: nextTabs };
          }
          const nextKey = getViewSortKey(nextTab.nav, nextTab.folderPath);
          const saved = state.folderSortPrefs[nextKey] ?? DEFAULT_SORT_PREF;
          return {
            tabs: nextTabs,
            activeTabId: nextTab.id,
            activeNav: nextTab.nav,
            activeFolderId: nextTab.folderId,
            activeFolderPath: nextTab.folderPath,
            navHistory: nextTab.navHistory,
            navHistoryIndex: nextTab.navHistoryIndex,
            ...tabFilterMirror(nextTab.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        });
        return nextTab.id;
      },
      switchTab: (tabId) =>
        set((state) => {
          if (state.activeTabId === tabId) return state;
          const target = state.tabs.find((t) => t.id === tabId);
          if (!target) return state;
          const nextKey = getViewSortKey(target.nav, target.folderPath);
          const saved = state.folderSortPrefs[nextKey] ?? DEFAULT_SORT_PREF;
          return {
            activeTabId: target.id,
            activeNav: target.nav,
            activeFolderId: target.folderId,
            activeFolderPath: target.folderPath,
            navHistory: target.navHistory,
            navHistoryIndex: target.navHistoryIndex,
            ...tabFilterMirror(target.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      closeTab: (tabId) =>
        set((state) => {
          const idx = state.tabs.findIndex((t) => t.id === tabId);
          if (idx < 0) return state;
          if (state.tabs.length <= 1) {
            const only = state.tabs[0];
            if (
              only &&
              only.nav === "this_pc" &&
              !only.tempFolderRoot &&
              !only.filters.searchQuery &&
              only.filters.datePresets.length === 0 &&
              only.filters.mediaTypes.length === 0 &&
              only.filters.extensions.length === 0 &&
              only.filters.sizeBuckets.length === 0 &&
              !only.filters.favoritesOnly
            ) {
              return state;
            }
            if (only) {
              pruneNavScrollPositions(only.navHistory);
            }
            const fresh = createTab("this_pc");
            const saved =
              state.folderSortPrefs[getViewSortKey("this_pc", null)] ??
              DEFAULT_SORT_PREF;
            return {
              tabs: [fresh],
              activeTabId: fresh.id,
              activeNav: fresh.nav,
              activeFolderId: null,
              activeFolderPath: null,
              navHistory: fresh.navHistory,
              navHistoryIndex: fresh.navHistoryIndex,
              ...tabFilterMirror(fresh.filters),
              sortField: saved.sortField,
              sortDirection: saved.sortDirection,
              groupByDate: saved.groupByDate,
              dateAxis: saved.dateAxis,
              groupGranularity: saved.groupGranularity,
            };
          }
          const closingTab = state.tabs[idx];
          if (closingTab) {
            pruneNavScrollPositions(closingTab.navHistory);
          }
          const nextTabs = state.tabs.filter((t) => t.id !== tabId);
          if (state.activeTabId !== tabId) {
            return { tabs: nextTabs };
          }
          const fallback = nextTabs[Math.min(idx, nextTabs.length - 1)];
          const saved =
            state.folderSortPrefs[
              getViewSortKey(fallback.nav, fallback.folderPath)
            ] ?? DEFAULT_SORT_PREF;
          return {
            tabs: nextTabs,
            activeTabId: fallback.id,
            activeNav: fallback.nav,
            activeFolderId: fallback.folderId,
            activeFolderPath: fallback.folderPath,
            navHistory: fallback.navHistory,
            navHistoryIndex: fallback.navHistoryIndex,
            ...tabFilterMirror(fallback.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      closeOtherTabs: (tabId) =>
        set((state) => {
          const target = state.tabs.find((t) => t.id === tabId);
          if (!target || state.tabs.length <= 1) return state;
          for (const t of state.tabs) {
            if (t.id !== tabId) pruneNavScrollPositions(t.navHistory);
          }
          const saved =
            state.folderSortPrefs[
              getViewSortKey(target.nav, target.folderPath)
            ] ?? DEFAULT_SORT_PREF;
          return {
            tabs: [target],
            activeTabId: target.id,
            activeNav: target.nav,
            activeFolderId: target.folderId,
            activeFolderPath: target.folderPath,
            navHistory: target.navHistory,
            navHistoryIndex: target.navHistoryIndex,
            ...tabFilterMirror(target.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      closeTabsToRight: (tabId) =>
        set((state) => {
          const idx = state.tabs.findIndex((t) => t.id === tabId);
          if (idx < 0 || idx >= state.tabs.length - 1) return state;
          for (const t of state.tabs.slice(idx + 1)) {
            pruneNavScrollPositions(t.navHistory);
          }
          const nextTabs = state.tabs.slice(0, idx + 1);
          const activeStillOpen = nextTabs.some((t) => t.id === state.activeTabId);
          if (activeStillOpen) {
            return { tabs: nextTabs };
          }
          const target = nextTabs[idx];
          const saved =
            state.folderSortPrefs[
              getViewSortKey(target.nav, target.folderPath)
            ] ?? DEFAULT_SORT_PREF;
          return {
            tabs: nextTabs,
            activeTabId: target.id,
            activeNav: target.nav,
            activeFolderId: target.folderId,
            activeFolderPath: target.folderPath,
            navHistory: target.navHistory,
            navHistoryIndex: target.navHistoryIndex,
            ...tabFilterMirror(target.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      duplicateTab: (tabId) => {
        let createdId = "";
        set((state) => {
          const idx = state.tabs.findIndex((t) => t.id === tabId);
          if (idx < 0) return state;
          const src = state.tabs[idx];
          const clone: GalleryTab = {
            id: `tab-${++tabSeq}`,
            nav: src.nav,
            folderId: src.folderId,
            folderPath: src.folderPath,
            tempFolderRoot: src.tempFolderRoot,
            navHistory: src.navHistory.map((h) => {
              const newId = ++navEntrySeq;
              const savedScroll = navScrollPositions.get(h.entryId);
              if (savedScroll !== undefined) {
                navScrollPositions.set(newId, savedScroll);
              }
              return { ...h, entryId: newId };
            }),
            navHistoryIndex: src.navHistoryIndex,
            filters: cloneTabFilters(src.filters),
          };
          createdId = clone.id;
          const nextTabs = state.tabs.slice();
          nextTabs.splice(idx + 1, 0, clone);
          const saved =
            state.folderSortPrefs[
              getViewSortKey(clone.nav, clone.folderPath)
            ] ?? DEFAULT_SORT_PREF;
          return {
            tabs: nextTabs,
            activeTabId: clone.id,
            activeNav: clone.nav,
            activeFolderId: clone.folderId,
            activeFolderPath: clone.folderPath,
            navHistory: clone.navHistory,
            navHistoryIndex: clone.navHistoryIndex,
            ...tabFilterMirror(clone.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        });
        return createdId;
      },
      cycleTab: (delta) =>
        set((state) => {
          if (state.tabs.length <= 1) return state;
          const idx = state.tabs.findIndex((t) => t.id === state.activeTabId);
          if (idx < 0) return state;
          const nextIdx = (idx + delta + state.tabs.length) % state.tabs.length;
          const target = state.tabs[nextIdx];
          const saved =
            state.folderSortPrefs[
              getViewSortKey(target.nav, target.folderPath)
            ] ?? DEFAULT_SORT_PREF;
          return {
            activeTabId: target.id,
            activeNav: target.nav,
            activeFolderId: target.folderId,
            activeFolderPath: target.folderPath,
            navHistory: target.navHistory,
            navHistoryIndex: target.navHistoryIndex,
            ...tabFilterMirror(target.filters),
            sortField: saved.sortField,
            sortDirection: saved.sortDirection,
            dateAxis: saved.dateAxis,
            groupGranularity: saved.groupGranularity,
          };
        }),
      reorderTabs: (fromIndex, toIndex) =>
        set((state) => {
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= state.tabs.length ||
            toIndex >= state.tabs.length
          ) {
            return state;
          }
          const next = state.tabs.slice();
          const [moved] = next.splice(fromIndex, 1);
          next.splice(toIndex, 0, moved);
          return { tabs: next };
        }),
      setActiveTabTempRoot: (tempFolderRoot) =>
        set((state) => ({
          tabs: state.tabs.map((tab) =>
            tab.id === state.activeTabId ? { ...tab, tempFolderRoot } : tab,
          ),
        })),
      setVideoVolume: (volume) =>
        set((state) => {
          const clamped = Math.min(1, Math.max(0, Number(volume.toFixed(2))));
          return {
            videoVolume: clamped,
            videoMuted: clamped > 0 ? false : state.videoMuted,
          };
        }),
      setVideoMuted: (videoMuted) => set({ videoMuted }),
      setColumnCount: (count) => set({ columnCount: clampColumns(count) }),
      setDateAxis: (dateAxis) =>
        set((state) => {
          const key = getViewSortKey(state.activeNav, state.activeFolderPath);
          return {
            dateAxis,
            folderSortPrefs: {
              ...state.folderSortPrefs,
              [key]: {
                sortField: state.sortField,
                sortDirection: state.sortDirection,
                groupByDate: state.groupByDate,
                dateAxis,
                groupGranularity: state.groupGranularity,
              },
            },
          };
        }),
      setGroupGranularity: (groupGranularity) =>
        set((state) => {
          const key = getViewSortKey(state.activeNav, state.activeFolderPath);
          return {
            groupGranularity,
            folderSortPrefs: {
              ...state.folderSortPrefs,
              [key]: {
                sortField: state.sortField,
                sortDirection: state.sortDirection,
                groupByDate: state.groupByDate,
                dateAxis: state.dateAxis,
                groupGranularity,
              },
            },
          };
        }),
      toggleGroupByDate: () =>
        set((state) => ({ groupByDate: !state.groupByDate })),
      setSortField: (sortField) =>
        set((state) => {
          const dateAxis = axisForSortField(sortField, state.dateAxis);
          const sortDirection = defaultSortDirection(
            sortField,
            state.sortField,
            state.sortDirection,
          );
          const key = getViewSortKey(state.activeNav, state.activeFolderPath);
          return {
            sortField,
            sortDirection,
            dateAxis,
            folderSortPrefs: {
              ...state.folderSortPrefs,
              [key]: {
                sortField,
                sortDirection,
                groupByDate: state.groupByDate,
                dateAxis,
                groupGranularity: state.groupGranularity,
              },
            },
          };
        }),
      setViewSortField: (nav, folderPath, sortField) =>
        set((state) => {
          const key = getViewSortKey(nav, folderPath);
          const prevPref = state.folderSortPrefs[key] ?? DEFAULT_SORT_PREF;
          const dateAxis = axisForSortField(sortField, prevPref.dateAxis);
          const sortDirection = defaultSortDirection(
            sortField,
            prevPref.sortField,
            prevPref.sortDirection,
          );
          const nextPref: ViewSortPreference = {
            ...prevPref,
            sortField,
            sortDirection,
            dateAxis,
          };
          const isCurrent =
            state.activeNav === nav &&
            (nav !== "folder" ||
              (state.activeFolderPath ?? "").toLowerCase() ===
                (folderPath ?? "").toLowerCase());
          return {
            ...(isCurrent ? { sortField, sortDirection, dateAxis } : {}),
            folderSortPrefs: { ...state.folderSortPrefs, [key]: nextPref },
          };
        }),
      pinFolder: (path, name) =>
        set((state) => {
          const key = path.toLowerCase();
          if (state.pinnedFolders.some((p) => p.path.toLowerCase() === key)) {
            return state;
          }
          return {
            pinnedFolders: [...state.pinnedFolders, { path, name }],
          };
        }),
      unpinFolder: (path) =>
        set((state) => {
          const key = path.toLowerCase();
          return {
            pinnedFolders: state.pinnedFolders.filter(
              (p) => p.path.toLowerCase() !== key,
            ),
          };
        }),
      updatePathAfterRename: (oldPath, newPath) =>
        set((state) => {
          const oldClean = oldPath.trim().replace(/[\\/]+$/, "");
          const newClean = newPath.trim().replace(/[\\/]+$/, "");
          if (!oldClean || !newClean) return state;
          const oldLower = oldClean.toLowerCase();
          if (oldLower === newClean.toLowerCase()) return state;
          const newBaseName =
            newClean.split(/[\\/]/).filter(Boolean).pop() || newClean;

          const pinnedFolders = state.pinnedFolders.map((pf) => {
            const pfCleanLower = pf.path.trim().replace(/[\\/]+$/, "").toLowerCase();
            const nextPath = rewritePathPrefix(pf.path, oldClean, oldLower, newClean);
            if (nextPath === pf.path) return pf;
            return {
              path: nextPath,
              name: pfCleanLower === oldLower ? newBaseName : pf.name,
            };
          });

          const tabs = state.tabs.map((tab) => ({
            ...tab,
            folderPath: tab.folderPath
              ? rewritePathPrefix(tab.folderPath, oldClean, oldLower, newClean)
              : null,
            tempFolderRoot: tab.tempFolderRoot
              ? rewritePathPrefix(tab.tempFolderRoot, oldClean, oldLower, newClean)
              : null,
            navHistory: tab.navHistory.map((entry) => ({
              ...entry,
              folderPath: entry.folderPath
                ? rewritePathPrefix(entry.folderPath, oldClean, oldLower, newClean)
                : null,
            })),
          }));

          const activeTab = tabs.find((t) => t.id === state.activeTabId);
          const sidebarExpandedFolders: Record<string, boolean> = {};
          for (const [k, v] of Object.entries(state.sidebarExpandedFolders)) {
            sidebarExpandedFolders[
              rewritePathPrefix(k, oldClean, oldLower, newClean)
            ] = v;
          }

          return {
            pinnedFolders,
            tabs,
            activeFolderPath: activeTab
              ? activeTab.folderPath
              : state.activeFolderPath
                ? rewritePathPrefix(
                    state.activeFolderPath,
                    oldClean,
                    oldLower,
                    newClean,
                  )
                : null,
            navHistory: activeTab
              ? activeTab.navHistory
              : state.navHistory.map((entry) => ({
                  ...entry,
                  folderPath: entry.folderPath
                    ? rewritePathPrefix(
                        entry.folderPath,
                        oldClean,
                        oldLower,
                        newClean,
                      )
                    : null,
                })),
            sidebarExpandedFolders,
            folderSortPrefs: rewritePrefRecordByFolderKey(
              state.folderSortPrefs,
              oldClean,
              oldLower,
              newClean,
            ),
            folderCollapsedSections: rewritePrefRecordByFolderKey(
              state.folderCollapsedSections,
              oldClean,
              oldLower,
              newClean,
            ),
          };
        }),
      reorderPinnedFolders: (sourcePath, targetPath, position = "before") =>
        set((state) => {
          const srcKey = sourcePath.toLowerCase();
          const dstKey = targetPath.toLowerCase();
          if (srcKey === dstKey) return state;
          const fromIdx = state.pinnedFolders.findIndex(
            (p) => p.path.toLowerCase() === srcKey,
          );
          if (fromIdx < 0) return state;
          const next = state.pinnedFolders.slice();
          const [moved] = next.splice(fromIdx, 1);
          const targetIdx = next.findIndex(
            (p) => p.path.toLowerCase() === dstKey,
          );
          if (targetIdx < 0) return state;
          const insertIdx = position === "after" ? targetIdx + 1 : targetIdx;
          next.splice(insertIdx, 0, moved);
          return { pinnedFolders: next };
        }),
      swapPinnedFolders: (fromIndex, toIndex) =>
        set((state) => {
          if (
            fromIndex === toIndex ||
            fromIndex < 0 ||
            toIndex < 0 ||
            fromIndex >= state.pinnedFolders.length ||
            toIndex >= state.pinnedFolders.length
          ) {
            return state;
          }
          const next = state.pinnedFolders.slice();
          const [moved] = next.splice(fromIndex, 1);
          next.splice(toIndex, 0, moved);
          return { pinnedFolders: next };
        }),
      toggleSortDirection: () =>
        set((state) => {
          const sortDirection: SortDirection =
            state.sortDirection === "desc" ? "asc" : "desc";
          const key = getViewSortKey(state.activeNav, state.activeFolderPath);
          return {
            sortDirection,
            folderSortPrefs: {
              ...state.folderSortPrefs,
              [key]: {
                sortField: state.sortField,
                sortDirection,
                groupByDate: state.groupByDate,
                dateAxis: state.dateAxis,
                groupGranularity: state.groupGranularity,
              },
            },
          };
        }),
      toggleSectionCollapsed: (section) =>
        set((state) => {
          const key = getViewSortKey(state.activeNav, state.activeFolderPath);
          const current =
            state.folderCollapsedSections[key] ?? DEFAULT_SECTION_COLLAPSE;
          return {
            folderCollapsedSections: {
              ...state.folderCollapsedSections,
              [key]: {
                ...current,
                [section]: !current[section],
              },
            },
          };
        }),
      toggleShowFilenames: () =>
        set((state) => ({ showFilenames: !state.showFilenames })),
      toggleRecursiveFolderView: () =>
        set((state) => ({ recursiveFolderView: !state.recursiveFolderView })),
      toggleFilterBar: () =>
        set((state) => ({ filterBarOpen: !state.filterBarOpen })),
      setSearchQuery: (searchQuery) =>
        set((state) =>
          updateActiveTabFilters(state, (f) => ({ ...f, searchQuery })),
        ),
      toggleFilterValue: (key, value) =>
        set((state) =>
          updateActiveTabFilters(state, (f) => {
            const list = f[key];
            const exists = list.includes(value);
            return {
              ...f,
              [key]: exists ? list.filter((v) => v !== value) : [...list, value],
            };
          }),
        ),
      toggleFavoritesOnly: () =>
        set((state) =>
          updateActiveTabFilters(state, (f) => ({
            ...f,
            favoritesOnly: !f.favoritesOnly,
          })),
        ),
      clearFilters: () =>
        set((state) =>
          updateActiveTabFilters(state, () => createEmptyTabFilters()),
        ),
      setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
    }),
    {
      name: "gallery-pc-state",
      version: 8,
      migrate: (persistedState: unknown, version: number) => {
        const state = (persistedState ?? {}) as Partial<AppStoreState>;
        let next: Partial<AppStoreState> = { ...state };
        if (version < 2) {
          next = {
            ...next,
            theme: "light" as ThemeMode,
            columnCount: 4,
            filterBarOpen: true,
          };
        }
        if (version < 3) {
          next = {
            ...next,
            filterBarOpen: true,
          };
        }
        if (version < 4) {
          next = {
            ...next,
            folderSortPrefs: next.folderSortPrefs ?? {},
          };
        }
        if (version < 5) {
          next = {
            ...next,
            sortField:
              next.sortField === "date_taken" || !next.sortField
                ? "date_modified"
                : next.sortField,
            dateAxis:
              next.dateAxis === "taken" || !next.dateAxis
                ? "modified"
                : next.dateAxis,
          };
        }
        if (version < 6) {
          next = {
            ...next,
            pinnedFolders: next.pinnedFolders ?? [],
          };
        }
        if (version < 7) {
          next = {
            ...next,
            sidebarAlbumsOpen: next.sidebarAlbumsOpen ?? true,
            sidebarThisPcOpen: next.sidebarThisPcOpen ?? true,
            sidebarPinOpen: next.sidebarPinOpen ?? true,
            sidebarExpandedFolders: next.sidebarExpandedFolders ?? {},
          };
        }
        if (version < 8) {
          next = {
            ...next,
            showFilenames: true,
          };
        }
        return next;
      },
      partialize: (state) => ({
        theme: state.theme,
        language: state.language,
        sidebarCollapsed: state.sidebarCollapsed,
        sidebarAlbumsOpen: state.sidebarAlbumsOpen,
        sidebarThisPcOpen: state.sidebarThisPcOpen,
        sidebarPinOpen: state.sidebarPinOpen,
        sidebarExpandedFolders: state.sidebarExpandedFolders,
        columnCount: state.columnCount,
        dateAxis: state.dateAxis,
        groupGranularity: state.groupGranularity,
        groupByDate: state.groupByDate,
        sortField: state.sortField,
        sortDirection: state.sortDirection,
        folderSortPrefs: state.folderSortPrefs,
        folderCollapsedSections: state.folderCollapsedSections,
        pinnedFolders: state.pinnedFolders,
        showFilenames: state.showFilenames,
        recursiveFolderView: state.recursiveFolderView,
        filterBarOpen: state.filterBarOpen,
        videoVolume: state.videoVolume,
        videoMuted: state.videoMuted,
      }),
    },
  ),
);
