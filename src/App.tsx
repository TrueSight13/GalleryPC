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
import { useT } from "@/i18n";
import {
  fileDownloadUrlToFolder,
  fileSaveBytesToFolder,
  filterExistingDirs,
  getViewerFiles,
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

function ViewerApp() {
  const theme = useAppStore((s) => s.theme);
  const openLooseFiles = useGalleryStore((s) => s.openLooseFiles);
  const toast = useGalleryStore((s) => s.toast);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    if (isTauriEnv()) {
      void getCurrentWindow()
        .setTheme(theme === "dark" ? "dark" : "light")
        .catch(() => {});
    }
  }, [theme]);

  useEffect(() => {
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
    window.addEventListener("selectstart", onSelectStart);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("selectstart", onSelectStart);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  useEffect(() => {
    void (async () => {
      const initial = await getViewerFiles();
      if (initial.length > 0) {
        await openLooseFiles(initial);
      }
    })();

    if (!isTauriEnv()) return;

    let unlistenViewer: (() => void) | undefined;
    void listen<string[]>("viewer-open-files", (event) => {
      if (Array.isArray(event.payload) && event.payload.length > 0) {
        void openLooseFiles(event.payload);
      }
    }).then((fn) => {
      unlistenViewer = fn;
    });

    return () => {
      unlistenViewer?.();
    };
  }, [openLooseFiles]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#F7F7F8] text-neutral-900 dark:bg-[#202020] dark:text-neutral-100">
      <LightboxModal />
      <ContextMenu />
      <ActionModals />

      {toast && (
        <div
          className={`pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur ${
            toast.tone === "error"
              ? "bg-rose-600/95"
              : "bg-neutral-900/90 dark:bg-neutral-800/95"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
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
  const setPendingFolderDrop = useGalleryStore((s) => s.setPendingFolderDrop);
  const toast = useGalleryStore((s) => s.toast);
  const showToast = useGalleryStore((s) => s.showToast);
  const setScanProgress = useGalleryStore((s) => s.setScanProgress);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const setNativeDropTargetPath = useGalleryStore(
    (s) => s.setNativeDropTargetPath,
  );
  const setNativeDropTargetTabId = useGalleryStore(
    (s) => s.setNativeDropTargetTabId,
  );
  const setNativePinDropOver = useGalleryStore((s) => s.setNativePinDropOver);

  const [externalDragOver, setExternalDragOver] = useState(false);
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
  const ctrlPressedRef = useRef(false);
  const shiftPressedRef = useRef(false);
  const internalDragActiveRef = useRef(false);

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

  useEffect(() => {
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
    window.addEventListener("selectstart", onSelectStart);
    window.addEventListener("contextmenu", onContextMenu);
    return () => {
      window.removeEventListener("selectstart", onSelectStart);
      window.removeEventListener("contextmenu", onContextMenu);
    };
  }, []);

  // Initial load & listen for Rust watcher/scanner events (throttled for smooth Phase 2 updates)
  useEffect(() => {
    void (async () => {
      void loadAppVersion();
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
    let unlistenDrop: (() => void) | undefined;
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
          .then(() => refreshQuery())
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

    const onModifierKey = (e: KeyboardEvent) => {
      ctrlPressedRef.current = e.ctrlKey;
      shiftPressedRef.current = e.shiftKey;
    };
    const onBlur = () => {
      ctrlPressedRef.current = false;
      shiftPressedRef.current = false;
    };
    const onNativeDragStart = () => {
      internalDragActiveRef.current = true;
    };
    const onNativeDragEnd = () => {
      internalDragActiveRef.current = false;
      setNativeDropTargetPath(null);
      setNativePinDropOver(false);
      setExternalDragOver(false);
    };
    window.addEventListener("keydown", onModifierKey);
    window.addEventListener("keyup", onModifierKey);
    window.addEventListener("blur", onBlur);
    window.addEventListener("gallerypc-native-drag-start", onNativeDragStart);
    window.addEventListener("gallerypc-native-drag-end", onNativeDragEnd);

    const findDropFolderAt = (pos?: { x: number; y: number }): string | null => {
      if (!pos) return null;
      const dpr = window.devicePixelRatio || 1;
      const cssX = pos.x / dpr;
      const cssY = pos.y / dpr;
      const els = document.elementsFromPoint(cssX, cssY);
      for (const el of els) {
        const target = (el as HTMLElement).closest?.("[data-drop-folder-path]");
        if (target) {
          return target.getAttribute("data-drop-folder-path");
        }
      }
      return null;
    };

    const isPinDropZoneAt = (pos?: { x: number; y: number }): boolean => {
      if (!pos) return false;
      const dpr = window.devicePixelRatio || 1;
      const cssX = pos.x / dpr;
      const cssY = pos.y / dpr;
      const els = document.elementsFromPoint(cssX, cssY);
      return els.some(
        (el) => !!(el as HTMLElement).closest?.("[data-pin-drop-zone]"),
      );
    };

    const findDropTabIdAt = (pos?: { x: number; y: number }): string | null => {
      if (!pos) return null;
      const dpr = window.devicePixelRatio || 1;
      const cssX = pos.x / dpr;
      const cssY = pos.y / dpr;
      const els = document.elementsFromPoint(cssX, cssY);
      for (const el of els) {
        const target = (el as HTMLElement).closest?.("[data-tab-id]");
        if (target) {
          return target.getAttribute("data-tab-id");
        }
      }
      return null;
    };

    const getParentDir = (p: string): string => {
      const trimmed = p.replace(/[\\/]+$/, "");
      const idx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
      return idx > 0 ? trimmed.slice(0, idx) : "";
    };

    let tabHoverTimer: number | null = null;
    let tabHoverId: string | null = null;
    const clearTabHover = () => {
      if (tabHoverTimer !== null) {
        window.clearTimeout(tabHoverTimer);
        tabHoverTimer = null;
      }
      tabHoverId = null;
      setNativeDropTargetTabId(null);
    };

    const isSameDrive = (srcPath: string, dstPath: string): boolean => {
      const m1 = /^([a-zA-Z]):/.exec(srcPath.trim());
      const m2 = /^([a-zA-Z]):/.exec(dstPath.trim());
      return !!m1 && !!m2 && m1[1].toLowerCase() === m2[1].toLowerCase();
    };

    const isInternalHtmlDrag = (dt: DataTransfer | null): boolean => {
      if (!dt) return false;
      return (
        dt.types.includes("application/x-gallerypc-paths") ||
        dt.types.includes("application/x-gallerypc-thispc-folder") ||
        dt.types.includes("application/x-gallerypc-pin-folder") ||
        dt.types.includes("application/x-gallerypc-pin-reorder")
      );
    };

    const extractBrowserUrl = (dt: DataTransfer): string | null => {
      const uriList = dt.getData("text/uri-list");
      if (uriList) {
        const line = uriList
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find((l) => l.length > 0 && !l.startsWith("#"));
        if (line) return line;
      }
      const html = dt.getData("text/html");
      if (html) {
        const match = /<img[^>]+src=["']([^"']+)["']/i.exec(html);
        if (match?.[1]) return match[1].replace(/&amp;/g, "&");
      }
      const plain = dt.getData("text/plain")?.trim();
      if (
        plain &&
        (plain.startsWith("http://") ||
          plain.startsWith("https://") ||
          plain.startsWith("data:image/"))
      ) {
        return plain;
      }
      return null;
    };

    const onWindowDragOver = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt || isInternalHtmlDrag(dt) || internalDragActiveRef.current) return;
      if (
        dt.types.includes("text/uri-list") ||
        dt.types.includes("text/html") ||
        dt.types.includes("Files")
      ) {
        e.preventDefault();
        dt.dropEffect = "copy";
      }
    };

    const onWindowDrop = (e: DragEvent) => {
      const dt = e.dataTransfer;
      if (!dt || isInternalHtmlDrag(dt) || internalDragActiveRef.current) return;
      const targetEl = (e.target as HTMLElement | null)?.closest?.(
        "[data-drop-folder-path]",
      );
      const currentState = useAppStore.getState();
      const targetDir =
        targetEl?.getAttribute("data-drop-folder-path") ??
        (currentState.activeNav === "folder"
          ? currentState.activeFolderPath
          : null);
      if (!targetDir || !isTauriEnv()) return;

      // 1. Browser synthesized File/Blob drop
      if (dt.files && dt.files.length > 0) {
        // Ignore OS local file drops (handled by Tauri native onDragDropEvent)
        const browserUrl = extractBrowserUrl(dt);
        const firstFile = dt.files[0];
        if (!browserUrl && firstFile.size === 0) return;
        e.preventDefault();
        e.stopPropagation();
        void (async () => {
          try {
            let savedCount = 0;
            for (const f of Array.from(dt.files)) {
              if (f.size === 0) continue;
              const buf = await f.arrayBuffer();
              await fileSaveBytesToFolder(
                targetDir,
                f.name || "browser_image.png",
                Array.from(new Uint8Array(buf)),
              );
              savedCount++;
            }
            if (savedCount > 0) {
              showToast(t.toasts.browserDropSaved);
            }
          } catch (err) {
            showToast(String(err), "error");
          }
        })();
        return;
      }

      // 2. Browser image URL or data:image base64 drop
      const url = extractBrowserUrl(dt);
      if (!url) return;
      e.preventDefault();
      e.stopPropagation();
      void (async () => {
        try {
          if (url.startsWith("data:image/")) {
            const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/i.exec(url);
            if (!match) return;
            const ext = match[1].toLowerCase().replace("jpeg", "jpg");
            const binStr = atob(match[2]);
            const bytes = new Array<number>(binStr.length);
            for (let i = 0; i < binStr.length; i++) {
              bytes[i] = binStr.charCodeAt(i);
            }
            await fileSaveBytesToFolder(targetDir, `web_image.${ext}`, bytes);
            showToast(t.toasts.browserDropSaved);
          } else if (url.startsWith("http://") || url.startsWith("https://")) {
            await fileDownloadUrlToFolder(targetDir, url);
            showToast(t.toasts.browserDropSaved);
          }
        } catch (err) {
          showToast(String(err), "error");
        }
      })();
    };

    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("drop", onWindowDrop);

    type OleDragPayload =
      | { type: "over"; source: "files" | "browser"; x: number; y: number }
      | { type: "leave" }
      | {
          type: "dropFiles";
          paths: string[];
          x: number;
          y: number;
          ctrl: boolean;
          shift: boolean;
        }
      | { type: "dropBrowser"; url: string; x: number; y: number };

    void listen<OleDragPayload>("ole-drag-event", (event) => {
      const payload = event.payload;
      const gState = useGalleryStore.getState();

      // Route Explorer drags into AddFolderModal when it is open
      if (gState.addFolderModalOpen) {
        if (payload.type === "over") {
          setExternalDragOver(false);
          setNativeDropTargetPath(null);
          gState.setAddFolderDragHover(payload.source === "files");
        } else if (payload.type === "leave") {
          gState.setAddFolderDragHover(false);
        } else if (payload.type === "dropFiles") {
          gState.setAddFolderDragHover(false);
          const paths = payload.paths ?? [];
          if (paths.length === 0) return;
          void filterExistingDirs(paths).then(async (dirs) => {
            if (dirs.length === 0) {
              showToast(t.gallery.dropNonFolderWarn, "error");
              return;
            }
            const cur = useGalleryStore.getState();
            if (cur.stagedAddFolders.length > 0) {
              cur.appendStagedAddFolders(dirs);
            } else {
              cur.setAddFolderModalOpen(false);
              const currentState = useAppStore.getState();
              const resolvedDir =
                currentState.activeNav === "folder"
                  ? currentState.activeFolderPath
                  : null;
              const targetName = resolvedDir
                ? resolvedDir.split("\\").filter(Boolean).pop() || resolvedDir
                : t.sidebar.thisPc;
              cur.setPendingFolderDrop({
                folderPaths: dirs,
                targetDir: resolvedDir,
                targetName,
                isThisPcTarget: !resolvedDir,
                ctrl: payload.ctrl,
                shift: payload.shift,
              });
            }
          });
        }
        return;
      }

      if (payload.type === "over") {
        const hoveredTabId = findDropTabIdAt({ x: payload.x, y: payload.y });
        const curActiveTabId = useAppStore.getState().activeTabId;
        if (hoveredTabId && hoveredTabId !== curActiveTabId) {
          setNativeDropTargetTabId(hoveredTabId);
          if (tabHoverId !== hoveredTabId) {
            if (tabHoverTimer !== null) window.clearTimeout(tabHoverTimer);
            tabHoverId = hoveredTabId;
            tabHoverTimer = window.setTimeout(() => {
              tabHoverTimer = null;
              useAppStore.getState().switchTab(hoveredTabId);
              setNativeDropTargetTabId(null);
            }, 350);
          }
        } else {
          clearTabHover();
        }

        const folderTarget = findDropFolderAt({ x: payload.x, y: payload.y });
        const pinOver =
          !folderTarget && isPinDropZoneAt({ x: payload.x, y: payload.y });
        setNativeDropTargetPath(folderTarget);
        setNativePinDropOver(pinOver);
        setExternalDragOver(
          !internalDragActiveRef.current &&
            !hoveredTabId &&
            !folderTarget &&
            !pinOver &&
            payload.source === "files",
        );
      } else if (payload.type === "leave") {
        clearTabHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        setNativePinDropOver(false);
      } else if (payload.type === "dropFiles") {
        const droppedTabId = findDropTabIdAt({ x: payload.x, y: payload.y });
        clearTabHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        setNativePinDropOver(false);
        const paths = payload.paths ?? [];
        if (paths.length === 0) return;

        const folderTarget = findDropFolderAt({ x: payload.x, y: payload.y });
        const droppedTab = droppedTabId
          ? useAppStore.getState().tabs.find((tb) => tb.id === droppedTabId)
          : undefined;
        const droppedTabFolder =
          droppedTab?.nav === "folder" ? droppedTab.folderPath : null;
        const droppedOnPin =
          !folderTarget &&
          !droppedTabFolder &&
          isPinDropZoneAt({ x: payload.x, y: payload.y });
        const isInternal = internalDragActiveRef.current;
        const ctrl = payload.ctrl || ctrlPressedRef.current;
        const shift = payload.shift || shiftPressedRef.current;

        if (droppedOnPin) {
          void filterExistingDirs(paths).then((dirs) => {
            const app = useAppStore.getState();
            for (const dir of dirs) {
              const name = dir.split("\\").filter(Boolean).pop() || dir;
              app.pinFolder(dir, name);
            }
          });
          return;
        }

        if (isInternal) {
          const curApp = useAppStore.getState();
          const openFolderTarget =
            curApp.activeNav === "folder" ? curApp.activeFolderPath : null;
          const destDir = folderTarget ?? droppedTabFolder ?? openFolderTarget;
          if (destDir) {
            const destNorm = destDir.replace(/[\\/]+$/, "").toLowerCase();
            const validPaths = paths.filter((p) => {
              const pNorm = p.replace(/[\\/]+$/, "").toLowerCase();
              const parentNorm = getParentDir(p).toLowerCase();
              return pNorm !== destNorm && parentNorm !== destNorm;
            });
            if (validPaths.length === 0) return;
            const isMove = !ctrl;
            void moveOrCopyPaths(validPaths, destDir, isMove)
              .then((done) => {
                if (!done) return;
                const msg = (
                  isMove ? t.toasts.moved : t.toasts.copiedFiles
                ).replace("{count}", String(validPaths.length));
                showToast(msg);
              })
              .catch((err) => showToast(String(err), "error"));
          }
          return;
        }

        void filterExistingDirs(paths).then((dirs) => {
          const currentState = useAppStore.getState();
          const openFolderTarget =
            currentState.activeNav === "folder"
              ? currentState.activeFolderPath
              : null;

          // If dropped items are folders from Explorer, ask user: Add to target OR Open Temp Folder in New Tab
          if (dirs.length > 0 && dirs.length === paths.length) {
            const resolvedDir = folderTarget ?? openFolderTarget;
            const isThisPcTarget = !resolvedDir;
            const targetName = resolvedDir
              ? resolvedDir.split("\\").filter(Boolean).pop() || resolvedDir
              : t.sidebar.thisPc;
            setPendingFolderDrop({
              folderPaths: dirs,
              targetDir: resolvedDir,
              targetName,
              isThisPcTarget,
              ctrl,
              shift,
            });
            return;
          }

          const destDir = folderTarget ?? openFolderTarget;
          if (!destDir) {
            showToast(t.gallery.dropNonFolderWarn, "error");
            return;
          }
          const validPaths = paths.filter(
            (p) => p.toLowerCase() !== destDir.toLowerCase(),
          );
          if (validPaths.length === 0) return;
          const sameDrive = isSameDrive(validPaths[0], destDir);
          const isMove = sameDrive ? !ctrl : shift;
          void moveOrCopyPaths(validPaths, destDir, isMove)
            .then((done) => {
              if (!done) return;
              const msg = (
                isMove ? t.toasts.moved : t.toasts.copiedFiles
              ).replace("{count}", String(validPaths.length));
              showToast(msg);
            })
            .catch((err) => showToast(String(err), "error"));
        });
      } else if (payload.type === "dropBrowser") {
        clearTabHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        const folderTarget = findDropFolderAt({ x: payload.x, y: payload.y });
        const currentState = useAppStore.getState();
        const targetDir =
          folderTarget ??
          (currentState.activeNav === "folder"
            ? currentState.activeFolderPath
            : null);
        if (!targetDir) {
          showToast(t.gallery.dropNonFolderWarn, "error");
          return;
        }
        const url = payload.url;
        void (async () => {
          try {
            if (url.startsWith("data:image/")) {
              const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/i.exec(
                url,
              );
              if (!match) return;
              const ext = match[1].toLowerCase().replace("jpeg", "jpg");
              const binStr = atob(match[2]);
              const bytes = new Array<number>(binStr.length);
              for (let i = 0; i < binStr.length; i++) {
                bytes[i] = binStr.charCodeAt(i);
              }
              await fileSaveBytesToFolder(targetDir, `web_image.${ext}`, bytes);
              showToast(t.toasts.browserDropSaved);
            } else if (
              url.startsWith("http://") ||
              url.startsWith("https://")
            ) {
              await fileDownloadUrlToFolder(targetDir, url);
              showToast(t.toasts.browserDropSaved);
            }
            await refreshFolders();
            await refreshQuery();
          } catch (err) {
            showToast(String(err), "error");
          }
        })();
      }
    }).then((fn) => {
      unlistenDrop = fn;
    });

    return () => {
      clearTabHover();
      if (refreshTimerRef.current) window.clearTimeout(refreshTimerRef.current);
      window.removeEventListener("keydown", onModifierKey);
      window.removeEventListener("keyup", onModifierKey);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("gallerypc-native-drag-start", onNativeDragStart);
      window.removeEventListener("gallerypc-native-drag-end", onNativeDragEnd);
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("drop", onWindowDrop);
      unlistenLib?.();
      unlistenProgress?.();
      unlistenDrop?.();
      unlistenTempFolder?.();
    };
  }, [
    loadAppVersion,
    refreshFolders,
    refreshQuery,
    moveOrCopyPaths,
    setNativeDropTargetPath,
    setScanProgress,
    showToast,
    t.toasts.folderAdded,
    t.toasts.moved,
    t.toasts.copiedFiles,
    t.gallery.dropNonFolderWarn,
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
      if (lightboxIndex !== null) return;

      const gState = useGalleryStore.getState();
      if (
        useAppStore.getState().settingsOpen ||
        gState.addFolderModalOpen ||
        gState.renameTarget !== null ||
        gState.newFolderParent !== null ||
        gState.confirmDelete !== null ||
        gState.folderPicker !== null ||
        gState.pendingFolderDrop !== null ||
        gState.pendingConflict !== null
      ) {
        return;
      }

      if (quickLookIndex !== null) {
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
        if (quickLookIndex !== null) {
          e.preventDefault();
          setQuickLookIndex(null);
          return;
        }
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
        e.shiftKey &&
        e.key.toLowerCase() === "n" &&
        activeNav === "folder" &&
        activeFolderPath
      ) {
        e.preventDefault();
        setNewFolderParent(activeFolderPath);
      } else if (e.key === "F2" && selectedArr.length === 1) {
        e.preventDefault();
        const found =
          items.find((i) => i.path === selectedArr[0]) ??
          archives.find((a) => a.path === selectedArr[0]) ??
          (activeNav !== "this_pc"
            ? subfolders.find((s) => s.path === selectedArr[0])
            : undefined);
        if (found) setRenameTarget({ path: found.path, currentName: found.name });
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
      if (lightboxIndex !== null || quickLookIndex !== null) return;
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

      const gState = useGalleryStore.getState();
      const aState = useAppStore.getState();
      const modalOrViewerOpen =
        gState.lightboxIndex !== null ||
        gState.quickLookIndex !== null ||
        aState.settingsOpen ||
        gState.addFolderModalOpen ||
        gState.renameTarget !== null ||
        gState.newFolderParent !== null ||
        gState.confirmDelete !== null ||
        gState.folderPicker !== null ||
        gState.pendingFolderDrop !== null ||
        gState.pendingConflict !== null;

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
    window.addEventListener("keydown", onBlockBrowserShortcuts, { capture: true });
    return () =>
      window.removeEventListener("keydown", onBlockBrowserShortcuts, { capture: true });
  }, []);

  return isViewerWindow ? <ViewerApp /> : <MainApp />;
}

export default App;
