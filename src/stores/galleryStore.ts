import { getCurrentWindow } from "@tauri-apps/api/window";
import { create } from "zustand";
import { computeRangeSelection } from "@/lib/pathSelection";
import {
  addWatchedFolders,
  type ArchiveItem,
  clipboardCheckPasteConflicts,
  clipboardCopy,
  clipboardCut,
  clipboardHasFiles,
  clipboardPaste,
  type ConflictEntry,
  type ConflictResolutionChoice,
  fileCheckConflicts,
  fileCleanupStaged,
  fileCommitExtractStage,
  fileCreateFolder,
  fileDelete,
  fileExtractArchives,
  fileMoveOrCopy,
  fileRename,
  fileRenameBatch,
  getAppInfo,
  getUndoState,
  isTauriEnv,
  listFolderChildren,
  listSiblingMedia,
  listSpecificMedia,
  listWatchedFolders,
  type MediaItem,
  queryMedia,
  queryTempFolder,
  redoLastAction,
  removeWatchedFolder,
  reorderWatchedFolders,
  rescanFolders,
  type ScanProgress,
  type SubfolderNode,
  toggleFavorite,
  type UndoRedoOutcome,
  undoLastAction,
  type UndoState,
  type WatchedFolder,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";

export interface ContextMenuState {
  x: number;
  y: number;
  kind:
    | "media"
    | "subfolder"
    | "archive"
    | "sidebar-folder"
    | "sidebar-this-pc"
    | "empty";
  item?: MediaItem;
  subfolder?: SubfolderNode;
  archive?: ArchiveItem;
  sidebarFolder?: {
    path: string;
    name: string;
    isRoot?: boolean;
    rootId?: string;
    isExpanded?: boolean;
    canExpand?: boolean;
    isPinned?: boolean;
  };
}

export type FolderPickerMode =
  | null
  | { mode: "paste" }
  | { mode: "move"; paths: string[] };

export type PendingDeleteRequest =
  | { kind: "recycle"; paths: string[] }
  | { kind: "permanent"; paths: string[] }
  | { kind: "remove_roots"; folderIds: string[]; names: string[] };

export interface ToastMessage {
  id: number;
  text: string;
  tone: "info" | "error";
}

export type FolderDragHoverTarget =
  | null
  | { kind: "thispc"; path: string; position: "before" | "after" }
  | { kind: "pin-zone" }
  | { kind: "pin-item"; path: string; position: "before" | "after" };

export interface FolderDragState {
  kind: "thispc" | "folder" | "pin";
  sourcePath: string;
  sourceName: string;
  x: number;
  y: number;
  hoverTarget: FolderDragHoverTarget;
}

export interface PendingFolderDrop {
  folderPaths: string[];
  targetDir: string | null;
  targetName: string;
  isThisPcTarget: boolean;
  ctrl: boolean;
  shift: boolean;
}

export interface PendingConflictBatch {
  kind: "paste" | "move_or_copy" | "web_drop" | "extract";
  sourcePaths: string[];
  targetDir: string;
  isMove: boolean;
  conflicts: ConflictEntry[];
  stageDir?: string;
  remainingArchives?: string[];
  extractPassword?: string | null;
  totalArchives?: number;
}

export interface RenameTarget {
  path: string;
  currentName: string;
  paths?: string[];
}

export interface PendingExtractPassword {
  paths: string[];
  intoSubfolder: boolean;
  archiveName: string;
  wrongPassword: boolean;
}

interface GalleryState {
  appVersion: string;
  folders: WatchedFolder[];
  folderChildren: Record<string, SubfolderNode[]>;
  items: MediaItem[];
  subfolders: SubfolderNode[];
  archives: ArchiveItem[];
  availableExtensions: string[];
  totalCount: number;
  loading: boolean;
  scanning: boolean;
  scanProgress: ScanProgress | null;

  selectedPaths: Set<string>;
  anchorIndex: number | null;
  anchorPath: string | null;
  focusPath: string | null;
  tabSelections: Record<
    string,
    {
      paths: string[];
      anchorPath: string | null;
      focusPath: string | null;
      anchorIndex: number | null;
    }
  >;
  cutPaths: Set<string>;

  lightboxIndex: number | null;
  quickLookIndex: number | null;
  looseFileMode: boolean;
  tempFolderRoot: string | null;
  contextMenu: ContextMenuState | null;
  renameTarget: RenameTarget | null;
  newFolderParent: string | null;
  confirmDelete: PendingDeleteRequest | null;
  folderPicker: FolderPickerMode;
  addFolderModalOpen: boolean;
  addFolderModalSource: "sidebar" | "fab";
  addFolderModalTab: "this_pc" | "temp";
  addFolderDragHover: boolean;
  stagedAddFolders: string[];
  pendingFolderDrop: PendingFolderDrop | null;
  pendingConflict: PendingConflictBatch | null;
  pendingExtractPassword: PendingExtractPassword | null;
  nativeDropTargetPath: string | null;
  nativeDropTargetZone: "pin" | "tree" | "grid" | null;
  nativeDropTargetTabId: string | null;
  nativePinDropOver: boolean;
  folderDrag: FolderDragState | null;
  toast: ToastMessage | null;
  undoState: UndoState;
  undoBusy: boolean;

  showToast: (text: string, tone?: "info" | "error") => void;
  loadAppVersion: () => Promise<void>;
  refreshFolders: () => Promise<void>;
  refreshQuery: (opts?: { silent?: boolean }) => Promise<void>;
  toggleFolderExpanded: (folderPath: string) => Promise<void>;
  expandAllThisPcFolders: () => Promise<void>;
  collapseAllThisPcFolders: () => void;
  addFolders: (paths: string[]) => Promise<void>;
  removeFolder: (id: string) => Promise<void>;
  reorderThisPcFolders: (
    sourcePath: string,
    targetPath: string,
    position?: "before" | "after",
  ) => Promise<void>;
  swapThisPcFoldersLocal: (fromIndex: number, toIndex: number) => void;
  commitThisPcFolderOrder: () => Promise<void>;
  rescanAll: () => Promise<void>;

  selectSingle: (path: string, index: number) => void;
  toggleSelect: (path: string, index: number) => void;
  selectRangeToPath: (
    targetPath: string,
    additive?: boolean,
    customOrder?: string[],
  ) => void;
  toggleGroupSelection: (paths: string[]) => void;
  setSelectionSet: (paths: Set<string>, anchor?: number | null) => void;
  selectAll: () => void;
  clearSelection: () => void;
  switchTabSelection: (fromTabId: string, toTabId: string) => void;

  setLightboxIndex: (index: number | null) => void;
  setQuickLookIndex: (index: number | null) => void;
  openLooseFile: (filePath: string) => Promise<void>;
  openLooseFiles: (filePaths: string[]) => Promise<void>;
  openTempFolder: (folderPath: string) => void;
  openTempFolderInNewTab: (folderPath: string) => void;
  clearTempFolder: () => void;
  setContextMenu: (menu: ContextMenuState | null) => void;
  setRenameTarget: (target: RenameTarget | null) => void;
  setNewFolderParent: (parent: string | null) => void;
  setConfirmDelete: (req: PendingDeleteRequest | null) => void;
  setFolderPicker: (mode: FolderPickerMode) => void;
  setAddFolderModalOpen: (open: boolean, source?: "sidebar" | "fab") => void;
  setAddFolderModalTab: (tab: "this_pc" | "temp") => void;
  setAddFolderDragHover: (active: boolean) => void;
  appendStagedAddFolders: (paths: string[]) => void;
  removeStagedAddFolder: (path: string) => void;
  clearStagedAddFolders: () => void;
  setPendingFolderDrop: (drop: PendingFolderDrop | null) => void;
  setPendingConflict: (batch: PendingConflictBatch | null) => void;
  setPendingExtractPassword: (req: PendingExtractPassword | null) => void;
  executeResolvedConflict: (
    batch: PendingConflictBatch,
    resolutions: Record<string, ConflictResolutionChoice>,
  ) => Promise<number>;
  setNativeDropTargetPath: (
    path: string | null,
    zone?: "pin" | "tree" | "grid" | null,
  ) => void;
  setNativeDropTargetTabId: (tabId: string | null) => void;
  setNativePinDropOver: (active: boolean) => void;
  setFolderDrag: (drag: FolderDragState | null) => void;
  setScanProgress: (progress: ScanProgress | null) => void;

  copyPaths: (paths: string[]) => Promise<void>;
  cutSelectedPaths: (paths: string[]) => Promise<void>;
  pasteInto: (targetDir?: string) => Promise<number | null>;
  toggleFavoritePaths: (paths: string[], nextFav: boolean) => Promise<void>;
  renamePath: (oldPath: string, newName: string) => Promise<void>;
  renameBatch: (paths: string[], baseName: string) => Promise<number>;
  createFolderIn: (parentDir: string, name: string) => Promise<void>;
  deletePaths: (paths: string[], permanent: boolean) => Promise<void>;
  syncUndoState: () => Promise<void>;
  undoAction: () => Promise<UndoRedoOutcome | null>;
  redoAction: () => Promise<UndoRedoOutcome | null>;
  extractArchivePaths: (
    paths: string[],
    intoSubfolder: boolean,
    password?: string,
  ) => Promise<boolean>;
  moveOrCopyPaths: (
    sourcePaths: string[],
    targetDir: string,
    isMove: boolean,
  ) => Promise<boolean>;
}

let toastTimer: number | undefined;
let querySeq = 0;
let looseSeq = 0;

function isWithinPath(target: string, root: string): boolean {
  const t = target.trim().replace(/[\\/]+$/, "").toLowerCase();
  const r = root.trim().replace(/[\\/]+$/, "").toLowerCase();
  if (!t || !r) return false;
  return t === r || t.startsWith(`${r}\\`);
}

export const useGalleryStore = create<GalleryState>((set, get) => ({
  appVersion: "1.1.0",
  folders: [],
  folderChildren: {},
  items: [],
  subfolders: [],
  archives: [],
  availableExtensions: [],
  totalCount: 0,
  loading: false,
  scanning: false,
  scanProgress: null,

  selectedPaths: new Set(),
  anchorIndex: null,
  anchorPath: null,
  focusPath: null,
  tabSelections: {},
  cutPaths: new Set(),

  lightboxIndex: null,
  quickLookIndex: null,
  looseFileMode: false,
  tempFolderRoot: null,
  contextMenu: null,
  renameTarget: null,
  newFolderParent: null,
  confirmDelete: null,
  folderPicker: null,
  addFolderModalOpen: false,
  addFolderModalSource: "sidebar",
  addFolderModalTab: "this_pc",
  addFolderDragHover: false,
  stagedAddFolders: [],
  pendingFolderDrop: null,
  pendingConflict: null,
  pendingExtractPassword: null,
  nativeDropTargetPath: null,
  nativeDropTargetZone: null,
  nativeDropTargetTabId: null,
  nativePinDropOver: false,
  folderDrag: null,
  toast: null,
  undoState: {
    canUndo: false,
    undoKind: null,
    canRedo: false,
    redoKind: null,
  },
  undoBusy: false,

  showToast: (text, tone = "info") => {
    const id = Date.now();
    set({ toast: { id, text, tone } });
    if (toastTimer) window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null });
    }, 3200);
  },

  loadAppVersion: async () => {
    try {
      const info = await getAppInfo();
      if (info.appVersion) set({ appVersion: info.appVersion });
    } catch {
      // keep fallback version
    }
  },

  refreshFolders: async () => {
    const folders = await listWatchedFolders();
    const app = useAppStore.getState();

    // Verify persisted activeFolderPath still belongs to a watched folder or active tab's temp folder
    if (app.activeNav === "folder" && app.activeFolderPath) {
      const activeTab = app.tabs.find((t) => t.id === app.activeTabId);
      const tempRoot = activeTab?.tempFolderRoot ?? get().tempFolderRoot;
      const inTemp = !!tempRoot && isWithinPath(app.activeFolderPath, tempRoot);
      const stillValid =
        inTemp ||
        folders.some((f) => isWithinPath(app.activeFolderPath!, f.path));
      if (!stillValid) {
        app.setActiveView("all", null, null);
      }
    }

    // Refresh any currently expanded tree nodes (persisted in appStore)
    const expanded = app.sidebarExpandedFolders;
    const nextChildren: Record<string, SubfolderNode[]> = { ...get().folderChildren };
    await Promise.all(
      Object.entries(expanded)
        .filter(([, isOpen]) => isOpen)
        .map(async ([path]) => {
          try {
            nextChildren[path] = await listFolderChildren(path);
          } catch {
            // ignore inaccessible folder
          }
        }),
    );

    set({ folders, folderChildren: nextChildren });
  },

  refreshQuery: async (opts) => {
    if (get().looseFileMode) return;
    const mySeq = ++querySeq;
    const app = useAppStore.getState();
    const { folders } = get();
    const activeTab = app.tabs.find((t) => t.id === app.activeTabId);
    const tempFolderRoot = activeTab?.tempFolderRoot ?? null;
    const isWatchedFolder =
      app.activeNav === "folder" &&
      !!app.activeFolderPath &&
      folders.some((f) => isWithinPath(app.activeFolderPath!, f.path));
    const isTempFolder =
      app.activeNav === "folder" &&
      !!app.activeFolderPath &&
      !!tempFolderRoot &&
      isWithinPath(app.activeFolderPath, tempFolderRoot) &&
      !isWatchedFolder;

    if (get().tempFolderRoot !== (isTempFolder ? tempFolderRoot : null)) {
      set({ tempFolderRoot: isTempFolder ? tempFolderRoot : null });
    }

    if (!opts?.silent) {
      set({ loading: true });
    }
    try {
      const queryPayload = {
        view: app.activeNav,
        folderPath: app.activeFolderPath,
        recursive: app.recursiveFolderView,
        search: app.searchQuery,
        datePresets: app.datePresets,
        dateAxis: app.dateAxis,
        mediaTypes: app.mediaTypes,
        extensions: app.extensions,
        sizeBuckets: app.sizeBuckets,
        favoritesOnly: app.favoritesOnly,
        sortField: app.sortField,
        sortDir: app.sortDirection,
      };
      const result = isTempFolder
        ? await queryTempFolder(queryPayload)
        : await queryMedia(queryPayload);

      // Discard stale responses or avoid overwriting Open With loose-file Lightbox items
      if (mySeq !== querySeq) {
        return;
      }
      if (get().looseFileMode) {
        set({ loading: false });
        return;
      }

      // Prune selection only when items are actually selected (avoid allocating 25k+ Sets otherwise)
      const prevSel = get().selectedPaths;
      const prevAnchor = get().anchorPath;
      const prevFocus = get().focusPath;
      const prevAnchorIndex = get().anchorIndex;
      let nextSel = prevSel;
      let nextAnchor = prevAnchor;
      let nextFocus = prevFocus;
      let nextAnchorIndex = prevAnchorIndex;
      if (prevSel.size > 0 || prevAnchor !== null || prevFocus !== null) {
        const validPaths = new Set<string>();
        for (const it of result.items) validPaths.add(it.path);
        for (const a of result.archives ?? []) validPaths.add(a.path);
        for (const sf of result.subfolders ?? []) validPaths.add(sf.path);
        if (prevSel.size > 0) {
          nextSel = new Set<string>();
          for (const p of prevSel) {
            if (validPaths.has(p)) nextSel.add(p);
          }
        }
        nextAnchor = prevAnchor && validPaths.has(prevAnchor) ? prevAnchor : null;
        nextFocus = prevFocus && validPaths.has(prevFocus) ? prevFocus : null;
        if (nextSel.size === 0) {
          nextAnchor = null;
          nextFocus = null;
          nextAnchorIndex = null;
        }
      }

      // Clamp or close Lightbox & QuickLook if active item vanished
      let nextLightbox = get().lightboxIndex;
      if (nextLightbox !== null) {
        if (result.items.length === 0) {
          nextLightbox = null;
        } else if (nextLightbox >= result.items.length) {
          nextLightbox = result.items.length - 1;
        }
      }
      let nextQuickLook = get().quickLookIndex;
      if (nextQuickLook !== null) {
        if (result.items.length === 0) {
          nextQuickLook = null;
        } else if (nextQuickLook >= result.items.length) {
          nextQuickLook = result.items.length - 1;
        }
      }

      set({
        items: result.items,
        subfolders: result.subfolders,
        archives: result.archives ?? [],
        availableExtensions: result.availableExtensions,
        totalCount: result.totalCount,
        selectedPaths: nextSel,
        anchorPath: nextAnchor,
        focusPath: nextFocus,
        anchorIndex: nextAnchorIndex,
        lightboxIndex: nextLightbox,
        quickLookIndex: nextQuickLook,
        loading: false,
      });
    } catch (err) {
      if (mySeq === querySeq) {
        set({ loading: false });
        get().showToast(String(err), "error");
      }
    }
  },

  toggleFolderExpanded: async (folderPath) => {
    const app = useAppStore.getState();
    const isOpen = !!app.sidebarExpandedFolders[folderPath];
    if (isOpen) {
      app.setSidebarFolderExpanded(folderPath, false);
      return;
    }
    const children = await listFolderChildren(folderPath);
    app.setSidebarFolderExpanded(folderPath, true);
    set((s) => ({
      folderChildren: { ...s.folderChildren, [folderPath]: children },
    }));
  },

  expandAllThisPcFolders: async () => {
    const folders = get().folders;
    if (folders.length === 0) return;
    useAppStore.getState().setSidebarThisPcOpen(true);

    const results = await Promise.all(
      folders.map(async (f) => {
        try {
          const children = await listFolderChildren(f.path);
          return [f.path, children] as const;
        } catch {
          return [f.path, [] as SubfolderNode[]] as const;
        }
      }),
    );

    const nextChildren: Record<string, SubfolderNode[]> = {
      ...get().folderChildren,
    };
    const nextExpanded: Record<string, boolean> = {
      ...useAppStore.getState().sidebarExpandedFolders,
    };
    for (const [path, children] of results) {
      nextChildren[path] = children;
      if (children.length > 0) {
        nextExpanded[path] = true;
      }
    }
    useAppStore.getState().setSidebarExpandedFolders(nextExpanded);
    set({ folderChildren: nextChildren });
  },

  collapseAllThisPcFolders: () => {
    useAppStore.getState().setSidebarExpandedFolders({});
  },

  addFolders: async (paths) => {
    if (paths.length === 0) return;
    set({ scanning: true });
    try {
      const folders = await addWatchedFolders(paths);
      set({ folders, scanning: false });
      await get().refreshQuery();
    } catch (err) {
      set({ scanning: false });
      get().showToast(String(err), "error");
    }
  },

  removeFolder: async (id) => {
    const app = useAppStore.getState();
    const removed = get().folders.find((f) => f.id === id);
    const folders = await removeWatchedFolder(id);
    if (
      removed &&
      app.activeNav === "folder" &&
      app.activeFolderPath &&
      app.activeFolderPath.toLowerCase().startsWith(removed.path.toLowerCase())
    ) {
      app.setActiveView("all", null, null);
    }
    set({ folders });
    await get().refreshQuery();
  },

  reorderThisPcFolders: async (sourcePath, targetPath, position = "before") => {
    const srcKey = sourcePath.toLowerCase();
    const dstKey = targetPath.toLowerCase();
    if (srcKey === dstKey) return;

    const app = useAppStore.getState();
    const { subfolders, folders } = get();
    const onThisPc = app.activeNav === "this_pc" && subfolders.length > 0;

    let orderedPaths: string[] = [];
    let nextSubfolders = subfolders;

    if (onThisPc) {
      const fromIdx = subfolders.findIndex((s) => s.path.toLowerCase() === srcKey);
      if (fromIdx < 0) return;

      nextSubfolders = subfolders.slice();
      const [moved] = nextSubfolders.splice(fromIdx, 1);
      const targetIdx = nextSubfolders.findIndex(
        (s) => s.path.toLowerCase() === dstKey,
      );
      if (targetIdx < 0) return;
      const insertIdx = position === "after" ? targetIdx + 1 : targetIdx;
      nextSubfolders.splice(insertIdx, 0, moved);

      orderedPaths = nextSubfolders.map((s) => s.path);
      const seen = new Set(orderedPaths.map((p) => p.toLowerCase()));
      for (const f of folders) {
        const k = f.path.toLowerCase();
        if (!seen.has(k)) {
          seen.add(k);
          orderedPaths.push(f.path);
        }
      }
    } else {
      const fromIdx = folders.findIndex((f) => f.path.toLowerCase() === srcKey);
      if (fromIdx < 0) return;
      const reordered = folders.slice();
      const [moved] = reordered.splice(fromIdx, 1);
      const targetIdx = reordered.findIndex(
        (f) => f.path.toLowerCase() === dstKey,
      );
      if (targetIdx < 0) return;
      const insertIdx = position === "after" ? targetIdx + 1 : targetIdx;
      reordered.splice(insertIdx, 0, moved);
      orderedPaths = reordered.map((f) => f.path);
    }

    const folderByKey = new Map(folders.map((f) => [f.path.toLowerCase(), f]));
    const nextFolders: WatchedFolder[] = [];
    for (const p of orderedPaths) {
      const found = folderByKey.get(p.toLowerCase());
      if (found) nextFolders.push(found);
    }

    // Optimistically sync both This PC grid and Sidebar immediately
    set(onThisPc ? { subfolders: nextSubfolders, folders: nextFolders } : { folders: nextFolders });

    try {
      const saved = await reorderWatchedFolders(orderedPaths);
      if (saved.length > 0) {
        set({ folders: saved });
      }
      useAppStore.getState().setViewSortField("this_pc", null, "freeform");
    } catch (err) {
      get().showToast(String(err), "error");
    }
  },

  swapThisPcFoldersLocal: (fromIndex, toIndex) => {
    const { folders, subfolders } = get();
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= folders.length ||
      toIndex >= folders.length
    ) {
      return;
    }
    const nextFolders = folders.slice();
    const [moved] = nextFolders.splice(fromIndex, 1);
    nextFolders.splice(toIndex, 0, moved);

    const app = useAppStore.getState();
    const onThisPc = app.activeNav === "this_pc" && subfolders.length > 0;
    if (onThisPc) {
      const subByKey = new Map(subfolders.map((s) => [s.path.toLowerCase(), s]));
      const nextSubfolders: SubfolderNode[] = [];
      for (const f of nextFolders) {
        const match = subByKey.get(f.path.toLowerCase());
        if (match) nextSubfolders.push(match);
      }
      set({ folders: nextFolders, subfolders: nextSubfolders });
    } else {
      set({ folders: nextFolders });
    }
  },

  commitThisPcFolderOrder: async () => {
    const orderedPaths = get().folders.map((f) => f.path);
    if (orderedPaths.length === 0) return;
    try {
      const saved = await reorderWatchedFolders(orderedPaths);
      if (saved.length > 0) {
        set({ folders: saved });
      }
      useAppStore.getState().setViewSortField("this_pc", null, "freeform");
    } catch (err) {
      get().showToast(String(err), "error");
    }
  },

  rescanAll: async () => {
    set({ scanning: true });
    try {
      await rescanFolders();
      await get().refreshFolders();
      await get().refreshQuery();
    } finally {
      set({ scanning: false });
    }
  },

  selectSingle: (path, index) => {
    set({
      selectedPaths: new Set([path]),
      anchorIndex: index >= 0 ? index : null,
      anchorPath: path,
      focusPath: path,
    });
  },

  toggleSelect: (path, index) => {
    const next = new Set(get().selectedPaths);
    if (next.has(path)) {
      next.delete(path);
    } else {
      next.add(path);
    }
    set({
      selectedPaths: next,
      anchorIndex: index >= 0 ? index : get().anchorIndex,
      anchorPath: path,
      focusPath: path,
    });
  },

  selectRangeToPath: (targetPath, additive = false, customOrder) => {
    const { archives, subfolders, items, anchorPath, selectedPaths } = get();
    let ordered: string[];
    if (customOrder && customOrder.length > 0) {
      ordered = customOrder;
    } else {
      const totalLen = archives.length + subfolders.length + items.length;
      ordered = new Array(totalLen);
      let pos = 0;
      for (let i = 0; i < archives.length; i++) ordered[pos++] = archives[i].path;
      for (let i = 0; i < subfolders.length; i++) ordered[pos++] = subfolders[i].path;
      for (let i = 0; i < items.length; i++) ordered[pos++] = items[i].path;
    }

    const res = computeRangeSelection(
      ordered,
      anchorPath,
      targetPath,
      selectedPaths,
      additive,
    );
    if (!res) return;
    set(res);
  },

  toggleGroupSelection: (paths) => {
    if (paths.length === 0) return;
    const prev = get().selectedPaths;
    const allSelected = paths.every((p) => prev.has(p));
    const next = new Set(prev);
    if (allSelected) {
      for (const p of paths) next.delete(p);
    } else {
      for (const p of paths) next.add(p);
    }
    set({ selectedPaths: next });
  },

  setSelectionSet: (paths, anchor) => {
    set((s) => {
      let firstPath: string | null = null;
      let lastPath: string | null = null;
      for (const p of paths) {
        if (!firstPath) firstPath = p;
        lastPath = p;
      }
      const nextAnchorPath =
        s.anchorPath && paths.has(s.anchorPath) ? s.anchorPath : firstPath;
      const nextFocusPath =
        s.focusPath && paths.has(s.focusPath) ? s.focusPath : lastPath;
      return {
        selectedPaths: paths,
        anchorIndex: anchor !== undefined ? anchor : s.anchorIndex,
        anchorPath: nextAnchorPath,
        focusPath: nextFocusPath,
      };
    });
  },

  selectAll: () => {
    const { archives, subfolders, items } = get();
    const isThisPc = useAppStore.getState().activeNav === "this_pc";
    const all = new Set<string>();
    let firstPath: string | null = null;
    let lastPath: string | null = null;
    for (let i = 0; i < archives.length; i++) {
      if (!firstPath) firstPath = archives[i].path;
      lastPath = archives[i].path;
      all.add(archives[i].path);
    }
    if (!isThisPc) {
      for (let i = 0; i < subfolders.length; i++) {
        if (!firstPath) firstPath = subfolders[i].path;
        lastPath = subfolders[i].path;
        all.add(subfolders[i].path);
      }
    }
    for (let i = 0; i < items.length; i++) {
      if (!firstPath) firstPath = items[i].path;
      lastPath = items[i].path;
      all.add(items[i].path);
    }
    set({
      selectedPaths: all,
      anchorIndex: items.length > 0 ? 0 : null,
      anchorPath: firstPath,
      focusPath: lastPath,
    });
  },

  clearSelection: () => {
    set({
      selectedPaths: new Set(),
      anchorIndex: null,
      anchorPath: null,
      focusPath: null,
    });
  },

  switchTabSelection: (fromTabId: string, toTabId: string) => {
    if (fromTabId === toTabId) return;
    const {
      selectedPaths,
      anchorPath,
      focusPath,
      anchorIndex,
      tabSelections,
    } = get();
    const aliveIds = new Set(useAppStore.getState().tabs.map((tb) => tb.id));
    const nextTabSelections: typeof tabSelections = {};
    for (const [id, entry] of Object.entries(tabSelections)) {
      if (aliveIds.has(id)) {
        nextTabSelections[id] = entry;
      }
    }
    if (aliveIds.has(fromTabId)) {
      nextTabSelections[fromTabId] = {
        paths: [...selectedPaths],
        anchorPath,
        focusPath,
        anchorIndex,
      };
    }
    const target = nextTabSelections[toTabId];
    set({
      tabSelections: nextTabSelections,
      selectedPaths: new Set(target?.paths ?? []),
      anchorPath: target?.anchorPath ?? null,
      focusPath: target?.focusPath ?? null,
      anchorIndex: target?.anchorIndex ?? null,
    });
  },

  setLightboxIndex: (lightboxIndex) => {
    const wasLoose = get().looseFileMode;
    if (lightboxIndex === null && wasLoose) {
      if (isTauriEnv()) {
        void getCurrentWindow().close();
        return;
      }
      set({ lightboxIndex: null, looseFileMode: false });
      void get().refreshQuery();
    } else {
      set({
        lightboxIndex,
        ...(lightboxIndex !== null ? { quickLookIndex: null } : {}),
      });
    }
  },
  setQuickLookIndex: (quickLookIndex) => set({ quickLookIndex }),
  openLooseFile: async (filePath) => {
    await get().openLooseFiles([filePath]);
  },
  openLooseFiles: async (filePaths) => {
    const clean = filePaths.filter(Boolean);
    if (clean.length === 0) return;
    const mySeq = ++looseSeq;
    set({ looseFileMode: true });

    if (clean.length === 1) {
      const siblings = await listSiblingMedia(clean[0]);
      if (mySeq !== looseSeq) return;
      if (siblings.length === 0) {
        set({ looseFileMode: false });
        return;
      }
      const key = clean[0].toLowerCase();
      const idx = Math.max(
        0,
        siblings.findIndex((it) => it.path.toLowerCase() === key),
      );
      set({
        items: siblings,
        lightboxIndex: idx,
        looseFileMode: true,
        loading: false,
      });
      return;
    }

    const specific = await listSpecificMedia(clean);
    if (mySeq !== looseSeq) return;
    if (specific.length === 0) {
      set({ looseFileMode: false });
      return;
    }
    set({
      items: specific,
      lightboxIndex: 0,
      looseFileMode: true,
      loading: false,
    });
  },
  openTempFolder: (folderPath) => {
    set({ tempFolderRoot: folderPath });
    const app = useAppStore.getState();
    app.setActiveView("folder", null, folderPath);
    app.setActiveTabTempRoot(folderPath);
  },
  openTempFolderInNewTab: (folderPath) => {
    set({ tempFolderRoot: folderPath });
    useAppStore.getState().openNewTab("folder", null, folderPath, folderPath, true);
  },
  clearTempFolder: () => {
    set({ tempFolderRoot: null });
    useAppStore.getState().setActiveTabTempRoot(null);
  },
  setContextMenu: (contextMenu) => set({ contextMenu }),
  setRenameTarget: (renameTarget) => set({ renameTarget }),
  setNewFolderParent: (newFolderParent) => set({ newFolderParent }),
  setConfirmDelete: (confirmDelete) => set({ confirmDelete }),
  setFolderPicker: (folderPicker) => set({ folderPicker }),
  setAddFolderModalOpen: (addFolderModalOpen, source) =>
    set((s) => ({
      addFolderModalOpen,
      addFolderModalSource: addFolderModalOpen
        ? (source ?? "sidebar")
        : s.addFolderModalSource,
      addFolderDragHover: false,
      ...(addFolderModalOpen
        ? {}
        : { stagedAddFolders: [], addFolderModalTab: "this_pc" as const }),
    })),
  setAddFolderModalTab: (addFolderModalTab) => set({ addFolderModalTab }),
  setAddFolderDragHover: (addFolderDragHover) => set({ addFolderDragHover }),
  appendStagedAddFolders: (paths) =>
    set((s) => {
      const existing = new Set([
        ...s.folders.map((f) => f.path.toLowerCase()),
        ...s.stagedAddFolders.map((p) => p.toLowerCase()),
      ]);
      const next = [...s.stagedAddFolders];
      for (const raw of paths) {
        const clean = raw.trim();
        if (!clean) continue;
        const key = clean.toLowerCase();
        if (!existing.has(key)) {
          existing.add(key);
          next.push(clean);
        }
      }
      return { stagedAddFolders: next };
    }),
  removeStagedAddFolder: (path) =>
    set((s) => ({
      stagedAddFolders: s.stagedAddFolders.filter(
        (p) => p.toLowerCase() !== path.toLowerCase(),
      ),
    })),
  clearStagedAddFolders: () => set({ stagedAddFolders: [] }),
  setPendingFolderDrop: (pendingFolderDrop) => set({ pendingFolderDrop }),
  setPendingConflict: (pendingConflict) => {
    const prev = get().pendingConflict;
    if (prev && prev !== pendingConflict) {
      if (prev.kind === "web_drop" && prev.sourcePaths.length > 0) {
        void fileCleanupStaged(prev.sourcePaths);
      } else if (prev.kind === "extract" && prev.stageDir) {
        void fileCleanupStaged([prev.stageDir]);
      }
    }
    set({ pendingConflict });
  },
  setPendingExtractPassword: (pendingExtractPassword) =>
    set({ pendingExtractPassword }),
  executeResolvedConflict: async (batch, resolutions) => {
    set({ pendingConflict: null });
    if (batch.kind === "extract" && batch.stageDir) {
      const moved = await fileCommitExtractStage(
        batch.stageDir,
        batch.targetDir,
        resolutions,
      );
      await get().refreshFolders();
      await get().refreshQuery({ silent: true });
      if (batch.remainingArchives && batch.remainingArchives.length > 0) {
        await get().extractArchivePaths(
          batch.remainingArchives,
          false,
          batch.extractPassword ?? undefined,
        );
      }
      return moved;
    }
    if (batch.kind === "paste") {
      const res = await clipboardPaste(batch.targetDir, resolutions);
      if (res.isCut) {
        set({ cutPaths: new Set() });
      }
      await get().refreshFolders();
      await get().refreshQuery();
      void get().syncUndoState();
      return res.pastedPaths.length;
    }
    try {
      const moved = await fileMoveOrCopy(
        batch.sourcePaths,
        batch.targetDir,
        batch.isMove,
        resolutions,
      );
      if (batch.isMove && batch.kind !== "web_drop") {
        set({ cutPaths: new Set() });
      }
      await get().refreshFolders();
      await get().refreshQuery();
      void get().syncUndoState();
      return moved.length;
    } finally {
      if (batch.kind === "web_drop") {
        void fileCleanupStaged(batch.sourcePaths);
      }
    }
  },
  setNativeDropTargetPath: (nativeDropTargetPath, zone) =>
    set({
      nativeDropTargetPath,
      nativeDropTargetZone: nativeDropTargetPath ? (zone ?? null) : null,
    }),
  setNativeDropTargetTabId: (nativeDropTargetTabId) =>
    set({ nativeDropTargetTabId }),
  setNativePinDropOver: (nativePinDropOver) => set({ nativePinDropOver }),
  setFolderDrag: (folderDrag) => set({ folderDrag }),
  setScanProgress: (scanProgress) => set({ scanProgress }),

  copyPaths: async (paths) => {
    if (paths.length === 0) return;
    await clipboardCopy(paths);
    set({ cutPaths: new Set() });
  },

  cutSelectedPaths: async (paths) => {
    if (paths.length === 0) return;
    await clipboardCut(paths);
    set({ cutPaths: new Set(paths) });
  },

  pasteInto: async (targetDir) => {
    const hasFiles = await clipboardHasFiles();
    if (!hasFiles) return null;

    const app = useAppStore.getState();
    const resolvedTarget =
      targetDir ?? (app.activeNav === "folder" ? app.activeFolderPath : null);

    if (!resolvedTarget) {
      set({ folderPicker: { mode: "paste" } });
      return null;
    }

    const conflicts = await clipboardCheckPasteConflicts(resolvedTarget);
    if (conflicts.length > 0) {
      set({
        pendingConflict: {
          kind: "paste",
          sourcePaths: [],
          targetDir: resolvedTarget,
          isMove: false,
          conflicts,
        },
      });
      return null;
    }

    const res = await clipboardPaste(resolvedTarget);
    if (res.isCut) {
      set({ cutPaths: new Set() });
    }
    await get().refreshFolders();
    await get().refreshQuery();
    void get().syncUndoState();
    return res.pastedPaths.length;
  },

  toggleFavoritePaths: async (paths, nextFav) => {
    if (paths.length === 0) return;
    const keySet = new Set(paths.map((p) => p.toLowerCase()));
    set((s) => ({
      items: s.items.map((it) =>
        keySet.has(it.path.toLowerCase()) ? { ...it, isFavorite: nextFav } : it,
      ),
      subfolders: s.subfolders.map((sf) =>
        keySet.has(sf.path.toLowerCase()) ? { ...sf, isFavorite: nextFav } : sf,
      ),
      archives: s.archives.map((arc) =>
        keySet.has(arc.path.toLowerCase())
          ? { ...arc, isFavorite: nextFav }
          : arc,
      ),
    }));
    await toggleFavorite(paths, nextFav);
    if (!get().looseFileMode) {
      await get().refreshQuery();
    }
  },

  renamePath: async (oldPath, newName) => {
    const newPath = await fileRename(oldPath, newName);
    const oldKey = oldPath.toLowerCase();
    if (get().looseFileMode) {
      const newKey = newPath.toLowerCase();
      const renamedName = newPath.split(/[\\/]/).pop() || newName;
      set((s) => ({
        items: s.items.map((it) =>
          it.path.toLowerCase() === oldKey
            ? {
                ...it,
                id: `loose:${newKey}`,
                path: newPath,
                name: renamedName,
              }
            : it,
        ),
      }));
      return;
    }

    const prevState = get();
    const wasLightboxTarget =
      prevState.lightboxIndex !== null &&
      prevState.items[prevState.lightboxIndex]?.path.toLowerCase() === oldKey;
    const wasQuickLookTarget =
      prevState.quickLookIndex !== null &&
      prevState.items[prevState.quickLookIndex]?.path.toLowerCase() === oldKey;
    let wasSelected = false;
    for (const p of prevState.selectedPaths) {
      if (p.toLowerCase() === oldKey) {
        wasSelected = true;
        break;
      }
    }
    const wasAnchor = prevState.anchorPath?.toLowerCase() === oldKey;
    const wasFocus = prevState.focusPath?.toLowerCase() === oldKey;

    useAppStore.getState().updatePathAfterRename(oldPath, newPath);
    await get().refreshFolders();
    await get().refreshQuery();

    const newKey = newPath.toLowerCase();
    const after = get();
    const newItemIdx = after.items.findIndex(
      (it) => it.path.toLowerCase() === newKey,
    );
    const resolvedPath =
      after.items[newItemIdx]?.path ??
      after.subfolders.find((sf) => sf.path.toLowerCase() === newKey)?.path ??
      after.archives.find((a) => a.path.toLowerCase() === newKey)?.path ??
      null;

    const patch: Partial<GalleryState> = {};
    if (wasLightboxTarget && newItemIdx >= 0) {
      patch.lightboxIndex = newItemIdx;
    }
    if (wasQuickLookTarget && newItemIdx >= 0) {
      patch.quickLookIndex = newItemIdx;
    }
    if (wasSelected && resolvedPath) {
      const nextSel = new Set(after.selectedPaths);
      nextSel.add(resolvedPath);
      patch.selectedPaths = nextSel;
      if (wasAnchor) {
        patch.anchorPath = resolvedPath;
        patch.anchorIndex = newItemIdx >= 0 ? newItemIdx : null;
      }
      if (wasFocus) {
        patch.focusPath = resolvedPath;
      }
    }
    if (Object.keys(patch).length > 0) {
      set(patch);
    }
    void get().syncUndoState();
  },

  renameBatch: async (paths, baseName) => {
    const pairs = await fileRenameBatch(paths, baseName);
    const app = useAppStore.getState();
    for (const [oldP, newP] of pairs) {
      if (oldP !== newP) {
        app.updatePathAfterRename(oldP, newP);
      }
    }
    await get().refreshFolders();
    await get().refreshQuery({ silent: true });
    if (pairs.length > 0) {
      const after = get();
      const newKeys = new Set(pairs.map(([, newP]) => newP.toLowerCase()));
      const nextSel = new Set<string>();
      for (const it of after.items) {
        if (newKeys.has(it.path.toLowerCase())) nextSel.add(it.path);
      }
      for (const sf of after.subfolders) {
        if (newKeys.has(sf.path.toLowerCase())) nextSel.add(sf.path);
      }
      for (const a of after.archives) {
        if (newKeys.has(a.path.toLowerCase())) nextSel.add(a.path);
      }
      const firstNew = pairs[0][1];
      const firstIdx = after.items.findIndex(
        (it) => it.path.toLowerCase() === firstNew.toLowerCase(),
      );
      set({
        selectedPaths: nextSel,
        anchorPath: firstNew,
        focusPath: firstNew,
        anchorIndex: firstIdx >= 0 ? firstIdx : null,
      });
    }
    void get().syncUndoState();
    return pairs.length;
  },

  createFolderIn: async (parentDir, name) => {
    await fileCreateFolder(parentDir, name);
    await get().refreshFolders();
    await get().refreshQuery();
    void get().syncUndoState();
  },

  deletePaths: async (paths, permanent) => {
    if (paths.length === 0) return;
    await fileDelete(paths, permanent);
    const isDeleted = (candidate: string): boolean => {
      const lower = candidate.toLowerCase();
      if (deletedKeys.has(lower)) return true;
      for (const root of paths) {
        if (isWithinPath(candidate, root)) return true;
      }
      return false;
    };
    const deletedKeys = new Set(paths.map((p) => p.toLowerCase()));
    if (get().looseFileMode) {
      const remaining = get().items.filter(
        (it) => !deletedKeys.has(it.path.toLowerCase()),
      );
      const curIdx = get().lightboxIndex;
      const nextIdx =
        remaining.length === 0
          ? null
          : curIdx === null
            ? null
            : Math.min(curIdx, remaining.length - 1);
      set({
        items: remaining,
        lightboxIndex: nextIdx,
        looseFileMode: nextIdx !== null,
      });
      if (nextIdx === null) {
        if (isTauriEnv()) {
          void getCurrentWindow().close();
        } else {
          await get().refreshQuery();
        }
      }
      void get().syncUndoState();
      return;
    }

    // Optimistic single-commit prune so viewport anchor stays locked before silent DB resync
    const prev = get();
    const nextItems = prev.items.filter((it) => !isDeleted(it.path));
    const nextSubfolders = prev.subfolders.filter((sf) => !isDeleted(sf.path));
    const nextArchives = prev.archives.filter((a) => !isDeleted(a.path));
    const nextSelected = new Set<string>();
    for (const p of prev.selectedPaths) {
      if (!isDeleted(p)) nextSelected.add(p);
    }
    const nextCut = new Set<string>();
    for (const p of prev.cutPaths) {
      if (!isDeleted(p)) nextCut.add(p);
    }
    const nextAnchor =
      prev.anchorPath && !isDeleted(prev.anchorPath) ? prev.anchorPath : null;
    const nextFocus =
      prev.focusPath && !isDeleted(prev.focusPath) ? prev.focusPath : null;
    const nextLightbox =
      prev.lightboxIndex === null
        ? null
        : nextItems.length === 0
          ? null
          : Math.min(prev.lightboxIndex, nextItems.length - 1);
    const nextQuickLook =
      prev.quickLookIndex === null
        ? null
        : nextItems.length === 0
          ? null
          : Math.min(prev.quickLookIndex, nextItems.length - 1);
    const removedCount = prev.items.length - nextItems.length;

    set({
      items: nextItems,
      subfolders: nextSubfolders,
      archives: nextArchives,
      totalCount: Math.max(0, prev.totalCount - removedCount),
      selectedPaths: nextSelected,
      cutPaths: nextCut,
      anchorPath: nextSelected.size > 0 ? nextAnchor : null,
      focusPath: nextSelected.size > 0 ? nextFocus : null,
      anchorIndex: nextSelected.size > 0 ? prev.anchorIndex : null,
      lightboxIndex: nextLightbox,
      quickLookIndex: nextQuickLook,
    });

    await get().refreshFolders();
    await get().refreshQuery({ silent: true });
    void get().syncUndoState();
  },

  syncUndoState: async () => {
    try {
      const undoState = await getUndoState();
      set({ undoState });
    } catch {
      // Ignore if backend unavailable
    }
  },

  undoAction: async () => {
    if (get().undoBusy) return null;
    set({ undoBusy: true });
    try {
      const outcome = await undoLastAction();
      if (!outcome) {
        await get().syncUndoState();
        return null;
      }
      set({ undoState: outcome.state });
      const app = useAppStore.getState();
      for (const [oldP, newP] of outcome.renamedPairs) {
        if (oldP !== newP) {
          app.updatePathAfterRename(oldP, newP);
        }
      }
      if (get().looseFileMode && outcome.affectedPaths.length > 0) {
        await get().openLooseFiles([outcome.affectedPaths[0]]);
        return outcome;
      }
      await get().refreshFolders();
      await get().refreshQuery({ silent: true });
      if (get().lightboxIndex !== null && outcome.actionKind === "delete") {
        const restoredKeys = new Set(
          outcome.affectedPaths.map((p) => p.toLowerCase()),
        );
        const idx = get().items.findIndex((it) =>
          restoredKeys.has(it.path.toLowerCase()),
        );
        if (idx >= 0) {
          set({ lightboxIndex: idx });
        }
      }
      return outcome;
    } finally {
      set({ undoBusy: false });
    }
  },

  redoAction: async () => {
    if (get().undoBusy) return null;
    set({ undoBusy: true });
    try {
      const outcome = await redoLastAction();
      if (!outcome) {
        await get().syncUndoState();
        return null;
      }
      set({ undoState: outcome.state });
      const app = useAppStore.getState();
      for (const [oldP, newP] of outcome.renamedPairs) {
        if (oldP !== newP) {
          app.updatePathAfterRename(oldP, newP);
        }
      }
      if (get().looseFileMode && outcome.affectedPaths.length > 0) {
        await get().openLooseFiles([outcome.affectedPaths[0]]);
        return outcome;
      }
      await get().refreshFolders();
      await get().refreshQuery({ silent: true });
      return outcome;
    } finally {
      set({ undoBusy: false });
    }
  },

  extractArchivePaths: async (paths, intoSubfolder, password) => {
    if (paths.length === 0) return true;
    try {
      const res = await fileExtractArchives(paths, intoSubfolder, password);
      if (res.status === "conflict") {
        set({
          pendingExtractPassword: null,
          pendingConflict: {
            kind: "extract",
            sourcePaths: [],
            targetDir: res.targetDir,
            isMove: true,
            conflicts: res.conflicts,
            stageDir: res.stageDir,
            remainingArchives: res.remainingArchives,
            extractPassword: password ?? null,
            totalArchives: paths.length,
          },
        });
        return false;
      }
      set({ pendingExtractPassword: null });
      await get().refreshFolders();
      await get().refreshQuery({ silent: true });
      return true;
    } catch (err) {
      const msg = String(err);
      const marker = msg.includes("ARCHIVE_WRONG_PASSWORD::")
        ? "ARCHIVE_WRONG_PASSWORD::"
        : msg.includes("ARCHIVE_PASSWORD_REQUIRED::")
          ? "ARCHIVE_PASSWORD_REQUIRED::"
          : null;
      if (marker) {
        const failedPath = msg.split(marker)[1]?.trim() || paths[0];
        const idx = paths.findIndex(
          (p) => p.toLowerCase() === failedPath.toLowerCase(),
        );
        const remaining = idx >= 0 ? paths.slice(idx) : paths;
        const archiveName = failedPath.split(/[\\/]/).pop() || failedPath;
        await get().refreshFolders();
        await get().refreshQuery();
        set({
          pendingExtractPassword: {
            paths: remaining,
            intoSubfolder,
            archiveName,
            wrongPassword: marker === "ARCHIVE_WRONG_PASSWORD::",
          },
        });
        return false;
      }
      if (msg.includes("ARCHIVE_PASSWORD_UNSUPPORTED::")) {
        throw new Error("ARCHIVE_PASSWORD_UNSUPPORTED");
      }
      throw err;
    }
  },

  moveOrCopyPaths: async (sourcePaths, targetDir, isMove) => {
    if (sourcePaths.length === 0) return false;
    const conflicts = await fileCheckConflicts(sourcePaths, targetDir, isMove);
    if (conflicts.length > 0) {
      set({
        pendingConflict: {
          kind: "move_or_copy",
          sourcePaths,
          targetDir,
          isMove,
          conflicts,
        },
      });
      return false;
    }
    await fileMoveOrCopy(sourcePaths, targetDir, isMove);
    if (isMove) {
      set({ cutPaths: new Set() });
    }
    await get().refreshFolders();
    await get().refreshQuery();
    void get().syncUndoState();
    return true;
  },
}));
