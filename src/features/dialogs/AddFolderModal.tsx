import { useEffect, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  Monitor,
  Plus,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import { isTauriEnv } from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

export function AddFolderModal() {
  const t = useT();
  const activeNav = useAppStore((s) => s.activeNav);
  const activeFolderPath = useAppStore((s) => s.activeFolderPath);

  const isOpen = useGalleryStore((s) => s.addFolderModalOpen);
  const source = useGalleryStore((s) => s.addFolderModalSource);
  const setOpen = useGalleryStore((s) => s.setAddFolderModalOpen);
  const dragHover = useGalleryStore((s) => s.addFolderDragHover);
  const stagedFolders = useGalleryStore((s) => s.stagedAddFolders);
  const appendStaged = useGalleryStore((s) => s.appendStagedAddFolders);
  const removeStaged = useGalleryStore((s) => s.removeStagedAddFolder);
  const addFolders = useGalleryStore((s) => s.addFolders);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const setNewFolderParent = useGalleryStore((s) => s.setNewFolderParent);
  const openTempFolderInNewTab = useGalleryStore(
    (s) => s.openTempFolderInNewTab,
  );
  const refreshQuery = useGalleryStore((s) => s.refreshQuery);
  const showToast = useGalleryStore((s) => s.showToast);

  const [step, setStep] = useState<"choose" | "stage">("choose");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setStep("choose");
      setSubmitting(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (isOpen && stagedFolders.length > 0 && step === "choose") {
      setStep("stage");
    }
  }, [isOpen, stagedFolders.length, step]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isOpen, setOpen]);

  if (!isOpen) return null;

  const inFolderFromFab =
    source === "fab" && activeNav === "folder" && !!activeFolderPath;
  const activeFolderName = activeFolderPath
    ? activeFolderPath.split("\\").filter(Boolean).pop() || activeFolderPath
    : "";

  const handlePickForThisPc = async () => {
    if (!isTauriEnv()) return;
    const selected = await open({
      directory: true,
      multiple: true,
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length > 0) {
      appendStaged(paths);
      setStep("stage");
    }
  };

  const handleStartAddToThisPc = async () => {
    setStep("stage");
    await handlePickForThisPc();
  };

  const handleConfirmAdd = async () => {
    if (stagedFolders.length === 0 || submitting) return;
    setSubmitting(true);
    try {
      await addFolders(stagedFolders);
      setOpen(false);
      showToast(t.toasts.folderAdded);
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOpenTempFolder = async () => {
    if (!isTauriEnv()) return;
    const selected = await open({
      directory: true,
      multiple: false,
    });
    if (!selected || Array.isArray(selected)) return;
    openTempFolderInNewTab(selected);
    setOpen(false);
    await refreshQuery();
  };

  const handleAddFilesToCurrentFolder = async () => {
    if (!isTauriEnv() || !activeFolderPath) return;
    const selected = await open({
      directory: false,
      multiple: true,
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length === 0) return;
    setOpen(false);
    try {
      const done = await moveOrCopyPaths(paths, activeFolderPath, false);
      if (done) {
        showToast(
          t.toasts.copiedFiles.replace("{count}", String(paths.length)),
        );
      }
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={() => setOpen(false)}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            {step === "stage" && (
              <button
                type="button"
                title={t.dialogs.addFolderBack}
                onClick={() => setStep("choose")}
                className="flex h-7 w-7 items-center justify-center rounded-xl text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
              {step === "stage"
                ? t.dialogs.addFolderTabThisPc
                : t.dialogs.addFolderTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="rounded-xl p-1.5 text-neutral-500 transition hover:bg-neutral-100 hover:text-neutral-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {step === "choose" ? (
          <div className="mt-4 space-y-2.5">
            {inFolderFromFab ? (
              <>
                <button
                  type="button"
                  onClick={() => void handleAddFilesToCurrentFolder()}
                  className="flex w-full items-center gap-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-left transition hover:border-[#0072DE]/60 hover:bg-[#0072DE]/[0.07] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-[#0072DE]/60 dark:hover:bg-[#0072DE]/15"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0072DE]/15 text-[#0072DE] dark:text-blue-400">
                    <FilePlus className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {t.dialogs.addFolderAddFiles.replace(
                        "{name}",
                        activeFolderName,
                      )}
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      {t.dialogs.addFolderAddFilesDesc}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    if (activeFolderPath) setNewFolderParent(activeFolderPath);
                  }}
                  className="flex w-full items-center gap-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-left transition hover:border-[#0072DE]/60 hover:bg-[#0072DE]/[0.07] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-[#0072DE]/60 dark:hover:bg-[#0072DE]/15"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    <FolderPlus className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {t.gallery.fabNewFolder}
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      {t.dialogs.addFolderNewSubfolderDesc.replace(
                        "{name}",
                        activeFolderName,
                      )}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenTempFolder()}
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

                <button
                  type="button"
                  onClick={() => void handleStartAddToThisPc()}
                  className="w-full pt-1 text-center text-xs font-medium text-[#0072DE] hover:underline dark:text-blue-400"
                >
                  + {t.dialogs.folderDropAddToThisPc}
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void handleStartAddToThisPc()}
                  className="flex w-full items-center gap-3.5 rounded-2xl border border-neutral-200 bg-neutral-50/80 p-3.5 text-left transition hover:border-[#0072DE]/60 hover:bg-[#0072DE]/[0.07] dark:border-neutral-700 dark:bg-neutral-800/60 dark:hover:border-[#0072DE]/60 dark:hover:bg-[#0072DE]/15"
                >
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#0072DE]/15 text-[#0072DE] dark:text-blue-400">
                    <Monitor className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
                      {t.dialogs.folderDropAddToThisPc}
                    </div>
                    <div className="mt-0.5 text-xs text-neutral-500 dark:text-neutral-400">
                      {t.dialogs.folderDropAddToThisPcDesc}
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => void handleOpenTempFolder()}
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
              </>
            )}

            <div className="flex justify-end pt-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {t.dialogs.cancel}
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void handlePickForThisPc()}
                className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-200 bg-neutral-50 px-3.5 py-2 text-xs font-semibold text-neutral-800 transition hover:bg-neutral-100 dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100 dark:hover:bg-neutral-700"
              >
                <Plus className="h-3.5 w-3.5 text-[#0072DE]" />
                <span>{t.dialogs.addFolderPickBtn}</span>
              </button>
              {stagedFolders.length > 0 && (
                <span className="text-xs text-neutral-500 dark:text-neutral-400">
                  {stagedFolders.length} {t.toolbar.itemsUnit}
                </span>
              )}
            </div>

            <div
              className={`mt-3 min-h-[156px] max-h-60 overflow-y-auto rounded-2xl border-2 border-dashed p-2.5 transition ${
                dragHover
                  ? "border-[#0072DE] bg-[#0072DE]/10"
                  : "border-neutral-200 bg-neutral-50/70 dark:border-neutral-700 dark:bg-neutral-800/40"
              }`}
            >
              {stagedFolders.length === 0 ? (
                <div className="flex h-[132px] flex-col items-center justify-center px-4 text-center text-xs leading-relaxed text-neutral-400 dark:text-neutral-500">
                  <FolderPlus className="mb-2 h-6 w-6 opacity-70" />
                  <p>{t.dialogs.addFolderStagedEmpty}</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  {stagedFolders.map((fp) => {
                    const name = fp.split("\\").filter(Boolean).pop() || fp;
                    return (
                      <div
                        key={fp}
                        className="flex items-center gap-2.5 rounded-xl bg-white px-3 py-2 shadow-2xs dark:bg-[#2F2F2F]"
                      >
                        <Folder className="h-4 w-4 shrink-0 text-[#0072DE]" />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-semibold text-neutral-900 dark:text-neutral-100">
                            {name}
                          </div>
                          <div className="truncate font-mono text-[11px] text-neutral-400 dark:text-neutral-500">
                            {fp}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => removeStaged(fp)}
                          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-rose-500/10 hover:text-rose-500"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setOpen(false)}
                className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 transition hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {t.dialogs.cancel}
              </button>
              <button
                type="button"
                disabled={stagedFolders.length === 0 || submitting}
                onClick={() => void handleConfirmAdd()}
                className="rounded-xl bg-[#0072DE] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#0062BF] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {t.dialogs.addFolderConfirmBtn}
                {stagedFolders.length > 0 ? ` (${stagedFolders.length})` : ""}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
