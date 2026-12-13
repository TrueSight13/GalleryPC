import { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  FolderSearch,
  Heart,
  Maximize2,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import { formatBytes } from "@/lib/format";
import { getMediaUrl, getThumbUrl, winRevealInExplorer } from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

export function QuickLookModal() {
  const t = useT();
  const videoVolume = useAppStore((s) => s.videoVolume);
  const videoMuted = useAppStore((s) => s.videoMuted);
  const items = useGalleryStore((s) => s.items);
  const quickLookIndex = useGalleryStore((s) => s.quickLookIndex);
  const setQuickLookIndex = useGalleryStore((s) => s.setQuickLookIndex);
  const setLightboxIndex = useGalleryStore((s) => s.setLightboxIndex);
  const selectSingle = useGalleryStore((s) => s.selectSingle);
  const toggleFavoritePaths = useGalleryStore((s) => s.toggleFavoritePaths);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const confirmDelete = useGalleryStore((s) => s.confirmDelete);

  const [fullLoaded, setFullLoaded] = useState(false);

  const item =
    quickLookIndex !== null && items[quickLookIndex]
      ? items[quickLookIndex]
      : null;

  useEffect(() => {
    setFullLoaded(false);
  }, [item?.path]);

  // Preload neighbor images for instant arrow stepping
  useEffect(() => {
    if (quickLookIndex === null) return;
    const preloaded: HTMLImageElement[] = [];
    for (const off of [-1, 1]) {
      const candidate = items[quickLookIndex + off];
      if (candidate && candidate.mediaType === "image") {
        const img = new window.Image();
        img.src = getMediaUrl(candidate.path);
        preloaded.push(img);
      }
    }
    return () => {
      preloaded.length = 0;
    };
  }, [quickLookIndex, items]);

  useEffect(() => {
    if (!item || quickLookIndex === null || confirmDelete !== null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.key === " " || e.code === "Space" || e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setQuickLookIndex(null);
      } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
        e.preventDefault();
        e.stopPropagation();
        if (quickLookIndex > 0) {
          const next = quickLookIndex - 1;
          setQuickLookIndex(next);
          selectSingle(items[next].path, next);
        }
      } else if (e.key === "ArrowRight" || e.key === "ArrowDown") {
        e.preventDefault();
        e.stopPropagation();
        if (quickLookIndex < items.length - 1) {
          const next = quickLookIndex + 1;
          setQuickLookIndex(next);
          selectSingle(items[next].path, next);
        }
      } else if (e.key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        const idx = quickLookIndex;
        setQuickLookIndex(null);
        setLightboxIndex(idx);
      } else if (e.key === "Delete") {
        e.preventDefault();
        e.stopPropagation();
        setConfirmDelete({
          kind: e.shiftKey ? "permanent" : "recycle",
          paths: [item.path],
        });
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        setQuickLookIndex(null);
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [
    item,
    quickLookIndex,
    items,
    confirmDelete,
    setQuickLookIndex,
    setLightboxIndex,
    selectSingle,
    setConfirmDelete,
  ]);

  if (!item || quickLookIndex === null) return null;

  const isVideo = item.mediaType === "video";
  const mediaSrc = getMediaUrl(item.path);
  const thumbSrc = getThumbUrl(item.path, item.modifiedAt, item.size);

  const goStep = (delta: -1 | 1) => {
    const next = quickLookIndex + delta;
    if (next < 0 || next >= items.length) return;
    setQuickLookIndex(next);
    selectSingle(items[next].path, next);
  };

  return (
    <div
      onClick={() => setQuickLookIndex(null)}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-6 backdrop-blur-[2px]"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="relative flex max-h-[84vh] max-w-[84vw] min-w-[420px] flex-col overflow-hidden rounded-2xl border border-black/10 bg-white/95 shadow-2xl backdrop-blur dark:border-white/15 dark:bg-[#242424]/95"
      >
        {/* Compact Top Bar */}
        <div className="flex h-11 shrink-0 items-center justify-between gap-3 border-b border-black/[0.06] px-3.5 text-xs dark:border-white/[0.08]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
              {item.name}
            </span>
            {item.width && item.height && (
              <span className="shrink-0 font-mono text-[11px] text-neutral-400">
                {item.width}×{item.height}
              </span>
            )}
            <span className="shrink-0 text-[11px] text-neutral-400">
              {formatBytes(item.size)}
            </span>
            <span className="shrink-0 rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-[10px] text-neutral-500 dark:bg-white/10 dark:text-neutral-400">
              {quickLookIndex + 1} / {items.length}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              title={item.isFavorite ? t.actions.unfavorite : t.actions.favorite}
              onClick={() =>
                void toggleFavoritePaths([item.path], !item.isFavorite)
              }
              className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-black/[0.06] dark:text-neutral-300 dark:hover:bg-white/10"
            >
              <Heart
                className={`h-3.5 w-3.5 ${
                  item.isFavorite ? "fill-rose-500 text-rose-500" : ""
                }`}
              />
            </button>
            <button
              type="button"
              title={t.lightbox.quickLookOpenLightbox}
              onClick={() => {
                const idx = quickLookIndex;
                setQuickLookIndex(null);
                setLightboxIndex(idx);
              }}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-black/[0.06] dark:text-neutral-300 dark:hover:bg-white/10"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t.actions.revealExplorer}
              onClick={() => void winRevealInExplorer(item.path)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-black/[0.06] dark:text-neutral-300 dark:hover:bg-white/10"
            >
              <FolderSearch className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              title={t.lightbox.quickLookCloseHint}
              onClick={() => setQuickLookIndex(null)}
              className="flex h-7 w-7 items-center justify-center rounded-lg text-neutral-600 transition hover:bg-black/[0.06] dark:text-neutral-300 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Preview Stage */}
        <div className="relative flex min-h-[300px] flex-1 items-center justify-center bg-[#F4F4F6] p-3 dark:bg-[#1B1B1B]">
          {quickLookIndex > 0 && (
            <button
              type="button"
              onClick={() => goStep(-1)}
              className="absolute left-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/65"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {quickLookIndex < items.length - 1 && (
            <button
              type="button"
              onClick={() => goStep(1)}
              className="absolute right-3 z-10 flex h-9 w-9 items-center justify-center rounded-full bg-black/40 text-white backdrop-blur transition hover:bg-black/65"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {isVideo ? (
            <video
              key={item.path}
              src={mediaSrc}
              autoPlay
              controls
              playsInline
              onLoadedMetadata={(e) => {
                e.currentTarget.volume = videoVolume;
                e.currentTarget.muted = videoMuted;
              }}
              className="max-h-[72vh] max-w-[78vw] rounded-lg bg-black object-contain shadow-sm"
            />
          ) : (
            <>
              {!fullLoaded && thumbSrc && (
                <img
                  src={thumbSrc}
                  alt={item.name}
                  className="max-h-[72vh] max-w-[78vw] rounded-lg object-contain"
                />
              )}
              <img
                key={item.path}
                src={mediaSrc}
                alt={item.name}
                onLoad={() => setFullLoaded(true)}
                className={`max-h-[72vh] max-w-[78vw] rounded-lg object-contain transition-opacity duration-100 ${
                  fullLoaded ? "opacity-100" : "absolute opacity-0"
                }`}
              />
            </>
          )}
        </div>
      </div>
    </div>
  );
}
