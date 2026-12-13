import type { RefObject } from "react";
import {
  Copy,
  Edit3,
  ExternalLink,
  FolderSearch,
  Image as ImageIcon,
  Info,
  Printer,
  Scissors,
  Trash2,
} from "lucide-react";
import { useT } from "@/i18n";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import {
  type MediaItem,
  winOpenDefaultApp,
  winOpenProperties,
  winRevealInExplorer,
} from "@/lib/tauri";

interface LightboxInfoDrawerProps {
  item: MediaItem;
  language: "vi" | "en";
}

export function LightboxInfoDrawer({ item, language }: LightboxInfoDrawerProps) {
  const t = useT();
  return (
    <aside className="z-30 mt-13 w-80 shrink-0 overflow-y-auto border-l border-neutral-200 bg-white p-5 text-xs dark:border-[#3D3D3D] dark:bg-[#272727]">
      <h3 className="text-sm font-semibold text-neutral-900 dark:text-white">
        {t.lightbox.meta.title}
      </h3>
      <dl className="mt-4 space-y-3">
        <div>
          <dt className="text-neutral-400">{t.lightbox.meta.fileName}</dt>
          <dd className="mt-0.5 select-text break-all font-medium text-neutral-900 dark:text-neutral-100">
            {item.name}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-400">{t.lightbox.meta.path}</dt>
          <dd className="mt-0.5 select-text break-all font-mono text-[11px] text-neutral-600 dark:text-neutral-300">
            {item.path}
          </dd>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <dt className="text-neutral-400">{t.lightbox.meta.format}</dt>
            <dd className="mt-0.5 font-mono uppercase text-neutral-900 dark:text-neutral-100">
              .{item.ext}
            </dd>
          </div>
          <div>
            <dt className="text-neutral-400">{t.lightbox.meta.size}</dt>
            <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
              {formatBytes(item.size)}
            </dd>
          </div>
        </div>
        {(item.width || item.height) && (
          <div>
            <dt className="text-neutral-400">{t.lightbox.meta.resolution}</dt>
            <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
              {item.width} × {item.height}
            </dd>
          </div>
        )}
        {item.durationMs && (
          <div>
            <dt className="text-neutral-400">{t.lightbox.meta.duration}</dt>
            <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
              {formatDuration(item.durationMs)}
            </dd>
          </div>
        )}
        <div>
          <dt className="text-neutral-400">{t.lightbox.meta.dateTaken}</dt>
          <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
            {formatDateTime(item.takenAt, language)}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-400">{t.lightbox.meta.dateModified}</dt>
          <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
            {formatDateTime(item.modifiedAt, language)}
          </dd>
        </div>
        <div>
          <dt className="text-neutral-400">{t.lightbox.meta.dateCreated}</dt>
          <dd className="mt-0.5 text-neutral-900 dark:text-neutral-100">
            {formatDateTime(item.createdAt, language)}
          </dd>
        </div>
      </dl>
    </aside>
  );
}

interface LightboxContextMenuProps {
  ctxMenu: { x: number; y: number };
  ctxMenuRef: RefObject<HTMLDivElement | null>;
  menuWidth: number;
  menuHeight: number;
  item: MediaItem;
  isVideo: boolean;
  onClose: () => void;
  onCopy: () => Promise<void>;
  onCut: () => Promise<void>;
  onRename: () => void;
  onDelete: () => void;
  onSetWallpaper: () => Promise<void>;
  onToggleInfo: () => void;
  onPrint: () => Promise<void>;
}

export function LightboxContextMenu({
  ctxMenu,
  ctxMenuRef,
  menuWidth,
  menuHeight,
  item,
  isVideo,
  onClose,
  onCopy,
  onCut,
  onRename,
  onDelete,
  onSetWallpaper,
  onToggleInfo,
  onPrint,
}: LightboxContextMenuProps) {
  const t = useT();
  return (
    <div
      ref={ctxMenuRef}
      style={{
        left: Math.max(8, Math.min(ctxMenu.x, window.innerWidth - menuWidth - 12)),
        top: Math.max(8, Math.min(ctxMenu.y, window.innerHeight - menuHeight - 12)),
        width: menuWidth,
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-50 rounded-2xl border border-black/[0.06] bg-white p-1.5 text-[13px] shadow-2xl dark:border-white/10 dark:bg-[#2D2D2D]"
    >
      <button
        type="button"
        onClick={async () => {
          onClose();
          await onCopy();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Copy className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.copy}</span>
      </button>

      <button
        type="button"
        onClick={async () => {
          onClose();
          await onCut();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Scissors className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.cut}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          onRename();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Edit3 className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.rename}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          onDelete();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
      >
        <Trash2 className="h-4 w-4" />
        <span>{t.actions.deleteRecycle}</span>
      </button>

      <div className="my-1 border-t border-neutral-200/80 dark:border-[#3D3D3D]" />

      {!isVideo && (
        <button
          type="button"
          onClick={() => {
            onClose();
            void onSetWallpaper();
          }}
          className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
        >
          <ImageIcon className="h-4 w-4 text-neutral-500" />
          <span>{t.actions.setAsWallpaper}</span>
        </button>
      )}

      <button
        type="button"
        onClick={() => {
          onClose();
          void winRevealInExplorer(item.path);
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <FolderSearch className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.revealExplorer}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          void winOpenDefaultApp(item.path);
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <ExternalLink className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.openDefaultApp}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          onToggleInfo();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Info className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.details}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          void onPrint();
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Printer className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.print}</span>
      </button>

      <button
        type="button"
        onClick={() => {
          onClose();
          void winOpenProperties(item.path);
        }}
        className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
      >
        <Info className="h-4 w-4 text-neutral-500" />
        <span>{t.actions.properties}</span>
      </button>
    </div>
  );
}
