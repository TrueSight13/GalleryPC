import { useEffect, useState } from "react";
import { CopyPlus, Folder, RefreshCw, SkipForward, X } from "lucide-react";
import { ThumbImage } from "@/components/ThumbImage";
import { useT } from "@/i18n";
import { formatBytes, formatDateTime } from "@/lib/format";
import type { ConflictResolutionChoice } from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

const VIDEO_EXT_SET = new Set([
  "mp4",
  "mkv",
  "mov",
  "webm",
  "avi",
  "wmv",
  "m4v",
  "3gp",
  "flv",
  "ts",
]);

function guessConflictMediaType(name: string): "image" | "video" {
  const dot = name.lastIndexOf(".");
  if (dot < 0) return "image";
  const ext = name.slice(dot + 1).toLowerCase();
  return VIDEO_EXT_SET.has(ext) ? "video" : "image";
}

export function FileConflictModal() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const pending = useGalleryStore((s) => s.pendingConflict);
  const setPending = useGalleryStore((s) => s.setPendingConflict);
  const executeResolvedConflict = useGalleryStore(
    (s) => s.executeResolvedConflict,
  );
  const showToast = useGalleryStore((s) => s.showToast);

  const [index, setIndex] = useState(0);
  const [applyAll, setApplyAll] = useState(false);
  const [decisions, setDecisions] = useState<
    Record<string, ConflictResolutionChoice>
  >({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setIndex(0);
    setApplyAll(false);
    setDecisions({});
    setBusy(false);
  }, [pending]);

  useEffect(() => {
    if (!pending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setPending(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [pending, setPending]);

  if (!pending || pending.conflicts.length === 0) return null;

  const conflict = pending.conflicts[index] ?? pending.conflicts[0];
  const remaining = pending.conflicts.length - index;

  const choose = async (choice: ConflictResolutionChoice) => {
    if (busy) return;
    const nextMap: Record<string, ConflictResolutionChoice> = { ...decisions };

    if (applyAll) {
      for (let i = index; i < pending.conflicts.length; i++) {
        nextMap[pending.conflicts[i].sourcePath.toLowerCase()] = choice;
      }
    } else {
      nextMap[conflict.sourcePath.toLowerCase()] = choice;
    }

    if (applyAll || index + 1 >= pending.conflicts.length) {
      setBusy(true);
      try {
        const count = await executeResolvedConflict(pending, nextMap);
        const afterState = useGalleryStore.getState();
        if (pending.kind === "extract") {
          if (
            afterState.pendingConflict === null &&
            afterState.pendingExtractPassword === null
          ) {
            showToast(
              t.toasts.extracted.replace(
                "{count}",
                String(pending.totalArchives ?? 1),
              ),
            );
          }
        } else if (count > 0) {
          const msg =
            pending.kind === "web_drop"
              ? t.toasts.browserDropSaved
              : (
                  pending.kind === "paste"
                    ? t.toasts.pasted
                    : pending.isMove
                      ? t.toasts.moved
                      : t.toasts.copiedFiles
                ).replace("{count}", String(count));
          showToast(msg);
        }
      } catch (err) {
        showToast(String(err), "error");
      } finally {
        setBusy(false);
      }
    } else {
      setDecisions(nextMap);
      setIndex(index + 1);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setPending(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.conflictTitle}
              </h3>
              {pending.conflicts.length > 1 && (
                <span className="rounded-full bg-neutral-200/80 px-2 py-0.5 font-mono text-[11px] text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200">
                  {index + 1} / {pending.conflicts.length}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-neutral-500 dark:text-neutral-400">
              {t.dialogs.conflictSubtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setPending(null)}
            className="rounded-xl p-1.5 text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Side-by-side comparison */}
        <div className="mt-4 grid grid-cols-2 gap-3">
          {/* Source (Incoming) */}
          <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3 dark:border-neutral-700 dark:bg-neutral-800/50">
            <div className="mb-2 text-[11px] font-semibold text-[#0072DE] dark:text-blue-400">
              {t.dialogs.conflictSourceLabel}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-neutral-200 dark:bg-neutral-700">
                {conflict.sourceIsDir ? (
                  <div className="flex h-full w-full items-center justify-center text-neutral-500">
                    <Folder className="h-6 w-6" />
                  </div>
                ) : (
                  <ThumbImage
                    path={conflict.sourcePath}
                    mtime={conflict.sourceModifiedAt}
                    size={conflict.sourceSize}
                    mediaType={guessConflictMediaType(conflict.sourceName)}
                    alt={conflict.sourceName}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                <div className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
                  {conflict.sourceName}
                </div>
                {!conflict.sourceIsDir && (
                  <div className="text-neutral-500 dark:text-neutral-400">
                    {formatBytes(conflict.sourceSize)}
                  </div>
                )}
                <div className="truncate text-neutral-500 dark:text-neutral-400">
                  {formatDateTime(conflict.sourceModifiedAt, language)}
                </div>
              </div>
            </div>
          </div>

          {/* Destination (Existing) */}
          <div className="rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3 dark:border-neutral-700 dark:bg-neutral-800/50">
            <div className="mb-2 text-[11px] font-semibold text-neutral-600 dark:text-neutral-300">
              {t.dialogs.conflictDestLabel}
            </div>
            <div className="flex items-center gap-2.5">
              <div className="h-14 w-14 shrink-0 overflow-hidden rounded-lg bg-neutral-200 dark:bg-neutral-700">
                {conflict.destIsDir ? (
                  <div className="flex h-full w-full items-center justify-center text-neutral-500">
                    <Folder className="h-6 w-6" />
                  </div>
                ) : (
                  <ThumbImage
                    path={conflict.destPath}
                    mtime={conflict.destModifiedAt}
                    size={conflict.destSize}
                    mediaType={guessConflictMediaType(conflict.sourceName)}
                    alt={conflict.sourceName}
                  />
                )}
              </div>
              <div className="min-w-0 flex-1 space-y-0.5 text-[11px]">
                <div className="truncate font-semibold text-neutral-900 dark:text-neutral-100">
                  {conflict.sourceName}
                </div>
                {!conflict.destIsDir && (
                  <div className="text-neutral-500 dark:text-neutral-400">
                    {formatBytes(conflict.destSize)}
                  </div>
                )}
                <div className="truncate text-neutral-500 dark:text-neutral-400">
                  {formatDateTime(conflict.destModifiedAt, language)}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 3 Resolution Buttons */}
        <div className="mt-4 space-y-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void choose("replace")}
            className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-2.5 text-left transition hover:border-[#0072DE]/60 hover:bg-[#0072DE]/[0.06] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-[#0072DE]/60 dark:hover:bg-[#0072DE]/15"
          >
            <RefreshCw className="h-4 w-4 shrink-0 text-[#0072DE]" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.conflictReplace}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {t.dialogs.conflictReplaceDesc}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void choose("skip")}
            className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-2.5 text-left transition hover:border-neutral-400 hover:bg-neutral-50 dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-neutral-500 dark:hover:bg-neutral-700/60"
          >
            <SkipForward className="h-4 w-4 shrink-0 text-neutral-500" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.conflictSkip}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {t.dialogs.conflictSkipDesc}
              </div>
            </div>
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void choose("keep_both")}
            className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-white px-4 py-2.5 text-left transition hover:border-emerald-500/60 hover:bg-emerald-500/[0.06] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-emerald-500/60 dark:hover:bg-emerald-500/15"
          >
            <CopyPlus className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <div className="min-w-0 flex-1">
              <div className="text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.conflictKeepBoth}
              </div>
              <div className="text-[11px] text-neutral-500 dark:text-neutral-400">
                {t.dialogs.conflictKeepBothDesc}
              </div>
            </div>
          </button>
        </div>

        {/* Footer: Apply to all + Cancel */}
        <div className="mt-4 flex items-center justify-between gap-3">
          {remaining > 1 ? (
            <label className="flex cursor-pointer items-center gap-2 text-xs text-neutral-700 dark:text-neutral-300">
              <input
                type="checkbox"
                checked={applyAll}
                onChange={(e) => setApplyAll(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#0072DE]"
              />
              <span>
                {t.dialogs.conflictApplyAll.replace(
                  "{count}",
                  String(remaining),
                )}
              </span>
            </label>
          ) : (
            <div />
          )}

          <button
            type="button"
            onClick={() => setPending(null)}
            className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
          >
            {t.dialogs.cancel}
          </button>
        </div>
      </div>
    </div>
  );
}
