import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Folder, FolderPlus, Pin } from "lucide-react";
import { ActionModals } from "@/features/dialogs/ActionModals";
import { AddFolderModal } from "@/features/dialogs/AddFolderModal";
import { FileConflictModal } from "@/features/dialogs/FileConflictModal";
import { FolderDropChoiceModal } from "@/features/dialogs/FolderDropChoiceModal";
import { ContextMenu } from "@/features/gallery/ContextMenu";
import { GalleryView } from "@/features/gallery/GalleryView";
import { LightboxModal } from "@/features/lightbox/LightboxModal";
import { QuickLookModal } from "@/features/lightbox/QuickLookModal";
import { SettingsModal } from "@/features/settings/SettingsModal";
import { Sidebar } from "@/features/sidebar/Sidebar";
import { TabBar } from "@/features/toolbar/TabBar";
import { Toolbar } from "@/features/toolbar/Toolbar";
import { ViewerApp } from "@/features/viewer/ViewerApp";
import { useExternalDragDrop } from "@/hooks/useExternalDragDrop";
import { useT } from "@/i18n";
import { orderSelectedEntries } from "@/lib/pathSelection";
import {
  isTauriEnv,
  type ScanProgress,
  takeLaunchTarget,
  winOpenDefaultApp,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

function FolderDragGhost() {
  const folderDrag = useGalleryStore((s) => s.folderDrag);
  if (!folderDrag) return null;
  const isPinTarget =
    folderDrag.hoverTarget?.kind === "pin-zone" ||
    folderDrag.hoverTarget?.kind === "pin-item" ||
    folderDrag.kind === "pin";

  return (
    <div
      style={{
        left: `${folderDrag.x + 14}px`,
        top: `${folderDrag.y + 14}px`,
      }}
      className="pointer-events-none fixed z-50 flex max-w-[240px] items-center gap-2 rounded-full border border-black/10 bg-neutral-900/90 px-3 py-1.5 text-xs font-medium text-white shadow-xl backdrop-blur dark:border-white/15"
    >
      {isPinTarget ? (
        <Pin className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      ) : (
        <Folder className="h-3.5 w-3.5 shrink-0 text-[#4DA3FF]" />
      )}
      <span className="truncate">{folderDrag.sourceName}</span>
    </div>
  );
}

const isViewerWindow =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("window") === "viewer";

function isModalOrViewerOpen(): boolean {
  const gState = useGalleryStore.getState();
  const aState = useAppStore.getState();
  return (
    gState.lightboxIndex !== null ||
    gState.quickLookIndex !== null ||
    aState.settingsOpen ||
    gState.addFolderModalOpen ||
    gState.renameTarget !== null ||
    gState.newFolderParent !== null ||
    gState.confirmDelete !== null ||
    gState.folderPicker !== null ||
    gState.pendingFolderDrop !== null ||
    gState.pendingConflict !== null ||
    gState.pendingExtractPassword !== null
  );
}

function MainApp() {
  const t = useT();
  const theme = useAppStore((s) => s.theme);
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);
  const recursiveFolderView = useAppStore((s) => s.recursiveFolderView);
  const searchQuery = useAppStore((s) => s.searchQuery);
  const datePresets = useAppStore((s) => s.datePresets);
  const dateAxis = useAppStore((s) => s.dateAxis);
  const mediaTypes = useAppStore((s) => s.mediaTypes);
  const extensions = useAppStore((s) => s.extensions);
  const sizeBuckets = useAppStore((s) => s.sizeBuckets);
  const favoritesOnly = useAppStore((s) => s.favoritesOnly);
  const sortField = useAppStore((s) => s.sortField);
  const sortDirection = useAppStore((s) => s.sortDirection);
  const goBack = useAppStore((s) => s.goBack);
  const goForward = useAppStore((s) => s.goForward);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const openNewTab = useAppStore((s) => s.openNewTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const cycleTab = useAppStore((s) => s.cycleTab);

  const loadAppVersion = useGalleryStore((s) => s.loadAppVersion);
  const refreshFolders = useGalleryStore((s) => s.refreshFolders);
  const refreshQuery = useGalleryStore((s) => s.refreshQuery);
  const setAddFolderModalOpen = useGalleryStore((s) => s.setAddFolderModalOpen);
  const rescanAll = useGalleryStore((s) => s.rescanAll);
  const selectAll = useGalleryStore((s) => s.selectAll);
  const clearSelection = useGalleryStore((s) => s.clearSelection);
  const copyPaths = useGalleryStore((s) => s.copyPaths);
  const cutSelectedPaths = useGalleryStore((s) => s.cutSelectedPaths);
  const pasteInto = useGalleryStore((s) => s.pasteInto);
  const syncUndoState = useGalleryStore((s) => s.syncUndoState);
  const undoAction = useGalleryStore((s) => s.undoAction);
  const redoAction = useGalleryStore((s) => s.redoAction);
  const setRenameTarget = useGalleryStore((s) => s.setRenameTarget);
  const setNewFolderParent = useGalleryStore((s) => s.setNewFolderParent);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const lightboxIndex = useGalleryStore((s) => s.lightboxIndex);
  const setLightboxIndex = useGalleryStore((s) => s.setLightboxIndex);
  const quickLookIndex = useGalleryStore((s) => s.quickLookIndex);
  const setQuickLookIndex = useGalleryStore((s) => s.setQuickLookIndex);
  const openLooseFile = useGalleryStore((s) => s.openLooseFile);
  const openTempFolder = useGalleryStore((s) => s.openTempFolder);
  const openTempFolderInNewTab = useGalleryStore((s) => s.openTempFolderInNewTab);
  const toast = useGalleryStore((s) => s.toast);
  const showToast = useGalleryStore((s) => s.showToast);
  const setScanProgress = useGalleryStore((s) => s.setScanProgress);

  const externalDragOver = useExternalDragDrop();
  const [debouncedSearch, setDebouncedSearch] = useState(searchQuery);
  const prevTabNavRef = useRef({ activeTabId, activeNav, activeFolderPath });
  const prevTabIdForSelRef = useRef(activeTabId);

  // Save/restore selected items independently per Tab
  useEffect(() => {
    if (prevTabIdForSelRef.current !== activeTabId) {
      useGalleryStore
        .getState()
        .switchTabSelection(prevTabIdForSelRef.current, activeTabId);
      prevTabIdForSelRef.current = activeTabId;
    }
  }, [activeTabId]);
  const refreshTimerRef = useRef<number | null>(null);
  const inFlightRefreshRef = useRef(false);
  const pendingRefreshRef = useRef(false);

  useEffect(() => {
    const prev = prevTabNavRef.current;
    const contextChanged =
      prev.activeTabId !== activeTabId ||
      prev.activeNav !== activeNav ||
      prev.activeFolderPath !== activeFolderPath;
    prevTabNavRef.current = { activeTabId, activeNav, activeFolderPath };
    if (contextChanged) {
      setDebouncedSearch(searchQuery);
      return;
    }
    const id = window.setTimeout(() => setDebouncedSearch(searchQuery), 150);
    return () => window.clearTimeout(id);
  }, [searchQuery, activeTabId, activeNav, activeFolderPath]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    if (isTauriEnv()) {
      void getCurrentWindow()
        .setTheme(theme === "dark" ? "dark" : "light")
        .catch(() => {});
    }
  }, [theme]);

  // Initial load & listen for Rust watcher/scanner events (throttled for smooth Phase 2 updates)
  useEffect(() => {
    void (async () => {
      void loadAppVersion();
      void syncUndoState();
      const target = await takeLaunchTarget();
      if (target?.kind === "file") {
        await openLooseFile(target.path);
        void refreshFolders();
      } else if (target?.kind === "folder") {
        openTempFolder(target.path);
        await refreshFolders();
        await refreshQuery();
      } else {
        await refreshFolders();
        await refreshQuery();
      }
    })();

    if (!isTauriEnv()) return;

    let unlistenLib: (() => void) | undefined;
    let unlistenProgress: (() => void) | undefined;
    let unlistenTempFolder: (() => void) | undefined;

    const scheduleLibraryRefresh = () => {
      if (refreshTimerRef.current) return;
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        if (inFlightRefreshRef.current) {
          pendingRefreshRef.current = true;
          return;
        }
        inFlightRefreshRef.current = true;
        void refreshFolders()
          .then(() => refreshQuery({ silent: true }))
          .finally(() => {
            inFlightRefreshRef.current = false;
            if (pendingRefreshRef.current) {
              pendingRefreshRef.current = false;
              scheduleLibraryRefresh();
            }
          });
      }, 400);
    };

    void listen("library-updated", scheduleLibraryRefresh).then((fn) => {
      unlistenLib = fn;
    });

    void listen<ScanProgress>("scan-progress", (event) => {
      setScanProgress(event.payload.active ? event.payload : null);
    }).then((fn) => {
      unlistenProgress = fn;
    });

    void listen<string>("open-temp-folder", (event) => {
      if (typeof event.payload === "string" && event.payload.length > 0) {
        openTempFolderInNewTab(event.payload);
        void refreshQuery();
      }
    }).then((fn) => {
      unlistenTempFolder = fn;
    });

    return () => {
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      unlistenLib?.();
      unlistenProgress?.();
      unlistenTempFolder?.();
    };
  }, [
    loadAppVersion,
    syncUndoState,
    openLooseFile,
    openTempFolder,
    openTempFolderInNewTab,
    refreshFolders,
    refreshQuery,
    setScanProgress,
  ]);

  // Re-query SQLite whenever active view, filters, or sort change
  useEffect(() => {
    void refreshQuery();
  }, [
    activeTabId,
    activeNav,
    activeFolderPath,
    recursiveFolderView,
    debouncedSearch,
    datePresets,
    dateAxis,
    mediaTypes,
    extensions,
    sizeBuckets,
    favoritesOnly,
    sortField,
    sortDirection,
    refreshQuery,
  ]);

  const handleAddFolderClick = useCallback(() => {
    if (!isTauriEnv()) return;
    setAddFolderModalOpen(true);
  }, [setAddFolderModalOpen]);

  // Global keyboard shortcuts (when Lightbox & modals are not active)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isModalOrViewerOpen()) {
        return;
      }

      if (
        e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "e"
      ) {
        e.preventDefault();
        const searchEl = document.getElementById(
          "gallery-search-input",
        ) as HTMLInputElement | null;
        searchEl?.focus();
        searchEl?.select();
        return;
      }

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

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        goBack();
        return;
      }
      if (e.altKey && e.key === "ArrowRight") {
        e.preventDefault();
        goForward();
        return;
      }
      if (e.altKey && e.key === "ArrowUp") {
        e.preventDefault();
        if (activeNav === "folder" && activeFolderPath) {
          const cur = activeFolderPath.replace(/[\\/]+$/, "");
          const curLower = cur.toLowerCase();
          const curFolders = useGalleryStore.getState().folders;
          const activeTab = useAppStore
            .getState()
            .tabs.find((tb) => tb.id === activeTabId);
          const tempRootLower = activeTab?.tempFolderRoot
            ?.replace(/[\\/]+$/, "")
            .toLowerCase();
          const isWatchedRoot = curFolders.some(
            (f) => f.path.replace(/[\\/]+$/, "").toLowerCase() === curLower,
          );
          if (isWatchedRoot) {
            useAppStore.getState().setActiveView("this_pc");
          } else if (tempRootLower && curLower === tempRootLower) {
            // Stay inside temporary root
          } else {
            const sep = Math.max(cur.lastIndexOf("\\"), cur.lastIndexOf("/"));
            if (sep > 0) {
              let parentPath = cur.slice(0, sep);
              if (/^[a-zA-Z]:$/.test(parentPath)) {
                parentPath = `${parentPath}\\`;
              }
              const parentNorm = parentPath.replace(/[\\/]+$/, "").toLowerCase();
              const matchedRoot = curFolders.find(
                (f) =>
                  f.path.replace(/[\\/]+$/, "").toLowerCase() === parentNorm,
              );
              useAppStore
                .getState()
                .setActiveView("folder", matchedRoot?.id ?? null, parentPath);
            }
          }
        }
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === "t") {
        e.preventDefault();
        openNewTab("this_pc");
        return;
      }
      if (e.ctrlKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        closeTab(activeTabId);
        return;
      }
      if (e.ctrlKey && e.key === "Tab") {
        e.preventDefault();
        cycleTab(e.shiftKey ? -1 : 1);
        return;
      }

      const { items, subfolders, archives, selectedPaths, anchorPath } =
        useGalleryStore.getState();
      const selectedArr = [...selectedPaths];

      if (
        (e.key === " " || e.code === "Space") &&
        !e.ctrlKey &&
        !e.altKey &&
        !e.metaKey
      ) {
        const preferred =
          (anchorPath && selectedPaths.has(anchorPath)
            ? items.findIndex((i) => i.path === anchorPath)
            : -1);
        const targetIdx =
          preferred >= 0
            ? preferred
            : items.findIndex((i) => selectedPaths.has(i.path));
        if (targetIdx >= 0) {
          e.preventDefault();
          setQuickLookIndex(targetIdx);
          return;
        }
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "c" && selectedArr.length > 0) {
        e.preventDefault();
        const text = selectedArr.map((p) => `"${p}"`).join("\r\n");
        void navigator.clipboard.writeText(text).then(() => {
          showToast(t.toasts.pathCopied);
        });
        return;
      }

      if (e.ctrlKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        selectAll();
      } else if (e.ctrlKey && e.key.toLowerCase() === "c" && selectedArr.length > 0) {
        e.preventDefault();
        void copyPaths(selectedArr).then(() =>
          showToast(t.toasts.copied.replace("{count}", String(selectedArr.length))),
        );
      } else if (e.ctrlKey && e.key.toLowerCase() === "x" && selectedArr.length > 0) {
        e.preventDefault();
        void cutSelectedPaths(selectedArr).then(() =>
          showToast(t.toasts.cut.replace("{count}", String(selectedArr.length))),
        );
      } else if (e.ctrlKey && e.key.toLowerCase() === "v") {
        e.preventDefault();
        void pasteInto().catch((err) => showToast(String(err), "error"));
      } else if (
        e.ctrlKey &&
        !e.altKey &&
        !e.shiftKey &&
        e.key.toLowerCase() === "z"
      ) {
        e.preventDefault();
        void undoAction()
          .then((outcome) => {
            if (!outcome) return;
            const actionLabel = t.actions.undoKinds[outcome.actionKind];
            showToast(
              t.toasts.undone
                .replace("{action}", actionLabel)
                .replace("{count}", String(outcome.count)),
            );
          })
          .catch((err) => showToast(String(err), "error"));
      } else if (
        (e.ctrlKey && !e.altKey && e.key.toLowerCase() === "y") ||
        (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === "z")
      ) {
        e.preventDefault();
        void redoAction()
          .then((outcome) => {
            if (!outcome) return;
            const actionLabel = t.actions.undoKinds[outcome.actionKind];
            showToast(
              t.toasts.redone
                .replace("{action}", actionLabel)
                .replace("{count}", String(outcome.count)),
            );
          })
          .catch((err) => showToast(String(err), "error"));
      } else if (
        e.ctrlKey &&
        e.shiftKey &&
        e.key.toLowerCase() === "n" &&
        activeNav === "folder" &&
        activeFolderPath
      ) {
        e.preventDefault();
        setNewFolderParent(activeFolderPath);
      } else if (e.key === "F2" && selectedArr.length >= 1) {
        e.preventDefault();
        const ordered = orderSelectedEntries(
          selectedPaths,
          archives,
          subfolders,
          items,
          activeNav !== "this_pc",
        );
        if (ordered.length === 1) {
          setRenameTarget({ path: ordered[0].path, currentName: ordered[0].name });
        } else if (ordered.length > 1 && activeNav !== "this_pc") {
          setRenameTarget({
            path: ordered[0].path,
            currentName: ordered[0].name,
            paths: ordered.map((x) => x.path),
          });
        }
      } else if (e.key === "F5") {
        e.preventDefault();
        void rescanAll().then(() => showToast(t.toasts.refreshed));
      } else if (e.key === "Delete" && selectedArr.length > 0) {
        e.preventDefault();
        if (activeNav === "this_pc") {
          const selectedSet = new Set(selectedArr.map((p) => p.toLowerCase()));
          const matched = useGalleryStore
            .getState()
            .folders.filter((f) => selectedSet.has(f.path.toLowerCase()));
          if (matched.length > 0) {
            setConfirmDelete({
              kind: "remove_roots",
              folderIds: matched.map((f) => f.id),
              names: matched.map((f) => f.name),
            });
          }
        } else {
          setConfirmDelete({
            kind: e.shiftKey ? "permanent" : "recycle",
            paths: selectedArr,
          });
        }
      } else if (e.key === "Enter" && selectedArr.length > 0) {
        e.preventDefault();
        const primary =
          anchorPath && selectedPaths.has(anchorPath)
            ? anchorPath
            : selectedArr[0];
        const idx = items.findIndex((i) => i.path === primary);
        if (idx >= 0) {
          setLightboxIndex(idx);
        } else {
          const sub = subfolders.find((s) => s.path === primary);
          if (sub) {
            const matchingRoot = useGalleryStore
              .getState()
              .folders.find(
                (f) => f.path.toLowerCase() === sub.path.toLowerCase(),
              );
            useAppStore
              .getState()
              .setActiveView("folder", matchingRoot?.id ?? null, sub.path);
          } else {
            const zip = archives.find((a) => a.path === primary);
            if (zip) {
              void winOpenDefaultApp(zip.path);
            }
          }
        }
      } else if (e.key === "Escape") {
        clearSelection();
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (isModalOrViewerOpen()) return;
      if (e.button === 3) {
        e.preventDefault();
        goBack();
      } else if (e.button === 4) {
        e.preventDefault();
        goForward();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [
    lightboxIndex,
    quickLookIndex,
    activeNav,
    activeFolderPath,
    activeTabId,
    goBack,
    goForward,
    openNewTab,
    closeTab,
    cycleTab,
    selectAll,
    clearSelection,
    copyPaths,
    cutSelectedPaths,
    pasteInto,
    undoAction,
    redoAction,
    setRenameTarget,
    setNewFolderParent,
    setConfirmDelete,
    setLightboxIndex,
    setQuickLookIndex,
    rescanAll,
    showToast,
    t,
  ]);

  return (
    <div className="relative flex h-screen w-screen overflow-hidden bg-white text-neutral-900 dark:bg-[#202020] dark:text-neutral-100">
      <Sidebar onAddFolderClick={() => void handleAddFolderClick()} />

      <div className="flex min-w-0 flex-1 flex-col">
        <TabBar />
        <Toolbar />
        <GalleryView onAddFolderClick={() => void handleAddFolderClick()} />
      </div>

      <ContextMenu />
      <ActionModals />
      <AddFolderModal />
      <FolderDropChoiceModal />
      <FileConflictModal />
      <SettingsModal />
      <QuickLookModal />
      <LightboxModal />
      <FolderDragGhost />

      {/* External Folder Drop Overlay */}
      {externalDragOver && (
        <div className="pointer-events-none fixed inset-0 z-50 flex items-center justify-center bg-blue-600/20 backdrop-blur-xs">
          <div className="flex flex-col items-center gap-3 rounded-3xl border-2 border-dashed border-blue-400 bg-neutral-900/90 px-10 py-8 text-white shadow-2xl">
            <FolderPlus className="h-10 w-10 text-blue-400" />
            <p className="text-base font-medium">{t.gallery.dropFoldersOverlay}</p>
          </div>
        </div>
      )}

      {/* Toast Banner */}
      {toast && (
        <div
          className={`pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur ${
            toast.tone === "error" ? "bg-rose-600/95" : "bg-neutral-900/90 dark:bg-neutral-800/95"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}

export function App() {
  // Suppress WebView2's built-in browser shortcuts across every modal, Lightbox, Quickpeek, and Viewer window
  useEffect(() => {
    const blockedCtrlKeys = new Set([
      "f",
      "g",
      "r",
      "p",
      "s",
      "u",
      "j",
      "h",
      "+",
      "=",
      "-",
      "_",
      "0",
    ]);
    const onBlockBrowserShortcuts = (e: KeyboardEvent) => {
      const key = e.key.toLowerCase();
      const hasCtrl = (e.ctrlKey || e.metaKey) && !e.altKey;
      const isCtrlBlocked =
        hasCtrl &&
        (blockedCtrlKeys.has(key) ||
          e.code === "NumpadAdd" ||
          e.code === "NumpadSubtract" ||
          e.code === "Numpad0");
      const isF3 = !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "F3";
      const isF5 = !e.ctrlKey && !e.metaKey && !e.altKey && e.key === "F5";

      if (!isCtrlBlocked && !isF3 && !isF5) return;

      const modalOrViewerOpen = isModalOrViewerOpen();

      e.preventDefault();
      if (!isF5 || isViewerWindow || modalOrViewerOpen) {
        e.stopPropagation();
      }

      if (!isViewerWindow && !e.shiftKey && hasCtrl && key === "f" && !modalOrViewerOpen) {
        const searchEl = document.getElementById(
          "gallery-search-input",
        ) as HTMLInputElement | null;
        searchEl?.focus();
        searchEl?.select();
      }
    };
    const onSelectStart = (e: Event) => {
      const rawTarget = e.target;
      const el =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (el?.closest('input, textarea, [contenteditable="true"], .select-text')) {
        return;
      }
      e.preventDefault();
    };
    const onContextMenu = (e: MouseEvent) => {
      const rawTarget = e.target;
      const el =
        rawTarget instanceof Element
          ? rawTarget
          : rawTarget instanceof Node
            ? rawTarget.parentElement
            : null;
      if (el?.closest('input, textarea, [contenteditable="true"]')) {
        return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onBlockBrowserShortcuts, { capture: true });
    window.addEventListener("selectstart", onSelectStart);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("keydown", onBlockBrowserShortcuts, { capture: true });
      window.removeEventListener("selectstart", onSelectStart);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  return isViewerWindow ? <ViewerApp /> : <MainApp />;
}

export default App;
