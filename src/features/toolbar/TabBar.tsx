import { useEffect, useRef, useState } from "react";
import {
  Copy,
  Folder,
  FolderOpen,
  Heart,
  Image as ImageIcon,
  Monitor,
  PlaySquare,
  Plus,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import { type GalleryTab, useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

function getTabLabel(tab: GalleryTab, t: ReturnType<typeof useT>): string {
  if (tab.nav === "this_pc") return t.sidebar.thisPc;
  if (tab.nav === "all") return t.sidebar.allMedia;
  if (tab.nav === "videos") return t.sidebar.videos;
  if (tab.nav === "favorites") return t.sidebar.favorites;
  if (tab.folderPath) {
    return tab.folderPath.split("\\").filter(Boolean).pop() || tab.folderPath;
  }
  return t.sidebar.folders;
}

function TabIcon({ tab }: { tab: GalleryTab }) {
  if (tab.nav === "this_pc") return <Monitor className="h-3.5 w-3.5 shrink-0" />;
  if (tab.nav === "all") return <ImageIcon className="h-3.5 w-3.5 shrink-0" />;
  if (tab.nav === "videos")
    return <PlaySquare className="h-3.5 w-3.5 shrink-0" />;
  if (tab.nav === "favorites")
    return <Heart className="h-3.5 w-3.5 shrink-0 text-rose-500" />;
  if (tab.tempFolderRoot) {
    return <FolderOpen className="h-3.5 w-3.5 shrink-0 text-amber-500" />;
  }
  return <Folder className="h-3.5 w-3.5 shrink-0 text-[#0072DE]" />;
}

export function TabBar() {
  const t = useT();
  const tabs = useAppStore((s) => s.tabs);
  const activeTabId = useAppStore((s) => s.activeTabId);
  const switchTab = useAppStore((s) => s.switchTab);
  const openNewTab = useAppStore((s) => s.openNewTab);
  const closeTab = useAppStore((s) => s.closeTab);
  const closeOtherTabs = useAppStore((s) => s.closeOtherTabs);
  const closeTabsToRight = useAppStore((s) => s.closeTabsToRight);
  const duplicateTab = useAppStore((s) => s.duplicateTab);
  const reorderTabs = useAppStore((s) => s.reorderTabs);
  const galleryContextMenu = useGalleryStore((s) => s.contextMenu);
  const setGalleryContextMenu = useGalleryStore((s) => s.setContextMenu);
  const nativeDropTargetTabId = useGalleryStore((s) => s.nativeDropTargetTabId);

  const barRef = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [dragState, setDragState] = useState<{
    tabId: string;
    dx: number;
  } | null>(null);
  const [tabMenu, setTabMenu] = useState<{
    tabId: string;
    x: number;
    y: number;
  } | null>(null);

  useEffect(() => {
    if (galleryContextMenu) {
      setTabMenu(null);
    }
  }, [galleryContextMenu]);

  useEffect(() => {
    if (!tabMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setTabMenu(null);
    };
    const onContextMenuCapture = (e: MouseEvent) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      setTabMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTabMenu(null);
    };
    const onBlur = () => setTabMenu(null);
    window.addEventListener("mousedown", onPointerDown, true);
    window.addEventListener("contextmenu", onContextMenuCapture, true);
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("mousedown", onPointerDown, true);
      window.removeEventListener("contextmenu", onContextMenuCapture, true);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("blur", onBlur);
    };
  }, [tabMenu]);

  const handleTabPointerDown = (
    e: React.PointerEvent<HTMLDivElement>,
    tabId: string,
  ) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest("button")) return;

    switchTab(tabId);
    if (useAppStore.getState().tabs.length <= 1) return;

    let originX = e.clientX;
    let dragging = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
    };

    const onPointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - originX;
      if (!dragging) {
        if (Math.abs(dx) < 5) return;
        dragging = true;
      }

      const bar = barRef.current;
      if (bar) {
        const curTabs = useAppStore.getState().tabs;
        const curIdx = curTabs.findIndex((tb) => tb.id === tabId);
        if (curIdx >= 0) {
          const tabEls = Array.from(
            bar.querySelectorAll<HTMLElement>("[data-tab-id]"),
          );
          const curEl = tabEls[curIdx];
          if (curEl) {
            const curRect = curEl.getBoundingClientRect();
            // Check right neighbor
            if (curIdx + 1 < tabEls.length) {
              const nextRect = tabEls[curIdx + 1].getBoundingClientRect();
              const nextMid = nextRect.left + nextRect.width / 2;
              if (ev.clientX > nextMid) {
                reorderTabs(curIdx, curIdx + 1);
                originX += nextRect.left - curRect.left;
              }
            }
            // Check left neighbor
            if (curIdx - 1 >= 0) {
              const prevRect = tabEls[curIdx - 1].getBoundingClientRect();
              const prevMid = prevRect.left + prevRect.width / 2;
              if (ev.clientX < prevMid) {
                reorderTabs(curIdx, curIdx - 1);
                originX += prevRect.left - curRect.left;
              }
            }
          }
        }
      }

      setDragState({ tabId, dx: ev.clientX - originX });
    };

    const onPointerUp = () => {
      cleanup();
      setDragState(null);
    };

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    window.addEventListener("pointercancel", onPointerUp);
  };

  return (
    <div
      ref={barRef}
      className="flex h-9 shrink-0 items-end gap-1 overflow-x-auto border-b border-black/[0.06] bg-[#EFEFEF] px-2 pt-1 dark:border-white/[0.06] dark:bg-[#1A1A1A]"
    >
      {tabs.map((tab) => {
        const isActive = tab.id === activeTabId;
        const isDragging = dragState?.tabId === tab.id;
        const isDropTarget = nativeDropTargetTabId === tab.id;
        const label = getTabLabel(tab, t);
        return (
          <div
            key={tab.id}
            data-tab-id={tab.id}
            role="tab"
            aria-selected={isActive}
            title={tab.folderPath ?? label}
            onPointerDown={(e) => handleTabPointerDown(e, tab.id)}
            onMouseDown={(e) => {
              if (e.button === 1) {
                e.preventDefault();
                closeTab(tab.id);
              }
            }}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setGalleryContextMenu(null);
              const menuW = 228;
              const menuH = 160;
              const x = Math.min(e.clientX, window.innerWidth - menuW - 8);
              const y = Math.min(e.clientY, window.innerHeight - menuH - 8);
              setTabMenu({
                tabId: tab.id,
                x: Math.max(8, x),
                y: Math.max(8, y),
              });
            }}
            style={
              isDragging
                ? { transform: `translateX(${dragState.dx}px)` }
                : undefined
            }
            className={`group relative flex h-8 min-w-[64px] max-w-[180px] flex-1 basis-0 cursor-pointer select-none items-center gap-1.5 rounded-t-lg px-2.5 text-xs ${
              isDragging
                ? "z-20 bg-white text-neutral-900 shadow-md dark:bg-[#2A2A2A] dark:text-white"
                : isDropTarget
                  ? "z-20 bg-[#0072DE]/15 text-[#0072DE] ring-2 ring-[#0072DE] ring-inset transition-colors dark:bg-blue-500/20 dark:text-blue-300"
                  : isActive
                    ? "z-10 bg-white text-neutral-900 shadow-2xs transition-colors dark:bg-[#202020] dark:text-white"
                    : "text-neutral-600 transition-colors hover:bg-black/[0.05] hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.06] dark:hover:text-neutral-100"
            }`}
          >
            <TabIcon tab={tab} />
            <span className="min-w-0 flex-1 truncate">{label}</span>
            {tab.tempFolderRoot && (
              <span className="shrink-0 rounded bg-amber-500/15 px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-amber-700 dark:text-amber-300">
                {t.toolbar.tempBadgeShort}
              </span>
            )}
            <button
              type="button"
              title={t.tabs.closeTab}
              onClick={(e) => {
                e.stopPropagation();
                closeTab(tab.id);
              }}
              className={`flex h-4 w-4 shrink-0 items-center justify-center rounded transition hover:bg-black/10 dark:hover:bg-white/15 ${
                isActive
                  ? "opacity-75 hover:opacity-100"
                  : "opacity-55 group-hover:opacity-90 hover:opacity-100"
              }`}
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        );
      })}

      <button
        type="button"
        title={t.tabs.newTab}
        onClick={() => openNewTab("this_pc")}
        className="mb-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-600 transition hover:bg-black/[0.07] hover:text-neutral-900 dark:text-neutral-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
      >
        <Plus className="h-3.5 w-3.5" />
      </button>

      {tabMenu && (() => {
        const menuIdx = tabs.findIndex((tb) => tb.id === tabMenu.tabId);
        if (menuIdx < 0) return null;
        const canCloseOthers = tabs.length > 1;
        const canCloseRight = menuIdx < tabs.length - 1;
        return (
          <div
            ref={menuRef}
            role="menu"
            style={{ left: tabMenu.x, top: tabMenu.y }}
            onContextMenu={(e) => e.preventDefault()}
            className="fixed z-50 w-[228px] rounded-xl border border-black/[0.08] bg-white/95 p-1.5 text-[13px] text-neutral-900 shadow-xl backdrop-blur-md dark:border-white/[0.1] dark:bg-[#2B2B2B]/95 dark:text-neutral-100"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeTab(tabMenu.tabId);
                setTabMenu(null);
              }}
              className="flex w-full items-center justify-between gap-3 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            >
              <span className="flex items-center gap-2.5">
                <X className="h-4 w-4 text-neutral-600 dark:text-neutral-300" />
                <span>{t.tabs.closeTabLabel}</span>
              </span>
              <span className="text-[11px] text-neutral-400 dark:text-neutral-500">
                Ctrl+W
              </span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!canCloseOthers}
              onClick={() => {
                closeOtherTabs(tabMenu.tabId);
                setTabMenu(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/[0.06] disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-white/[0.08]"
            >
              <span className="h-4 w-4 shrink-0" />
              <span>{t.tabs.closeOtherTabs}</span>
            </button>

            <button
              type="button"
              role="menuitem"
              disabled={!canCloseRight}
              onClick={() => {
                closeTabsToRight(tabMenu.tabId);
                setTabMenu(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/[0.06] disabled:pointer-events-none disabled:opacity-40 dark:hover:bg-white/[0.08]"
            >
              <span className="h-4 w-4 shrink-0" />
              <span>{t.tabs.closeTabsToRight}</span>
            </button>

            <div className="my-1 h-px bg-black/[0.06] dark:bg-white/[0.08]" />

            <button
              type="button"
              role="menuitem"
              onClick={() => {
                duplicateTab(tabMenu.tabId);
                setTabMenu(null);
              }}
              className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-left transition hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
            >
              <Copy className="h-4 w-4 text-neutral-600 dark:text-neutral-300" />
              <span>{t.tabs.duplicateTab}</span>
            </button>
          </div>
        );
      })()}
    </div>
  );
}
