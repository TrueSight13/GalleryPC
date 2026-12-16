import { memo, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  Equal,
  Folder,
  FolderPlus,
  Heart,
  Image as ImageIcon,
  Layers,
  Menu,
  Monitor,
  Pin,
  PlaySquare,
  Settings,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import { startPendingFolderDrag } from "@/lib/folderDrag";
import type { SubfolderNode } from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

interface SidebarProps {
  onAddFolderClick: () => void;
}

interface TreeNodeProps {
  path: string;
  name: string;
  count?: number;
  isRoot?: boolean;
  rootId?: string;
  depth: number;
  hasChildrenHint?: boolean;
  onRemoveRoot?: (id: string) => void;
  isAnyLiveReordering?: boolean;
  liveDragDy?: number | null;
  onStartLiveReorder?: (e: React.PointerEvent, path: string) => void;
  suppressChildren?: boolean;
}

const EMPTY_SUBFOLDERS: SubfolderNode[] = [];

const FolderTreeNode = memo(function FolderTreeNode({
  path,
  name,
  count,
  isRoot,
  rootId,
  depth,
  hasChildrenHint = true,
  onRemoveRoot,
  isAnyLiveReordering = false,
  liveDragDy = null,
  onStartLiveReorder,
  suppressChildren = false,
}: TreeNodeProps) {
  const t = useT();
  const pathLower = path.toLowerCase();
  const isSelected = useAppStore(
    (s) =>
      s.activeNav === "folder" &&
      s.activeFolderPath?.toLowerCase() === pathLower,
  );
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openNewTab = useAppStore((s) => s.openNewTab);

  const isExpanded = useAppStore((s) => !!s.sidebarExpandedFolders[path]);
  const effectiveExpanded = isExpanded && !suppressChildren;
  const childrenRaw = useGalleryStore((s) => s.folderChildren[path]);
  const isNativeDropOver = useGalleryStore(
    (s) =>
      s.nativeDropTargetZone === "tree" &&
      s.nativeDropTargetPath?.toLowerCase() === pathLower,
  );
  const isPointerDraggingSelf = useGalleryStore(
    (s) => s.folderDrag?.sourcePath.toLowerCase() === pathLower,
  );
  const isFolderDragging =
    useGalleryStore((s) => s.folderDrag !== null) || isAnyLiveReordering;
  const isLiveDraggingSelf = liveDragDy !== null;
  const toggleFolderExpanded = useGalleryStore((s) => s.toggleFolderExpanded);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const setContextMenu = useGalleryStore((s) => s.setContextMenu);
  const showToast = useGalleryStore((s) => s.showToast);

  const [dragOver, setDragOver] = useState(false);

  const isDropActive = dragOver || isNativeDropOver;
  const hasLoadedChildren = childrenRaw !== undefined;
  const children: SubfolderNode[] = childrenRaw ?? EMPTY_SUBFOLDERS;
  const canExpand = hasLoadedChildren ? children.length > 0 : hasChildrenHint;

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    const raw = e.dataTransfer.getData("application/x-gallerypc-paths");
    if (!raw) return;
    try {
      const sourcePaths = JSON.parse(raw) as string[];
      if (!Array.isArray(sourcePaths) || sourcePaths.length === 0) return;
      const isMove = !e.ctrlKey;
      await moveOrCopyPaths(sourcePaths, path, isMove);
      const msg = (isMove ? t.toasts.moved : t.toasts.copiedFiles).replace(
        "{count}",
        String(sourcePaths.length),
      );
      showToast(msg);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <div>
      <div
        data-drop-folder-path={path}
        data-thispc-reorder-path={isRoot ? path : undefined}
        onPointerDown={(e) =>
          startPendingFolderDrag(e, {
            kind: isRoot ? "thispc" : "folder",
            sourcePath: path,
            sourceName: name,
          })
        }
        onClick={() => setActiveView("folder", rootId ?? null, path)}
        onMouseDown={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            openNewTab("folder", rootId ?? null, path);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setContextMenu({
            x: e.clientX,
            y: e.clientY,
            kind: "sidebar-folder",
            sidebarFolder: {
              path,
              name,
              isRoot,
              rootId,
              isExpanded,
              canExpand,
            },
          });
        }}
        onDragOver={(e) => {
          if (
            e.dataTransfer.types.includes("application/x-gallerypc-paths")
          ) {
            e.preventDefault();
            e.dataTransfer.dropEffect = e.ctrlKey ? "copy" : "move";
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={handleDrop}
        title={isDropActive ? t.sidebar.dropToMoveHint : path}
        style={{
          paddingLeft: `${26 + depth * 14}px`,
          ...(isLiveDraggingSelf
            ? { transform: `translateY(${liveDragDy}px)` }
            : undefined),
        }}
        className={`group relative flex cursor-pointer select-none items-center gap-1.5 rounded-lg py-1.5 pr-2.5 text-[13px] ${
          isLiveDraggingSelf
            ? "z-20 bg-white/95 font-medium text-neutral-900 shadow-md ring-1 ring-[#0072DE]/40 dark:bg-[#323232] dark:text-white"
            : `transition ${isPointerDraggingSelf ? "opacity-45" : ""} ${
                isDropActive
                  ? "bg-blue-500/20 ring-1 ring-blue-500"
                  : isSelected
                    ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
                    : isFolderDragging
                      ? "text-neutral-700 dark:text-neutral-300"
                      : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
              }`
        }`}
      >
        {isRoot && onStartLiveReorder && (
          <button
            type="button"
            tabIndex={-1}
            onPointerDown={(e) => {
              e.stopPropagation();
              onStartLiveReorder(e, path);
            }}
            onClick={(e) => e.stopPropagation()}
            className={`absolute left-1.5 flex h-5 w-4 items-center justify-center rounded cursor-grab active:cursor-grabbing transition ${
              isLiveDraggingSelf
                ? "text-[#0072DE] opacity-100 dark:text-blue-400"
                : isFolderDragging
                  ? "pointer-events-none opacity-0"
                  : "text-neutral-400 opacity-0 hover:!opacity-100 hover:text-neutral-700 group-hover:opacity-75 dark:text-neutral-500 dark:hover:text-neutral-200"
            }`}
          >
            <Equal className="h-3.5 w-3.5" />
          </button>
        )}
        {canExpand ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void toggleFolderExpanded(path);
            }}
            className="flex h-4 w-4 shrink-0 items-center justify-center rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
          >
            {effectiveExpanded ? (
              <ChevronDown className="h-3 w-3" />
            ) : (
              <ChevronRight className="h-3 w-3" />
            )}
          </button>
        ) : (
          <span className="h-4 w-4 shrink-0" />
        )}

        <Folder className="h-4 w-4 shrink-0 stroke-[1.6] text-neutral-500 dark:text-neutral-400" />

        <span className="min-w-0 flex-1 truncate">{name}</span>

        {typeof count === "number" && (
          <span
            className={`text-[12px] tabular-nums text-neutral-400 dark:text-neutral-500 ${
              isRoot && rootId && onRemoveRoot && !isFolderDragging
                ? "group-hover:hidden"
                : ""
            }`}
          >
            {count}
          </span>
        )}

        {isRoot && rootId && onRemoveRoot && !isFolderDragging && (
          <button
            type="button"
            title={t.sidebar.removeFolder}
            onClick={(e) => {
              e.stopPropagation();
              onRemoveRoot(rootId);
            }}
            className="hidden h-4 w-4 shrink-0 items-center justify-center rounded text-neutral-400 hover:text-rose-500 group-hover:flex"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      {effectiveExpanded && children.length > 0 && (
        <div className="mt-0.5 space-y-0.5">
          {children.map((child) => (
            <FolderTreeNode
              key={child.path}
              path={child.path}
              name={child.name}
              count={child.itemCount}
              depth={depth + 1}
              hasChildrenHint={child.hasChildren}
            />
          ))}
        </div>
      )}
    </div>
  );
});

export function Sidebar({ onAddFolderClick }: SidebarProps) {
  const t = useT();
  const sidebarCollapsed = useAppStore((s) => s.sidebarCollapsed);
  const toggleSidebar = useAppStore((s) => s.toggleSidebar);
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);
  const setActiveView = useAppStore((s) => s.setActiveView);
  const openNewTab = useAppStore((s) => s.openNewTab);
  const setSettingsOpen = useAppStore((s) => s.setSettingsOpen);
  const pinnedFolders = useAppStore((s) => s.pinnedFolders);
  const unpinFolder = useAppStore((s) => s.unpinFolder);
  const swapPinnedFolders = useAppStore((s) => s.swapPinnedFolders);

  const appVersion = useGalleryStore((s) => s.appVersion);
  const folders = useGalleryStore((s) => s.folders);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const swapThisPcFoldersLocal = useGalleryStore(
    (s) => s.swapThisPcFoldersLocal,
  );
  const commitThisPcFolderOrder = useGalleryStore(
    (s) => s.commitThisPcFolderOrder,
  );
  const setContextMenu = useGalleryStore((s) => s.setContextMenu);
  const nativeDropTargetPath = useGalleryStore(
    (s) => s.nativeDropTargetPath,
  );
  const nativeDropTargetZone = useGalleryStore(
    (s) => s.nativeDropTargetZone,
  );
  const isPinZoneOver = useGalleryStore(
    (s) =>
      s.folderDrag?.hoverTarget?.kind === "pin-zone" || s.nativePinDropOver,
  );

  const thisPcListRef = useRef<HTMLDivElement>(null);
  const pinListRef = useRef<HTMLDivElement>(null);
  const [liveReorder, setLiveReorder] = useState<{
    kind: "thispc" | "pin";
    path: string;
    dy: number;
  } | null>(null);
  const folderDragKind = useGalleryStore((s) => s.folderDrag?.kind ?? null);
  const isAnyFolderDragging =
    folderDragKind !== null || liveReorder !== null;
  const suppressThisPcChildren =
    liveReorder?.kind === "thispc" ||
    folderDragKind === "thispc" ||
    folderDragKind === "folder";

  const startLiveReorder = (
    e: React.PointerEvent,
    kind: "thispc" | "pin",
    sourcePath: string,
  ) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const listCount =
      kind === "thispc"
        ? useGalleryStore.getState().folders.length
        : useAppStore.getState().pinnedFolders.length;
    if (listCount <= 1) return;

    let originY = e.clientY;
    let currentDy = 0;
    let swapped = false;
    setLiveReorder({ kind, path: sourcePath, dy: 0 });

    const selector =
      kind === "thispc" ? "[data-thispc-reorder-path]" : "[data-pin-item-path]";

    const onPointerMove = (ev: PointerEvent) => {
      const container =
        kind === "thispc" ? thisPcListRef.current : pinListRef.current;
      let nextDy = ev.clientY - originY;
      if (container) {
        const list =
          kind === "thispc"
            ? useGalleryStore.getState().folders
            : useAppStore.getState().pinnedFolders;
        const curIdx = list.findIndex(
          (item) => item.path.toLowerCase() === sourcePath.toLowerCase(),
        );
        if (curIdx >= 0) {
          const itemEls = Array.from(
            container.querySelectorAll<HTMLElement>(selector),
          );
          const curEl = itemEls[curIdx];
          if (curEl) {
            const curRect = curEl.getBoundingClientRect();
            // Subtract current translateY to get the true un-transformed layout slot top
            const curLayoutTop = curRect.top - currentDy;
            const rawDy = ev.clientY - originY;
            const visualCenterY = curLayoutTop + rawDy + curRect.height / 2;
            let slotTop = curLayoutTop;
            let didSwap = false;

            if (curIdx + 1 < itemEls.length) {
              const nextRect = itemEls[curIdx + 1].getBoundingClientRect();
              const nextMid = nextRect.top + nextRect.height / 2;
              if (visualCenterY > nextMid) {
                if (kind === "thispc") {
                  swapThisPcFoldersLocal(curIdx, curIdx + 1);
                } else {
                  swapPinnedFolders(curIdx, curIdx + 1);
                }
                swapped = true;
                didSwap = true;
                originY += nextRect.top - curLayoutTop;
                slotTop = nextRect.top;
              }
            }
            if (!didSwap && curIdx - 1 >= 0) {
              const prevRect = itemEls[curIdx - 1].getBoundingClientRect();
              const prevMid = prevRect.top + prevRect.height / 2;
              if (visualCenterY < prevMid) {
                if (kind === "thispc") {
                  swapThisPcFoldersLocal(curIdx, curIdx - 1);
                } else {
                  swapPinnedFolders(curIdx, curIdx - 1);
                }
                swapped = true;
                originY += prevRect.top - curLayoutTop;
                slotTop = prevRect.top;
              }
            }

            // Clamp vertical offset within the list bounds so the row never flies out
            const listRect = container.getBoundingClientRect();
            const minDy = listRect.top - slotTop;
            const maxDy = listRect.bottom - (slotTop + curRect.height);
            nextDy = Math.min(maxDy, Math.max(minDy, ev.clientY - originY));
          }
        }
      }
      currentDy = nextDy;
      setLiveReorder({ kind, path: sourcePath, dy: nextDy });
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    const onPointerUp = () => {
      cleanup();
      setLiveReorder(null);
      if (swapped && kind === "thispc") {
        void commitThisPcFolderOrder();
      }
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  const albumsOpen = useAppStore((s) => s.sidebarAlbumsOpen);
  const setAlbumsOpen = useAppStore((s) => s.setSidebarAlbumsOpen);
  const thisPcOpen = useAppStore((s) => s.sidebarThisPcOpen);
  const setThisPcOpen = useAppStore((s) => s.setSidebarThisPcOpen);
  const pinOpen = useAppStore((s) => s.sidebarPinOpen);
  const setPinOpen = useAppStore((s) => s.setSidebarPinOpen);
  const prevPinCountRef = useRef(pinnedFolders.length);

  useEffect(() => {
    if (pinnedFolders.length > prevPinCountRef.current) {
      setPinOpen(true);
    }
    prevPinCountRef.current = pinnedFolders.length;
  }, [pinnedFolders.length, setPinOpen]);

  const totalItems = folders.reduce((sum, f) => sum + f.itemCount, 0);

  const findRootIdForPath = (targetPath: string): string | null => {
    const tl = targetPath.toLowerCase();
    const root = folders.find((f) => {
      const rl = f.path.toLowerCase();
      return tl === rl || tl.startsWith(rl.endsWith("\\") ? rl : `${rl}\\`);
    });
    return root?.id ?? null;
  };

  return (
    <aside
      className={`flex h-full shrink-0 flex-col bg-[#F3F3F3] transition-all duration-200 dark:bg-[#272727] ${
        sidebarCollapsed ? "w-[56px]" : "w-[236px]"
      }`}
    >
      {/* Top Hamburger Toggle */}
      <div className="flex h-12 items-center px-2.5">
        <button
          type="button"
          onClick={toggleSidebar}
          title={sidebarCollapsed ? t.sidebar.expand : t.sidebar.collapse}
          className="flex h-9 w-9 items-center justify-center rounded-lg text-neutral-700 transition hover:bg-black/[0.05] dark:text-neutral-300 dark:hover:bg-white/[0.06]"
        >
          <Menu className="h-[18px] w-[18px] stroke-[1.7]" />
        </button>
      </div>

      {/* Main Navigation: Pictures -> Videos -> Albums -> Pin -> Favorites */}
      <nav className="flex-1 space-y-0.5 overflow-y-auto px-2 py-1">
        {/* 1. Pictures / All Media */}
        <button
          type="button"
          onClick={() => setActiveView("all")}
          title={sidebarCollapsed ? t.sidebar.allMedia : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] transition ${
            activeNav === "all"
              ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
              : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
          }`}
        >
          <ImageIcon className="h-4 w-4 shrink-0 stroke-[1.7]" />
          {!sidebarCollapsed && <span className="truncate">{t.sidebar.allMedia}</span>}
        </button>

        {/* 2. Videos */}
        <button
          type="button"
          onClick={() => setActiveView("videos")}
          title={sidebarCollapsed ? t.sidebar.videos : undefined}
          className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] transition ${
            activeNav === "videos"
              ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
              : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
          }`}
        >
          <PlaySquare className="h-4 w-4 shrink-0 stroke-[1.7]" />
          {!sidebarCollapsed && <span className="truncate">{t.sidebar.videos}</span>}
        </button>

        {/* 3. Albums -> This PC -> Folders */}
        {!sidebarCollapsed ? (
          <div className="pt-0.5">
            <button
              type="button"
              onClick={() => setAlbumsOpen(!albumsOpen)}
              className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-2 text-[13px] text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
            >
              {albumsOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              )}
              <Layers className="h-4 w-4 shrink-0 stroke-[1.7]" />
              <span className="flex-1 truncate text-left">{t.sidebar.albums}</span>
            </button>

            {albumsOpen && (
              <div className="mt-0.5 space-y-0.5">
                {/* This PC row */}
                <div
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      kind: "sidebar-this-pc",
                    });
                  }}
                  className={`group flex items-center gap-1.5 rounded-lg py-1.5 pl-4 pr-2.5 text-[13px] transition ${
                    activeNav === "this_pc"
                      ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
                      : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
                  }`}
                >
                  {folders.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setThisPcOpen(!thisPcOpen)}
                      className="flex h-4 w-4 shrink-0 items-center justify-center text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                    >
                      {thisPcOpen ? (
                        <ChevronDown className="h-3 w-3" />
                      ) : (
                        <ChevronRight className="h-3 w-3" />
                      )}
                    </button>
                  ) : (
                    <span className="h-4 w-4 shrink-0" />
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveView("this_pc")}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <Monitor className="h-4 w-4 shrink-0 stroke-[1.6] text-neutral-500 dark:text-neutral-400" />
                    <span className="truncate">{t.sidebar.thisPc}</span>
                  </button>
                  <span className="text-[12px] tabular-nums text-neutral-400 dark:text-neutral-500">
                    {totalItems}
                  </span>
                  <button
                    type="button"
                    onClick={onAddFolderClick}
                    title={t.sidebar.addFolder}
                    className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-neutral-500 transition hover:bg-black/[0.07] hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
                  >
                    <FolderPlus className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Watched folders */}
                {thisPcOpen && (
                  <div ref={thisPcListRef} className="space-y-0.5">
                    {folders.length === 0 ? (
                      <button
                        type="button"
                        onClick={onAddFolderClick}
                        className="flex w-full items-center gap-2 rounded-lg py-1.5 pl-9 pr-2.5 text-left text-xs text-neutral-400 transition hover:bg-black/[0.04] hover:text-neutral-700 dark:text-neutral-500 dark:hover:bg-white/[0.05] dark:hover:text-neutral-200"
                      >
                        <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                        <span>{t.sidebar.addFolder}</span>
                      </button>
                    ) : (
                      folders.map((folder) => {
                        const isLiveThisPc =
                          liveReorder?.kind === "thispc" &&
                          liveReorder.path.toLowerCase() ===
                            folder.path.toLowerCase();
                        return (
                          <FolderTreeNode
                            key={folder.id}
                            path={folder.path}
                            name={folder.name}
                            count={folder.itemCount}
                            isRoot
                            rootId={folder.id}
                            depth={0}
                            hasChildrenHint={folder.hasChildren}
                            onRemoveRoot={() =>
                              setConfirmDelete({
                                kind: "remove_roots",
                                folderIds: [folder.id],
                                names: [folder.name],
                              })
                            }
                            isAnyLiveReordering={liveReorder !== null}
                            liveDragDy={isLiveThisPc ? liveReorder.dy : null}
                            onStartLiveReorder={(ev, p) =>
                              startLiveReorder(ev, "thispc", p)
                            }
                            suppressChildren={suppressThisPcChildren}
                          />
                        );
                      })
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-0.5 pt-1">
            <button
              type="button"
              title={t.sidebar.thisPc}
              onClick={() => setActiveView("this_pc")}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setContextMenu({
                  x: e.clientX,
                  y: e.clientY,
                  kind: "sidebar-this-pc",
                });
              }}
              className={`flex w-full items-center justify-center rounded-lg py-2 transition ${
                activeNav === "this_pc"
                  ? "bg-[#E4E4E4] text-neutral-900 dark:bg-[#383838] dark:text-white"
                  : "text-neutral-600 hover:bg-black/[0.04] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
              }`}
            >
              <Monitor className="h-4 w-4 stroke-[1.7]" />
            </button>
            {folders.map((folder) => {
              const isSelected =
                activeNav === "folder" &&
                activeFolderPath?.toLowerCase() === folder.path.toLowerCase();
              return (
                <button
                  key={folder.id}
                  type="button"
                  title={folder.path}
                  onClick={() => setActiveView("folder", folder.id, folder.path)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setContextMenu({
                      x: e.clientX,
                      y: e.clientY,
                      kind: "sidebar-folder",
                      sidebarFolder: {
                        path: folder.path,
                        name: folder.name,
                        isRoot: true,
                        rootId: folder.id,
                      },
                    });
                  }}
                  className={`flex w-full items-center justify-center rounded-lg py-2 transition ${
                    isSelected
                      ? "bg-[#E4E4E4] text-neutral-900 dark:bg-[#383838] dark:text-white"
                      : "text-neutral-600 hover:bg-black/[0.04] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
                  }`}
                >
                  <Folder className="h-4 w-4 stroke-[1.7]" />
                </button>
              );
            })}
            <button
              type="button"
              onClick={onAddFolderClick}
              title={t.sidebar.addFolder}
              className="flex w-full items-center justify-center rounded-lg py-2 text-neutral-600 transition hover:bg-black/[0.04] dark:text-neutral-400 dark:hover:bg-white/[0.05]"
            >
              <FolderPlus className="h-4 w-4 stroke-[1.7]" />
            </button>
          </div>
        )}

        {/* 4. Pin (Quick Access Folders) */}
        {!sidebarCollapsed && (
          <div
            data-pin-drop-zone="true"
            className={`pt-2 transition ${
              isPinZoneOver
                ? "rounded-xl bg-[#0072DE]/15 ring-1 ring-[#0072DE]"
                : ""
            }`}
          >
            <button
              type="button"
              onClick={() => setPinOpen(!pinOpen)}
              className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-2 text-[13px] text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
            >
              {pinOpen ? (
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              )}
              <Pin className="h-4 w-4 shrink-0 stroke-[1.7]" />
              <span className="flex-1 truncate text-left">{t.sidebar.pin}</span>
              {pinnedFolders.length > 0 && (
                <span className="pr-1 text-[11px] tabular-nums text-neutral-400 dark:text-neutral-500">
                  {pinnedFolders.length}
                </span>
              )}
            </button>

            {pinOpen && (
              <div ref={pinListRef} className="mt-0.5 space-y-0.5">
                {pinnedFolders.length === 0 ? (
                  <div className="px-6 py-1.5 text-[11px] text-neutral-400 dark:text-neutral-500">
                    {t.sidebar.pinEmptyHint}
                  </div>
                ) : (
                  pinnedFolders.map((pin) => {
                    const pinLower = pin.path.toLowerCase();
                    const isPinNativeDropOver =
                      nativeDropTargetZone === "pin" &&
                      nativeDropTargetPath?.toLowerCase() === pinLower;
                    const isPinSelected =
                      activeNav === "folder" &&
                      activeFolderPath?.toLowerCase() === pinLower;
                    const isPinLiveDragging =
                      liveReorder?.kind === "pin" &&
                      liveReorder.path.toLowerCase() === pinLower;
                    return (
                      <div
                        key={pin.path}
                        data-drop-folder-path={pin.path}
                        data-pin-item-path={pin.path}
                        onClick={() =>
                          setActiveView(
                            "folder",
                            findRootIdForPath(pin.path),
                            pin.path,
                          )
                        }
                        onMouseDown={(e) => {
                          if (e.button === 1) {
                            e.preventDefault();
                            openNewTab(
                              "folder",
                              findRootIdForPath(pin.path),
                              pin.path,
                            );
                          }
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            kind: "sidebar-folder",
                            sidebarFolder: {
                              path: pin.path,
                              name: pin.name,
                              isPinned: true,
                            },
                          });
                        }}
                        title={
                          isPinNativeDropOver
                            ? t.sidebar.dropToMoveHint
                            : pin.path
                        }
                        style={
                          isPinLiveDragging
                            ? { transform: `translateY(${liveReorder.dy}px)` }
                            : undefined
                        }
                        className={`group relative flex cursor-pointer select-none items-center gap-2 rounded-lg py-1.5 pl-6 pr-2.5 text-[13px] ${
                          isPinLiveDragging
                            ? "z-20 bg-white/95 font-medium text-neutral-900 shadow-md ring-1 ring-[#0072DE]/40 dark:bg-[#323232] dark:text-white"
                            : `transition ${
                                isPinNativeDropOver
                                  ? "bg-blue-500/20 ring-1 ring-blue-500"
                                  : isPinSelected
                                    ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
                                    : isAnyFolderDragging
                                      ? "text-neutral-700 dark:text-neutral-300"
                                      : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
                              }`
                        }`}
                      >
                        <button
                          type="button"
                          tabIndex={-1}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            startLiveReorder(e, "pin", pin.path);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          className={`absolute left-1.5 flex h-5 w-4 items-center justify-center rounded cursor-grab active:cursor-grabbing transition ${
                            isPinLiveDragging
                              ? "text-[#0072DE] opacity-100 dark:text-blue-400"
                              : isAnyFolderDragging
                                ? "pointer-events-none opacity-0"
                                : "text-neutral-400 opacity-0 hover:!opacity-100 hover:text-neutral-700 group-hover:opacity-75 dark:text-neutral-500 dark:hover:text-neutral-200"
                          }`}
                        >
                          <Equal className="h-3.5 w-3.5" />
                        </button>
                        <Folder className="h-4 w-4 shrink-0 stroke-[1.6] text-amber-500/90 dark:text-amber-400/90" />
                        <span className="min-w-0 flex-1 truncate">{pin.name}</span>
                        {!isAnyFolderDragging && (
                          <button
                            type="button"
                            title={t.sidebar.unpin}
                            onClick={(e) => {
                              e.stopPropagation();
                              unpinFolder(pin.path);
                            }}
                            className="hidden h-4 w-4 shrink-0 items-center justify-center rounded text-neutral-400 hover:text-rose-500 group-hover:flex"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            )}
          </div>
        )}

        {/* 5. Favorites */}
        <div className="space-y-0.5 pt-2">
          <button
            type="button"
            onClick={() => setActiveView("favorites")}
            title={sidebarCollapsed ? t.sidebar.favorites : undefined}
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] transition ${
              activeNav === "favorites"
                ? "bg-[#E4E4E4] font-medium text-neutral-900 dark:bg-[#383838] dark:text-white"
                : "text-neutral-700 hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
            }`}
          >
            <Heart className="h-4 w-4 shrink-0 stroke-[1.7]" />
            {!sidebarCollapsed && <span className="truncate">{t.sidebar.favorites}</span>}
          </button>
        </div>
      </nav>

      {/* Bottom Settings (clean, borderless) */}
      <div className="p-2">
        <button
          type="button"
          onClick={() => setSettingsOpen(true)}
          title={sidebarCollapsed ? t.sidebar.settings : undefined}
          className="flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] text-neutral-700 transition hover:bg-black/[0.04] dark:text-neutral-300 dark:hover:bg-white/[0.05]"
        >
          <Settings className="h-4 w-4 shrink-0 stroke-[1.7]" />
          {!sidebarCollapsed && (
            <>
              <span className="flex-1 truncate text-left">{t.sidebar.settings}</span>
              <span className="font-mono text-[10px] text-neutral-400 dark:text-neutral-500">
                v{appVersion}
              </span>
            </>
          )}
        </button>
      </div>
    </aside>
  );
}
