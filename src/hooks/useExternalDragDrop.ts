import { useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { useT } from "@/i18n";
import {
  type ConflictEntry,
  fileDownloadUrlToFolder,
  fileSaveBytesToFolder,
  filterExistingDirs,
  isTauriEnv,
  type WebSaveResult,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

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

function findDropAttributeAt(
  pos: { x: number; y: number } | undefined,
  selector: string,
  attr?: string,
): string | null {
  if (!pos) return null;
  const dpr = window.devicePixelRatio || 1;
  const els = document.elementsFromPoint(pos.x / dpr, pos.y / dpr);
  for (const el of els) {
    const target = (el as HTMLElement).closest?.(selector);
    if (target) {
      return attr ? target.getAttribute(attr) : "true";
    }
  }
  return null;
}

function getParentDir(p: string): string {
  const trimmed = p.replace(/[\\/]+$/, "");
  const idx = Math.max(trimmed.lastIndexOf("\\"), trimmed.lastIndexOf("/"));
  return idx > 0 ? trimmed.slice(0, idx) : "";
}

function isSameDrive(srcPath: string, dstPath: string): boolean {
  const m1 = /^([a-zA-Z]):/.exec(srcPath.trim());
  const m2 = /^([a-zA-Z]):/.exec(dstPath.trim());
  return !!m1 && !!m2 && m1[1].toLowerCase() === m2[1].toLowerCase();
}

function isInternalHtmlDrag(dt: DataTransfer | null): boolean {
  if (!dt) return false;
  return (
    dt.types.includes("application/x-gallerypc-paths") ||
    dt.types.includes("application/x-gallerypc-thispc-folder") ||
    dt.types.includes("application/x-gallerypc-pin-folder") ||
    dt.types.includes("application/x-gallerypc-pin-reorder")
  );
}

function extractBrowserUrl(dt: DataTransfer): string | null {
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
}

async function saveBrowserUrlToDir(
  targetDir: string,
  url: string,
): Promise<WebSaveResult | null> {
  if (url.startsWith("data:image/")) {
    const match = /^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/i.exec(url);
    if (!match) return null;
    const ext = match[1].toLowerCase().replace("jpeg", "jpg");
    const binStr = atob(match[2]);
    const bytes = new Array<number>(binStr.length);
    for (let i = 0; i < binStr.length; i++) {
      bytes[i] = binStr.charCodeAt(i);
    }
    return fileSaveBytesToFolder(targetDir, `web_image.${ext}`, bytes);
  }
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return fileDownloadUrlToFolder(targetDir, url);
  }
  return null;
}

/**
 * Handles Win32 OLE file/browser drops and WebView HTML5 image drops for MainApp,
 * returning whether the full-window external folder drop overlay should be visible.
 */
export function useExternalDragDrop(): boolean {
  const t = useT();
  const [externalDragOver, setExternalDragOver] = useState(false);

  const ctrlPressedRef = useRef(false);
  const shiftPressedRef = useRef(false);
  const internalDragActiveRef = useRef(false);
  const internalDragHasFolderRef = useRef(false);

  const refreshFolders = useGalleryStore((s) => s.refreshFolders);
  const refreshQuery = useGalleryStore((s) => s.refreshQuery);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const setPendingConflict = useGalleryStore((s) => s.setPendingConflict);
  const setPendingFolderDrop = useGalleryStore((s) => s.setPendingFolderDrop);
  const setNativeDropTargetPath = useGalleryStore((s) => s.setNativeDropTargetPath);
  const setNativeDropTargetTabId = useGalleryStore((s) => s.setNativeDropTargetTabId);
  const setNativePinDropOver = useGalleryStore((s) => s.setNativePinDropOver);
  const showToast = useGalleryStore((s) => s.showToast);

  useEffect(() => {
    if (!isTauriEnv()) return;

    let unlistenDrop: (() => void) | undefined;
    let tabHoverTimer: number | null = null;
    let tabHoverId: string | null = null;
    let pinHoverTimer: number | null = null;

    const clearTabHover = () => {
      if (tabHoverTimer !== null) {
        window.clearTimeout(tabHoverTimer);
        tabHoverTimer = null;
      }
      tabHoverId = null;
      setNativeDropTargetTabId(null);
    };

    const clearPinHover = () => {
      if (pinHoverTimer !== null) {
        window.clearTimeout(pinHoverTimer);
        pinHoverTimer = null;
      }
    };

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
      const { selectedPaths, subfolders } = useGalleryStore.getState();
      const subSet = new Set(subfolders.map((sf) => sf.path.toLowerCase()));
      internalDragHasFolderRef.current = [...selectedPaths].some((p) =>
        subSet.has(p.toLowerCase()),
      );
    };
    const onNativeDragEnd = () => {
      internalDragActiveRef.current = false;
      internalDragHasFolderRef.current = false;
      setNativeDropTargetPath(null);
      setNativePinDropOver(false);
      setExternalDragOver(false);
    };

    const handleWebSaveResult = async (
      targetDir: string,
      res: WebSaveResult | null,
    ) => {
      if (!res) return;
      if (res.status === "saved") {
        showToast(t.toasts.browserDropSaved);
        await refreshFolders();
        await refreshQuery();
        return;
      }
      setPendingConflict({
        kind: "web_drop",
        sourcePaths: [res.conflict.sourcePath],
        targetDir,
        isMove: true,
        conflicts: [res.conflict],
      });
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
        (currentState.activeNav === "folder" ? currentState.activeFolderPath : null);
      if (!targetDir) return;

      if (dt.files && dt.files.length > 0) {
        const browserUrl = extractBrowserUrl(dt);
        if (!browserUrl && dt.files[0].size === 0) return;
        e.preventDefault();
        e.stopPropagation();
        void (async () => {
          try {
            let savedCount = 0;
            const conflicts: ConflictEntry[] = [];
            for (const f of Array.from(dt.files)) {
              if (f.size === 0) continue;
              const buf = await f.arrayBuffer();
              const res = await fileSaveBytesToFolder(
                targetDir,
                f.name || "browser_image.png",
                Array.from(new Uint8Array(buf)),
              );
              if (res.status === "saved") {
                savedCount++;
              } else {
                conflicts.push(res.conflict);
              }
            }
            if (savedCount > 0) {
              await refreshFolders();
              await refreshQuery();
              if (conflicts.length === 0) {
                showToast(t.toasts.browserDropSaved);
              }
            }
            if (conflicts.length > 0) {
              setPendingConflict({
                kind: "web_drop",
                sourcePaths: conflicts.map((c) => c.sourcePath),
                targetDir,
                isMove: true,
                conflicts,
              });
            }
          } catch (err) {
            showToast(String(err), "error");
          }
        })();
        return;
      }

      const url = extractBrowserUrl(dt);
      if (!url) return;
      e.preventDefault();
      e.stopPropagation();
      void saveBrowserUrlToDir(targetDir, url)
        .then((res) => handleWebSaveResult(targetDir, res))
        .catch((err) => showToast(String(err), "error"));
    };

    window.addEventListener("keydown", onModifierKey);
    window.addEventListener("keyup", onModifierKey);
    window.addEventListener("blur", onBlur);
    window.addEventListener("gallerypc-native-drag-start", onNativeDragStart);
    window.addEventListener("gallerypc-native-drag-end", onNativeDragEnd);
    window.addEventListener("dragover", onWindowDragOver);
    window.addEventListener("drop", onWindowDrop);

    void listen<OleDragPayload>("ole-drag-event", (event) => {
      const payload = event.payload;
      const gState = useGalleryStore.getState();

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
          void filterExistingDirs(paths).then((dirs) => {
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
        const hoveredTabId = findDropAttributeAt(
          { x: payload.x, y: payload.y },
          "[data-tab-id]",
          "data-tab-id",
        );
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

        const folderTarget = findDropAttributeAt(
          { x: payload.x, y: payload.y },
          "[data-drop-folder-path]",
          "data-drop-folder-path",
        );
        const folderZone = !folderTarget
          ? null
          : findDropAttributeAt(
                { x: payload.x, y: payload.y },
                "[data-pin-item-path]",
              ) !== null
            ? "pin"
            : findDropAttributeAt(
                  { x: payload.x, y: payload.y },
                  "[data-subfolder-path]",
                ) !== null
              ? "grid"
              : "tree";
        const overPinZone =
          !folderTarget &&
          findDropAttributeAt(
            { x: payload.x, y: payload.y },
            "[data-pin-drop-zone]",
          ) !== null;
        const canPinZoneHighlight =
          payload.source === "files" &&
          (!internalDragActiveRef.current || internalDragHasFolderRef.current);

        setNativeDropTargetPath(folderTarget, folderZone);
        setNativePinDropOver(overPinZone && canPinZoneHighlight);

        const appSnap = useAppStore.getState();
        if (
          overPinZone &&
          !appSnap.sidebarPinOpen &&
          appSnap.pinnedFolders.length > 0
        ) {
          if (pinHoverTimer === null) {
            pinHoverTimer = window.setTimeout(() => {
              pinHoverTimer = null;
              useAppStore.getState().setSidebarPinOpen(true);
            }, 350);
          }
        } else {
          clearPinHover();
        }

        setExternalDragOver(
          !internalDragActiveRef.current &&
            !hoveredTabId &&
            !folderTarget &&
            !overPinZone &&
            payload.source === "files",
        );
      } else if (payload.type === "leave") {
        clearTabHover();
        clearPinHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        setNativePinDropOver(false);
      } else if (payload.type === "dropFiles") {
        const droppedTabId = findDropAttributeAt(
          { x: payload.x, y: payload.y },
          "[data-tab-id]",
          "data-tab-id",
        );
        clearTabHover();
        clearPinHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        setNativePinDropOver(false);
        const paths = payload.paths ?? [];
        if (paths.length === 0) return;

        const folderTarget = findDropAttributeAt(
          { x: payload.x, y: payload.y },
          "[data-drop-folder-path]",
          "data-drop-folder-path",
        );
        const droppedTab = droppedTabId
          ? useAppStore.getState().tabs.find((tb) => tb.id === droppedTabId)
          : undefined;
        const droppedTabFolder =
          droppedTab?.nav === "folder" ? droppedTab.folderPath : null;
        const droppedOnPin =
          !folderTarget &&
          !droppedTabFolder &&
          findDropAttributeAt(
            { x: payload.x, y: payload.y },
            "[data-pin-drop-zone]",
          ) !== null;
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

          if (dirs.length > 0 && dirs.length === paths.length) {
            const resolvedDir = folderTarget ?? openFolderTarget;
            const targetName = resolvedDir
              ? resolvedDir.split("\\").filter(Boolean).pop() || resolvedDir
              : t.sidebar.thisPc;
            setPendingFolderDrop({
              folderPaths: dirs,
              targetDir: resolvedDir,
              targetName,
              isThisPcTarget: !resolvedDir,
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
        clearPinHover();
        setExternalDragOver(false);
        setNativeDropTargetPath(null);
        const folderTarget = findDropAttributeAt(
          { x: payload.x, y: payload.y },
          "[data-drop-folder-path]",
          "data-drop-folder-path",
        );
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
        void (async () => {
          try {
            const res = await saveBrowserUrlToDir(targetDir, payload.url);
            await handleWebSaveResult(targetDir, res);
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
      clearPinHover();
      window.removeEventListener("keydown", onModifierKey);
      window.removeEventListener("keyup", onModifierKey);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("gallerypc-native-drag-start", onNativeDragStart);
      window.removeEventListener("gallerypc-native-drag-end", onNativeDragEnd);
      window.removeEventListener("dragover", onWindowDragOver);
      window.removeEventListener("drop", onWindowDrop);
      unlistenDrop?.();
    };
  }, [
    moveOrCopyPaths,
    refreshFolders,
    refreshQuery,
    setNativeDropTargetPath,
    setNativeDropTargetTabId,
    setNativePinDropOver,
    setPendingConflict,
    setPendingFolderDrop,
    showToast,
    t.gallery.dropNonFolderWarn,
    t.sidebar.thisPc,
    t.toasts.browserDropSaved,
    t.toasts.copiedFiles,
    t.toasts.moved,
  ]);

  return externalDragOver;
}
