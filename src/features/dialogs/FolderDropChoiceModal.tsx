import { useEffect, useState } from "react";
import { FolderInput, FolderOpen, Monitor, X } from "lucide-react";
import { useT } from "@/i18n";
import { useGalleryStore } from "@/stores/galleryStore";

export function FolderDropChoiceModal() {
  const t = useT();
  const pending = useGalleryStore((s) => s.pendingFolderDrop);
  const setPending = useGalleryStore((s) => s.setPendingFolderDrop);
  const addFolders = useGalleryStore((s) => s.addFolders);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const openTempFolderInNewTab = useGalleryStore((s) => s.openTempFolderInNewTab);
  const refreshQuery = useGalleryStore((s) => s.refreshQuery);
  const showToast = useGalleryStore((s) => s.showToast);

  const [busy, setBusy] = useState(false);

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

  if (!pending) return null;

  const firstName =
    pending.folderPaths[0]?.split("\\").filter(Boolean).pop() ||
    pending.folderPaths[0] ||
    "";
  const countLabel =
    pending.folderPaths.length > 1
      ? `${firstName} (+${pending.folderPaths.length - 1})`
      : firstName;

  const isSameDrive = (srcPath: string, dstPath: string): boolean => {
    const m1 = /^([a-zA-Z]):/.exec(srcPath.trim());
    const m2 = /^([a-zA-Z]):/.exec(dstPath.trim());
    return !!m1 && !!m2 && m1[1].toLowerCase() === m2[1].toLowerCase();
  };

  const willMove =
    !pending.isThisPcTarget && !!pending.targetDir
      ? isSameDrive(pending.folderPaths[0], pending.targetDir)
        ? !pending.ctrl
        : pending.shift
      : false;

  const handleAddToTarget = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const drop = pending;
      setPending(null);
      if (drop.isThisPcTarget || !drop.targetDir) {
        await addFolders(drop.folderPaths);
        showToast(t.toasts.folderAdded);
      } else {
        const validPaths = drop.folderPaths.filter(
          (p) => p.toLowerCase() !== drop.targetDir!.toLowerCase(),
        );
        if (validPaths.length === 0) return;
        const done = await moveOrCopyPaths(validPaths, drop.targetDir, willMove);
        if (done) {
          const msg = (
            willMove ? t.toasts.moved : t.toasts.copiedFiles
          ).replace("{count}", String(validPaths.length));
          showToast(msg);
        }
      }
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleAddToThisPcAnyway = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const paths = pending.folderPaths;
      setPending(null);
      await addFolders(paths);
      showToast(t.toasts.folderAdded);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleOpenTempNewTab = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const paths = pending.folderPaths;
      setPending(null);
      for (const p of paths) {
        openTempFolderInNewTab(p);
      }
      await refreshQuery();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setPending(null)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {t.dialogs.folderDropTitle}
            </h3>
            <p className="mt-1 truncate font-mono text-xs text-neutral-500 dark:text-neutral-400">
              {countLabel}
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

        <div className="mt-4 space-y-2.5">
          {/* Option 1: Add to target (This PC or current/hovered folder) */}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAddToTarget()}
            className="flex w-full items-center gap-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-left transition hover:border-[#0072DE]/60 hover:bg-[#0072DE]/[0.07] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-[#0072DE]/60 dark:hover:bg-[#0072DE]/15"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0072DE]/15 text-[#0072DE] dark:text-blue-400">
              {pending.isThisPcTarget ? (
                <Monitor className="h-5 w-5" />
              ) : (
                <FolderInput className="h-5 w-5" />
              )}
            </div>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {pending.isThisPcTarget
                  ? t.dialogs.folderDropAddToThisPc
                  : t.dialogs.folderDropAddToFolder.replace(
                      "{name}",
                      pending.targetName,
                    )}
              </div>
              <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                {pending.isThisPcTarget
                  ? t.dialogs.folderDropAddToThisPcDesc
                  : (willMove
                      ? t.dialogs.folderDropMoveToFolderDesc
                      : t.dialogs.folderDropCopyToFolderDesc
                    ).replace("{name}", pending.targetName)}
              </div>
            </div>
          </button>

          {/* Option 2: Open Temporary Folder in New Tab */}
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleOpenTempNewTab()}
            className="flex w-full items-center gap-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-left transition hover:border-amber-500/60 hover:bg-amber-500/[0.07] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-amber-500/60 dark:hover:bg-amber-500/15"
          >
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
              <FolderOpen className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.folderDropTempTab}
              </div>
              <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                {t.dialogs.folderDropTempTabDesc}
              </div>
            </div>
          </button>

          {/* Secondary link if target is a subfolder but user wants to add as root in This PC */}
          {!pending.isThisPcTarget && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleAddToThisPcAnyway()}
              className="w-full pt-1 text-center text-xs font-medium text-[#0072DE] hover:underline dark:text-blue-400"
            >
              + {t.dialogs.folderDropAddToThisPc}
            </button>
          )}
        </div>

        <div className="mt-4 flex justify-end">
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
