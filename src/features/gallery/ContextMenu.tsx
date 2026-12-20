import { useEffect, useRef } from "react";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  ChevronsUpDown,
  ClipboardPaste,
  Copy,
  Edit3,
  ExternalLink,
  FolderInput,
  FolderOutput,
  FolderPlus,
  FolderSearch,
  Heart,
  Info,
  Link2,
  Maximize2,
  PackageOpen,
  Pin,
  PinOff,
  PlusSquare,
  Redo2,
  Scissors,
  Trash2,
  Undo2,
} from "lucide-react";
import { useT } from "@/i18n";
import { orderSelectedEntries } from "@/lib/pathSelection";
import {
  winOpenDefaultApp,
  winOpenProperties,
  winRevealInExplorer,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

export function ContextMenu() {
  const t = useT();
  const activeTabId = useAppStore((s) => s.activeTabId);
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);
  const sidebarExpandedFolders = useAppStore((s) => s.sidebarExpandedFolders);
  const pinnedFolders = useAppStore((s) => s.pinnedFolders);
  const pinFolder = useAppStore((s) => s.pinFolder);
  const unpinFolder = useAppStore((s) => s.unpinFolder);
  const openNewTab = useAppStore((s) => s.openNewTab);

  const folders = useGalleryStore((s) => s.folders);
  const items = useGalleryStore((s) => s.items);
  const subfolders = useGalleryStore((s) => s.subfolders);
  const archives = useGalleryStore((s) => s.archives);
  const selectedPaths = useGalleryStore((s) => s.selectedPaths);
  const undoState = useGalleryStore((s) => s.undoState);
  const undoAction = useGalleryStore((s) => s.undoAction);
  const redoAction = useGalleryStore((s) => s.redoAction);
  const contextMenu = useGalleryStore((s) => s.contextMenu);
  const setContextMenu = useGalleryStore((s) => s.setContextMenu);
  const setLightboxIndex = useGalleryStore((s) => s.setLightboxIndex);
  const toggleFolderExpanded = useGalleryStore((s) => s.toggleFolderExpanded);
  const expandAllThisPcFolders = useGalleryStore(
    (s) => s.expandAllThisPcFolders,
  );
  const collapseAllThisPcFolders = useGalleryStore(
    (s) => s.collapseAllThisPcFolders,
  );
  const copyPaths = useGalleryStore((s) => s.copyPaths);
  const cutSelectedPaths = useGalleryStore((s) => s.cutSelectedPaths);
  const pasteInto = useGalleryStore((s) => s.pasteInto);
  const toggleFavoritePaths = useGalleryStore((s) => s.toggleFavoritePaths);
  const setRenameTarget = useGalleryStore((s) => s.setRenameTarget);
  const setNewFolderParent = useGalleryStore((s) => s.setNewFolderParent);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const setFolderPicker = useGalleryStore((s) => s.setFolderPicker);
  const extractArchivePaths = useGalleryStore((s) => s.extractArchivePaths);
  const showToast = useGalleryStore((s) => s.showToast);

  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setContextMenu(null);
  }, [activeTabId, activeNav, activeFolderPath, setContextMenu]);

  useEffect(() => {
    if (!contextMenu) return;
    const isInsideMenu = (target: EventTarget | null) =>
      target instanceof Node && !!menuRef.current?.contains(target);
    const onPointerOrMouseDown = (e: Event) => {
      if (isInsideMenu(e.target)) return;
      setContextMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setContextMenu(null);
      }
    };
    const onScroll = (e: Event) => {
      if (isInsideMenu(e.target)) return;
      setContextMenu(null);
    };
    const onBlur = () => setContextMenu(null);

    window.addEventListener("pointerdown", onPointerOrMouseDown, true);
    window.addEventListener("mousedown", onPointerOrMouseDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onPointerOrMouseDown, true);
      window.removeEventListener("mousedown", onPointerOrMouseDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [contextMenu, setContextMenu]);

  if (!contextMenu) return null;

  const menuWidth = 240;
  const menuHeight = 420;
  const left = Math.min(contextMenu.x, window.innerWidth - menuWidth - 12);
  const top = Math.min(contextMenu.y, window.innerHeight - menuHeight - 12);

  const selectedArray =
    selectedPaths.size > 0
      ? [...selectedPaths]
      : contextMenu.item
        ? [contextMenu.item.path]
        : contextMenu.archive
          ? [contextMenu.archive.path]
          : [];
  const archiveTargets =
    contextMenu.kind === "archive" && contextMenu.archive
      ? selectedPaths.has(contextMenu.archive.path)
        ? archives
            .filter((a) => selectedPaths.has(a.path))
            .map((a) => a.path)
        : [contextMenu.archive.path]
      : [];
  const archiveTargetSet = new Set(archiveTargets);
  const anyArchiveUnfavorited =
    archiveTargets.length > 0 &&
    archives.some(
      (a) => archiveTargetSet.has(a.path) && !a.isFavorite,
    );
  const primaryPath =
    contextMenu.item?.path ??
    contextMenu.subfolder?.path ??
    contextMenu.archive?.path ??
    selectedArray[0];
  const primaryName =
    contextMenu.item?.name ??
    contextMenu.subfolder?.name ??
    contextMenu.archive?.name ??
    "";

  const anyUnfavorited =
    selectedPaths.size > 0
      ? items.some((it) => selectedPaths.has(it.path) && !it.isFavorite)
      : contextMenu.item
        ? !contextMenu.item.isFavorite
        : false;

  const copyPathsAsText = async (paths: string[]) => {
    const clean = paths.filter(Boolean);
    if (clean.length === 0) return;
    const text = clean.map((p) => `"${p}"`).join("\r\n");
    await navigator.clipboard.writeText(text);
    showToast(t.toasts.pathCopied);
  };

  const runAndClose = (fn: () => void | Promise<void>) => {
    setContextMenu(null);
    void fn();
  };

  const isPathPinned = (p?: string) =>
    !!p && pinnedFolders.some((pf) => pf.path.toLowerCase() === p.toLowerCase());

  const matchingRootForSubfolder =
    contextMenu.kind === "subfolder" && contextMenu.subfolder
      ? folders.find(
          (f) =>
            f.path.toLowerCase() === contextMenu.subfolder!.path.toLowerCase(),
        )
      : undefined;

  return (
    <div
      ref={menuRef}
      style={{ left: Math.max(8, left), top: Math.max(8, top), width: menuWidth }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 rounded-2xl border border-neutral-200 bg-white/95 p-1.5 text-xs shadow-2xl backdrop-blur dark:border-[#3D3D3D] dark:bg-[#2B2B2B]/95"
    >
      {contextMenu.kind === "sidebar-this-pc" ? (
        <>
          <button
            type="button"
            disabled={folders.length === 0}
            onClick={() => runAndClose(() => expandAllThisPcFolders())}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 disabled:pointer-events-none disabled:opacity-40 dark:text-neutral-100 dark:hover:bg-[#383838]"
          >
            <ChevronsUpDown className="h-3.5 w-3.5 text-neutral-500" />
            <span>{t.actions.expandAll}</span>
          </button>

          <button
            type="button"
            disabled={!Object.values(sidebarExpandedFolders).some(Boolean)}
            onClick={() => runAndClose(() => collapseAllThisPcFolders())}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 disabled:pointer-events-none disabled:opacity-40 dark:text-neutral-100 dark:hover:bg-[#383838]"
          >
            <ChevronsDownUp className="h-3.5 w-3.5 text-neutral-500" />
            <span>{t.actions.collapseAll}</span>
          </button>

          <div className="my-1 border-t border-neutral-200 dark:border-[#3D3D3D]" />

          <button
            type="button"
            onClick={() =>
              runAndClose(() => {
                openNewTab("this_pc");
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-[#383838]"
          >
            <PlusSquare className="h-3.5 w-3.5 text-[#0072DE]" />
            <span>{t.actions.openInNewTab}</span>
          </button>
        </>
      ) : contextMenu.kind === "sidebar-folder" && contextMenu.sidebarFolder ? (
        <>
          {contextMenu.sidebarFolder.canExpand && (
            <button
              type="button"
              onClick={() =>
                runAndClose(() =>
                  toggleFolderExpanded(contextMenu.sidebarFolder!.path),
                )
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-[#383838]"
            >
              {contextMenu.sidebarFolder.isExpanded ? (
                <>
                  <ChevronRight className="h-3.5 w-3.5 text-neutral-500" />
                  <span>{t.actions.collapseFolder}</span>
                </>
              ) : (
                <>
                  <ChevronDown className="h-3.5 w-3.5 text-neutral-500" />
                  <span>{t.actions.expandFolder}</span>
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              runAndClose(() => {
                openNewTab(
                  "folder",
                  contextMenu.sidebarFolder!.rootId ?? null,
                  contextMenu.sidebarFolder!.path,
                );
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-[#383838]"
          >
            <PlusSquare className="h-3.5 w-3.5 text-[#0072DE]" />
            <span>{t.actions.openInNewTab}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                winOpenDefaultApp(contextMenu.sidebarFolder!.path),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-[#383838]"
          >
            <FolderSearch className="h-3.5 w-3.5 text-[#0072DE]" />
            <span>{t.actions.revealExplorer}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                copyPathsAsText([contextMenu.sidebarFolder!.path]),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
          >
            <Link2 className="h-3.5 w-3.5" />
            <span>{t.actions.copyPath}</span>
          </button>

          {isPathPinned(contextMenu.sidebarFolder.path) ? (
            <button
              type="button"
              onClick={() =>
                runAndClose(() =>
                  unpinFolder(contextMenu.sidebarFolder!.path),
                )
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
            >
              <PinOff className="h-3.5 w-3.5" />
              <span>{t.actions.unpinFolder}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                runAndClose(() =>
                  pinFolder(
                    contextMenu.sidebarFolder!.path,
                    contextMenu.sidebarFolder!.name,
                  ),
                )
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
            >
              <Pin className="h-3.5 w-3.5 text-amber-500" />
              <span>{t.actions.pinFolder}</span>
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              runAndClose(async () => {
                await pasteInto(contextMenu.sidebarFolder!.path);
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
          >
            <ClipboardPaste className="h-3.5 w-3.5" />
            <span>{t.actions.paste}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                setNewFolderParent(contextMenu.sidebarFolder!.path),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
          >
            <FolderPlus className="h-3.5 w-3.5 text-amber-500" />
            <span>{t.actions.newFolder}</span>
          </button>

          <div className="my-1 border-t border-neutral-200 dark:border-[#3D3D3D]" />

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                winOpenProperties(contextMenu.sidebarFolder!.path),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-[#383838]"
          >
            <Info className="h-3.5 w-3.5" />
            <span>{t.actions.properties}</span>
          </button>

          {contextMenu.sidebarFolder.isRoot &&
            contextMenu.sidebarFolder.rootId && (
              <>
                <div className="my-1 border-t border-neutral-200 dark:border-[#3D3D3D]" />
                <button
                  type="button"
                  onClick={() =>
                    runAndClose(() =>
                      setConfirmDelete({
                        kind: "remove_roots",
                        folderIds: [contextMenu.sidebarFolder!.rootId!],
                        names: [contextMenu.sidebarFolder!.name],
                      }),
                    )
                  }
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-500/10"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>{t.sidebar.removeFolder}</span>
                </button>
              </>
            )}
        </>
      ) : (
        <>
      {contextMenu.kind === "media" && contextMenu.item && (
        <>
          <button
            type="button"
            onClick={() =>
              runAndClose(() => {
                const idx = items.findIndex(
                  (i) => i.path === contextMenu.item?.path,
                );
                if (idx >= 0) setLightboxIndex(idx);
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <Maximize2 className="h-3.5 w-3.5 text-blue-500" />
            <span>{t.actions.open}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                toggleFavoritePaths(selectedArray, anyUnfavorited),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                anyUnfavorited ? "text-rose-500" : "fill-rose-500 text-rose-500"
              }`}
            />
            <span>
              {anyUnfavorited ? t.actions.favorite : t.actions.unfavorite}
            </span>
          </button>

          <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
        </>
      )}

      {contextMenu.kind === "subfolder" && contextMenu.subfolder && (
        <>
          <button
            type="button"
            onClick={() =>
              runAndClose(() => {
                const sub = contextMenu.subfolder!;
                const root = folders.find(
                  (f) => f.path.toLowerCase() === sub.path.toLowerCase(),
                );
                openNewTab("folder", root?.id ?? null, sub.path);
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <PlusSquare className="h-3.5 w-3.5 text-[#0072DE]" />
            <span>{t.actions.openInNewTab}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                toggleFavoritePaths(
                  [contextMenu.subfolder!.path],
                  !contextMenu.subfolder!.isFavorite,
                ),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                contextMenu.subfolder.isFavorite
                  ? "fill-rose-500 text-rose-500"
                  : "text-rose-500"
              }`}
            />
            <span>
              {contextMenu.subfolder.isFavorite
                ? t.actions.unfavorite
                : t.actions.favorite}
            </span>
          </button>

          <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
        </>
      )}

      {contextMenu.kind === "archive" && contextMenu.archive && (
        <>
          <button
            type="button"
            onClick={() =>
              runAndClose(async () => {
                showToast(
                  t.toasts.extracting.replace(
                    "{count}",
                    String(archiveTargets.length),
                  ),
                );
                try {
                  const ok = await extractArchivePaths(archiveTargets, false);
                  if (ok) {
                    showToast(
                      t.toasts.extracted.replace(
                        "{count}",
                        String(archiveTargets.length),
                      ),
                    );
                  }
                } catch (err) {
                  const msg = String(err);
                  showToast(
                    msg.includes("ARCHIVE_PASSWORD_UNSUPPORTED")
                      ? t.dialogs.extractPasswordNeedsTool
                      : msg,
                    "error",
                  );
                }
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <PackageOpen className="h-3.5 w-3.5 text-amber-500" />
            <span>{t.actions.extractHere}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(async () => {
                showToast(
                  t.toasts.extracting.replace(
                    "{count}",
                    String(archiveTargets.length),
                  ),
                );
                try {
                  const ok = await extractArchivePaths(archiveTargets, true);
                  if (ok) {
                    showToast(
                      t.toasts.extracted.replace(
                        "{count}",
                        String(archiveTargets.length),
                      ),
                    );
                  }
                } catch (err) {
                  const msg = String(err);
                  showToast(
                    msg.includes("ARCHIVE_PASSWORD_UNSUPPORTED")
                      ? t.dialogs.extractPasswordNeedsTool
                      : msg,
                    "error",
                  );
                }
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left font-medium text-neutral-800 hover:bg-neutral-100 dark:text-neutral-100 dark:hover:bg-neutral-800"
          >
            <FolderOutput className="h-3.5 w-3.5 text-[#0072DE]" />
            <span>{t.actions.extractToFolder}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(() =>
                toggleFavoritePaths(archiveTargets, anyArchiveUnfavorited),
              )
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Heart
              className={`h-3.5 w-3.5 ${
                anyArchiveUnfavorited
                  ? "text-rose-500"
                  : "fill-rose-500 text-rose-500"
              }`}
            />
            <span>
              {anyArchiveUnfavorited
                ? t.actions.favorite
                : t.actions.unfavorite}
            </span>
          </button>

          <div className="my-1 border-t border-neutral-200 dark:border-[#3D3D3D]" />
        </>
      )}

      {(contextMenu.kind === "media" ||
        contextMenu.kind === "subfolder" ||
        contextMenu.kind === "archive") && (
        <>
          <button
            type="button"
            onClick={() =>
              runAndClose(async () => {
                const targets =
                  contextMenu.kind === "subfolder" && contextMenu.subfolder
                    ? [contextMenu.subfolder.path]
                    : contextMenu.kind === "archive"
                      ? archiveTargets
                      : selectedArray;
                await copyPaths(targets);
                showToast(
                  t.toasts.copied.replace("{count}", String(targets.length)),
                );
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Copy className="h-3.5 w-3.5" />
            <span>{t.actions.copy}</span>
          </button>

          <button
            type="button"
            onClick={() =>
              runAndClose(async () => {
                const targets =
                  contextMenu.kind === "subfolder" && contextMenu.subfolder
                    ? [contextMenu.subfolder.path]
                    : contextMenu.kind === "archive"
                      ? archiveTargets
                      : selectedArray;
                await cutSelectedPaths(targets);
                showToast(
                  t.toasts.cut.replace("{count}", String(targets.length)),
                );
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Scissors className="h-3.5 w-3.5" />
            <span>{t.actions.cut}</span>
          </button>
        </>
      )}

      <button
        type="button"
        onClick={() =>
          runAndClose(async () => {
            await pasteInto(
              contextMenu.kind === "subfolder" && contextMenu.subfolder
                ? contextMenu.subfolder.path
                : undefined,
            );
          })
        }
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
      >
        <ClipboardPaste className="h-3.5 w-3.5" />
        <span>{t.actions.paste}</span>
      </button>

      {contextMenu.kind === "empty" && (
        <>
          <button
            type="button"
            disabled={!undoState.canUndo}
            onClick={() =>
              runAndClose(async () => {
                try {
                  const outcome = await undoAction();
                  if (!outcome) return;
                  showToast(
                    t.toasts.undone
                      .replace("{action}", t.actions.undoKinds[outcome.actionKind])
                      .replace("{count}", String(outcome.count)),
                  );
                } catch (err) {
                  showToast(String(err), "error");
                }
              })
            }
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 disabled:pointer-events-none disabled:opacity-40 dark:text-neutral-200 dark:hover:bg-neutral-800"
          >
            <Undo2 className="h-3.5 w-3.5" />
            <span className="truncate">
              {undoState.canUndo && undoState.undoKind
                ? `${t.actions.undo} ${t.actions.undoKinds[undoState.undoKind]} (Ctrl+Z)`
                : `${t.actions.undo} (Ctrl+Z)`}
            </span>
          </button>

          {undoState.canRedo && (
            <button
              type="button"
              onClick={() =>
                runAndClose(async () => {
                  try {
                    const outcome = await redoAction();
                    if (!outcome) return;
                    showToast(
                      t.toasts.redone
                        .replace("{action}", t.actions.undoKinds[outcome.actionKind])
                        .replace("{count}", String(outcome.count)),
                    );
                  } catch (err) {
                    showToast(String(err), "error");
                  }
                })
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Redo2 className="h-3.5 w-3.5" />
              <span className="truncate">
                {undoState.redoKind
                  ? `${t.actions.redo} ${t.actions.undoKinds[undoState.redoKind]} (Ctrl+Y)`
                  : `${t.actions.redo} (Ctrl+Y)`}
              </span>
            </button>
          )}

          <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />
        </>
      )}

      {activeNav === "folder" && activeFolderPath && (
        <button
          type="button"
          onClick={() =>
            runAndClose(() => setNewFolderParent(activeFolderPath))
          }
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
        >
          <FolderPlus className="h-3.5 w-3.5 text-amber-500" />
          <span>{t.actions.newFolder}</span>
        </button>
      )}

      {(contextMenu.kind === "media" ||
        contextMenu.kind === "subfolder" ||
        contextMenu.kind === "archive") &&
        primaryPath && (
          <>
            <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />

            {contextMenu.kind === "media" && (
              <button
                type="button"
                onClick={() =>
                  runAndClose(() =>
                    setFolderPicker({ mode: "move", paths: selectedArray }),
                  )
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <FolderInput className="h-3.5 w-3.5" />
                <span>{t.actions.moveTo}</span>
              </button>
            )}

            {(selectedArray.length === 1 ||
              (selectedArray.length > 1 && activeNav !== "this_pc") ||
              contextMenu.kind === "subfolder" ||
              contextMenu.kind === "archive") && (
              <button
                type="button"
                onClick={() =>
                  runAndClose(() => {
                    const ordered =
                      selectedArray.length > 1 && activeNav !== "this_pc"
                        ? orderSelectedEntries(
                            selectedPaths,
                            archives,
                            subfolders,
                            items,
                            true,
                          )
                        : [];
                    if (ordered.length > 1) {
                      setRenameTarget({
                        path: ordered[0].path,
                        currentName: ordered[0].name,
                        paths: ordered.map((x) => x.path),
                      });
                    } else {
                      setRenameTarget({
                        path: primaryPath,
                        currentName: primaryName,
                      });
                    }
                  })
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <Edit3 className="h-3.5 w-3.5" />
                <span>{t.actions.rename}</span>
              </button>
            )}

            <button
              type="button"
              onClick={() =>
                runAndClose(() => winRevealInExplorer(primaryPath))
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <FolderSearch className="h-3.5 w-3.5" />
              <span>{t.actions.revealExplorer}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                runAndClose(() => {
                  const targets =
                    contextMenu.kind === "subfolder" && contextMenu.subfolder
                      ? [contextMenu.subfolder.path]
                      : contextMenu.kind === "archive"
                        ? archiveTargets
                        : selectedArray.length > 0
                          ? selectedArray
                          : [primaryPath];
                  return copyPathsAsText(targets);
                })
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Link2 className="h-3.5 w-3.5" />
              <span>{t.actions.copyPath}</span>
            </button>

            {(contextMenu.kind === "media" ||
              contextMenu.kind === "archive") && (
              <button
                type="button"
                onClick={() =>
                  runAndClose(() => winOpenDefaultApp(primaryPath))
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{t.actions.openDefaultApp}</span>
              </button>
            )}

            {contextMenu.kind === "subfolder" && contextMenu.subfolder && (
              isPathPinned(contextMenu.subfolder.path) ? (
                <button
                  type="button"
                  onClick={() =>
                    runAndClose(() => unpinFolder(contextMenu.subfolder!.path))
                  }
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <PinOff className="h-3.5 w-3.5" />
                  <span>{t.actions.unpinFolder}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    runAndClose(() =>
                      pinFolder(
                        contextMenu.subfolder!.path,
                        contextMenu.subfolder!.name,
                      ),
                    )
                  }
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
                >
                  <Pin className="h-3.5 w-3.5 text-amber-500" />
                  <span>{t.actions.pinFolder}</span>
                </button>
              )
            )}

            <button
              type="button"
              onClick={() =>
                runAndClose(() => winOpenProperties(primaryPath))
              }
              className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-700 hover:bg-neutral-100 dark:text-neutral-200 dark:hover:bg-neutral-800"
            >
              <Info className="h-3.5 w-3.5" />
              <span>{t.actions.properties}</span>
            </button>

            <div className="my-1 border-t border-neutral-200 dark:border-neutral-800" />

            {matchingRootForSubfolder ? (
              <button
                type="button"
                onClick={() =>
                  runAndClose(() =>
                    setConfirmDelete({
                      kind: "remove_roots",
                      folderIds: [matchingRootForSubfolder.id],
                      names: [matchingRootForSubfolder.name],
                    }),
                  )
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t.sidebar.removeFolder}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={(e) =>
                  runAndClose(() => {
                    const targets =
                      contextMenu.kind === "subfolder" && contextMenu.subfolder
                        ? [contextMenu.subfolder.path]
                        : contextMenu.kind === "archive"
                          ? archiveTargets
                          : selectedArray;
                    setConfirmDelete({
                      kind: e.shiftKey ? "permanent" : "recycle",
                      paths: targets,
                    });
                  })
                }
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>{t.actions.deleteRecycle}</span>
              </button>
            )}
          </>
        )}
        </>
      )}
    </div>
  );
}
