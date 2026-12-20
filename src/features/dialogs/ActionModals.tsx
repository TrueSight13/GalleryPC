import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Eye,
  EyeOff,
  Folder,
  Lock,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { useT } from "@/i18n";
import { getParentDir } from "@/lib/pathSelection";
import { useGalleryStore } from "@/stores/galleryStore";

export function ActionModals() {
  const t = useT();
  const folders = useGalleryStore((s) => s.folders);
  const subfolders = useGalleryStore((s) => s.subfolders);
  const renameTarget = useGalleryStore((s) => s.renameTarget);
  const setRenameTarget = useGalleryStore((s) => s.setRenameTarget);
  const newFolderParent = useGalleryStore((s) => s.newFolderParent);
  const setNewFolderParent = useGalleryStore((s) => s.setNewFolderParent);
  const confirmDelete = useGalleryStore((s) => s.confirmDelete);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const folderPicker = useGalleryStore((s) => s.folderPicker);
  const setFolderPicker = useGalleryStore((s) => s.setFolderPicker);
  const pendingExtractPassword = useGalleryStore(
    (s) => s.pendingExtractPassword,
  );
  const setPendingExtractPassword = useGalleryStore(
    (s) => s.setPendingExtractPassword,
  );

  const renamePath = useGalleryStore((s) => s.renamePath);
  const renameBatch = useGalleryStore((s) => s.renameBatch);
  const createFolderIn = useGalleryStore((s) => s.createFolderIn);
  const deletePaths = useGalleryStore((s) => s.deletePaths);
  const removeFolder = useGalleryStore((s) => s.removeFolder);
  const clearSelection = useGalleryStore((s) => s.clearSelection);
  const pasteInto = useGalleryStore((s) => s.pasteInto);
  const moveOrCopyPaths = useGalleryStore((s) => s.moveOrCopyPaths);
  const extractArchivePaths = useGalleryStore((s) => s.extractArchivePaths);
  const showToast = useGalleryStore((s) => s.showToast);

  const [nameInput, setNameInput] = useState("");
  const [folderInput, setFolderInput] = useState("");
  const [extractPw, setExtractPw] = useState("");
  const [showExtractPw, setShowExtractPw] = useState(false);
  const [extractBusy, setExtractBusy] = useState(false);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const extractPwInputRef = useRef<HTMLInputElement>(null);
  const confirmBusyRef = useRef(false);

  const handleConfirmDelete = useCallback(async () => {
    const req = useGalleryStore.getState().confirmDelete;
    if (!req || confirmBusyRef.current) return;
    confirmBusyRef.current = true;
    setConfirmDelete(null);
    try {
      if (req.kind === "remove_roots") {
        for (const id of req.folderIds) {
          await removeFolder(id);
        }
        clearSelection();
      } else {
        const isPerm = req.kind === "permanent";
        await deletePaths(req.paths, isPerm);
        showToast(
          (isPerm ? t.toasts.deletedPermanent : t.toasts.deletedRecycle).replace(
            "{count}",
            String(req.paths.length),
          ),
        );
      }
    } catch (err) {
      showToast(String(err), "error");
    } finally {
      confirmBusyRef.current = false;
    }
  }, [clearSelection, deletePaths, removeFolder, setConfirmDelete, showToast, t]);

  useEffect(() => {
    if (!renameTarget) return;
    const isBatch = Boolean(renameTarget.paths && renameTarget.paths.length > 1);
    const initial = (() => {
      if (!isBatch) return renameTarget.currentName;
      const name = renameTarget.currentName;
      const isFolder = useGalleryStore
        .getState()
        .subfolders.some((s) => s.path === renameTarget.path);
      const dot = !isFolder ? name.lastIndexOf(".") : -1;
      const stem = dot > 0 ? name.slice(0, dot) : name;
      return stem.replace(/\s*\(\d+\)$/, "") || stem;
    })();
    setNameInput(initial);
    const id = window.requestAnimationFrame(() => {
      const el = renameInputRef.current;
      if (!el) return;
      el.focus();
      if (isBatch) {
        el.select();
        return;
      }
      const name = renameTarget.currentName;
      const dot = name.lastIndexOf(".");
      const isFolder = useGalleryStore
        .getState()
        .subfolders.some((s) => s.path === renameTarget.path);
      if (!isFolder && dot > 0) {
        el.setSelectionRange(0, dot);
      } else {
        el.select();
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [renameTarget]);

  useEffect(() => {
    if (newFolderParent) setFolderInput("");
  }, [newFolderParent]);

  useEffect(() => {
    if (!pendingExtractPassword) return;
    setExtractPw("");
    setShowExtractPw(false);
    setExtractBusy(false);
    const id = window.requestAnimationFrame(() => {
      extractPwInputRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(id);
  }, [pendingExtractPassword]);

  useEffect(() => {
    if (
      !renameTarget &&
      !newFolderParent &&
      !confirmDelete &&
      !folderPicker &&
      !pendingExtractPassword
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (renameTarget) setRenameTarget(null);
        else if (newFolderParent) setNewFolderParent(null);
        else if (confirmDelete) setConfirmDelete(null);
        else if (folderPicker) setFolderPicker(null);
        else if (pendingExtractPassword && !extractBusy) {
          setPendingExtractPassword(null);
        }
        return;
      }
      if (
        e.altKey &&
        e.key === "ArrowLeft" &&
        (renameTarget || confirmDelete || (pendingExtractPassword && !extractBusy))
      ) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (renameTarget) setRenameTarget(null);
        else if (confirmDelete) setConfirmDelete(null);
        else if (pendingExtractPassword) setPendingExtractPassword(null);
        return;
      }
      if (
        e.key === "Enter" &&
        confirmDelete &&
        confirmDelete.kind !== "permanent" &&
        !renameTarget &&
        !newFolderParent &&
        !folderPicker &&
        !pendingExtractPassword
      ) {
        e.preventDefault();
        e.stopPropagation();
        void handleConfirmDelete();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3 && (renameTarget || confirmDelete || pendingExtractPassword)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3 && (renameTarget || confirmDelete || pendingExtractPassword)) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        if (renameTarget) setRenameTarget(null);
        else if (confirmDelete) setConfirmDelete(null);
        else if (pendingExtractPassword && !extractBusy) {
          setPendingExtractPassword(null);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("mousedown", onMouseDown, true);
    window.addEventListener("mouseup", onMouseUp, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("mousedown", onMouseDown, true);
      window.removeEventListener("mouseup", onMouseUp, true);
    };
  }, [
    renameTarget,
    newFolderParent,
    confirmDelete,
    folderPicker,
    pendingExtractPassword,
    extractBusy,
    setRenameTarget,
    setNewFolderParent,
    setConfirmDelete,
    setFolderPicker,
    setPendingExtractPassword,
    handleConfirmDelete,
  ]);

  return (
    <>
      {/* Rename Modal (F2 — Single & Batch) */}
      {renameTarget && (() => {
        const isBatch = Boolean(renameTarget.paths && renameTarget.paths.length > 1);
        const batchPaths = renameTarget.paths ?? [];
        const batchCount = batchPaths.length;
        const extOf = (p: string): string => {
          if (subfolders.some((s) => s.path.toLowerCase() === p.toLowerCase())) {
            return "";
          }
          const base = p.split(/[\\/]/).pop() ?? "";
          const dot = base.lastIndexOf(".");
          return dot > 0 ? base.slice(dot) : "";
        };
        const trimmedPreview = nameInput.trim() || "Name";
        const previewText = isBatch
          ? `${trimmedPreview} (1)${extOf(batchPaths[0])}, ${trimmedPreview} (2)${extOf(batchPaths[1] ?? batchPaths[0])}${batchCount > 2 ? ", ..." : ""}`
          : "";
        return (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setRenameTarget(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (isBatch) {
                  const count = await renameBatch(batchPaths, nameInput);
                  setRenameTarget(null);
                  showToast(
                    t.toasts.batchRenamed.replace("{count}", String(count)),
                  );
                } else {
                  await renamePath(renameTarget.path, nameInput);
                  setRenameTarget(null);
                  showToast(t.toasts.renamed);
                }
              } catch (err) {
                showToast(String(err), "error");
              }
            }}
            className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {isBatch
                  ? t.dialogs.batchRenameTitle.replace("{count}", String(batchCount))
                  : t.dialogs.renameTitle}
              </h3>
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <label className="mt-4 block text-xs text-neutral-500 dark:text-neutral-400">
              {isBatch ? t.dialogs.batchRenameLabel : t.dialogs.renameLabel}
            </label>
            <input
              ref={renameInputRef}
              type="text"
              autoFocus
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              className="mt-1.5 w-full rounded-2xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
            {isBatch && (
              <p className="mt-2 truncate rounded-xl bg-neutral-100 px-3 py-1.5 text-[11px] text-neutral-600 dark:bg-neutral-800/80 dark:text-neutral-300">
                <span className="font-semibold">{t.dialogs.batchRenamePreview}</span>{" "}
                <span className="font-mono">{previewText}</span>
              </p>
            )}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameTarget(null)}
                className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {t.dialogs.cancel}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                {t.dialogs.save}
              </button>
            </div>
          </form>
        </div>
        );
      })()}

      {/* New Subfolder Modal (Ctrl+Shift+N) */}
      {newFolderParent && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setNewFolderParent(null)}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await createFolderIn(newFolderParent, folderInput);
                setNewFolderParent(null);
                showToast(t.toasts.folderCreated);
              } catch (err) {
                showToast(String(err), "error");
              }
            }}
            className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {t.dialogs.newFolderTitle}
              </h3>
              <button
                type="button"
                onClick={() => setNewFolderParent(null)}
                className="rounded-xl p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 truncate font-mono text-[11px] text-neutral-400">
              {newFolderParent}
            </p>
            <label className="mt-4 block text-xs text-neutral-500 dark:text-neutral-400">
              {t.dialogs.newFolderLabel}
            </label>
            <input
              ref={renameInputRef}
              type="text"
              autoFocus
              placeholder={t.dialogs.newFolderPlaceholder}
              value={folderInput}
              onChange={(e) => setFolderInput(e.target.value)}
              className="mt-1.5 w-full rounded-2xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-sm text-neutral-900 focus:border-blue-500 focus:outline-none dark:border-neutral-700 dark:bg-neutral-800 dark:text-neutral-100"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setNewFolderParent(null)}
                className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {t.dialogs.cancel}
              </button>
              <button
                type="submit"
                className="rounded-xl bg-blue-600 px-4 py-2 text-xs font-medium text-white hover:bg-blue-500"
              >
                {t.dialogs.create}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Delete / Remove Folder Confirmation */}
      {confirmDelete && (() => {
        const isPerm = confirmDelete.kind === "permanent";
        const isRemoveRoots = confirmDelete.kind === "remove_roots";
        const count = isRemoveRoots
          ? confirmDelete.folderIds.length
          : confirmDelete.paths.length;
        const previewEntries = isRemoveRoots
          ? confirmDelete.names.map((name) => ({ label: name, fullPath: name }))
          : confirmDelete.paths.map((p) => ({
              label: p.split(/[\\/]/).filter(Boolean).pop() || p,
              fullPath: p,
            }));
        const hasSubfolder =
          !isRemoveRoots &&
          (() => {
            const subSet = new Set(subfolders.map((s) => s.path.toLowerCase()));
            return confirmDelete.paths.some((p) => subSet.has(p.toLowerCase()));
          })();
        const commonParentDir =
          !isRemoveRoots && confirmDelete.paths.length > 0
            ? (() => {
                const firstParent = getParentDir(confirmDelete.paths[0]);
                if (!firstParent) return null;
                const firstNorm = firstParent.toLowerCase();
                for (let i = 1; i < confirmDelete.paths.length; i++) {
                  const p = getParentDir(confirmDelete.paths[i]);
                  if (!p || p.toLowerCase() !== firstNorm) return null;
                }
                return firstParent;
              })()
            : null;
        const title = isPerm
          ? t.dialogs.permDeleteTitle
          : isRemoveRoots
            ? t.dialogs.removeRootTitle
            : t.dialogs.recycleDeleteTitle;
        const body = (
          isPerm
            ? t.dialogs.permDeleteBody
            : isRemoveRoots
              ? t.dialogs.removeRootBody
              : t.dialogs.recycleDeleteBody
        ).replace("{count}", String(count));
        const notice = isPerm
          ? t.dialogs.permDeleteNotice
          : isRemoveRoots
            ? t.dialogs.removeRootNotice
            : t.dialogs.recycleDeleteNotice;
        const confirmLabel = isPerm
          ? t.dialogs.permDeleteBtn
          : isRemoveRoots
            ? t.dialogs.removeRootBtn
            : t.dialogs.recycleDeleteBtn;

        return (
          <div
            className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            onClick={() => setConfirmDelete(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
            >
              <div
                className={`flex items-center gap-3 ${
                  isPerm
                    ? "text-rose-500"
                    : isRemoveRoots
                      ? "text-[#0072DE] dark:text-blue-400"
                      : "text-amber-500"
                }`}
              >
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-2xl ${
                    isPerm
                      ? "bg-rose-500/15"
                      : isRemoveRoots
                        ? "bg-[#0072DE]/15"
                        : "bg-amber-500/15"
                  }`}
                >
                  {isRemoveRoots ? (
                    <Folder className="h-5 w-5" />
                  ) : isPerm ? (
                    <AlertTriangle className="h-5 w-5" />
                  ) : (
                    <Trash2 className="h-5 w-5" />
                  )}
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {title}
                </h3>
              </div>
              <p className="mt-3 text-sm leading-relaxed text-neutral-600 dark:text-neutral-300">
                {body}
              </p>

              <div
                className={`mt-3 flex items-start gap-2 rounded-2xl border px-3 py-2.5 text-xs leading-relaxed ${
                  isPerm
                    ? "border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300"
                    : isRemoveRoots
                      ? "border-[#0072DE]/25 bg-[#0072DE]/10 text-[#0072DE] dark:text-blue-300"
                      : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                }`}
              >
                {isRemoveRoots ? (
                  <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{notice}</span>
              </div>

              {hasSubfolder && (
                <div className="mt-2 flex items-start gap-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs font-medium leading-relaxed text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span>{t.dialogs.deleteSubfolderWarn}</span>
                </div>
              )}

              {previewEntries.length > 0 && (
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {previewEntries.slice(0, 3).map((entry, i) => (
                    <span
                      key={`${entry.fullPath}-${i}`}
                      title={entry.fullPath}
                      className="max-w-full truncate rounded-lg bg-neutral-100 px-2.5 py-1 font-mono text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300"
                    >
                      {entry.label}
                    </span>
                  ))}
                  {previewEntries.length > 3 && (
                    <span className="rounded-lg bg-neutral-100 px-2 py-1 font-mono text-[11px] text-neutral-500 dark:bg-neutral-800 dark:text-neutral-400">
                      +{previewEntries.length - 3}
                    </span>
                  )}
                </div>
              )}

              {commonParentDir && (
                <div
                  title={commonParentDir}
                  className="mt-2.5 truncate rounded-xl bg-neutral-100/80 px-2.5 py-1.5 text-[11px] text-neutral-500 dark:bg-neutral-800/70 dark:text-neutral-400"
                >
                  <span className="font-medium text-neutral-600 dark:text-neutral-300">
                    {t.dialogs.deleteLocationLabel}
                  </span>{" "}
                  <span className="font-mono">{commonParentDir}</span>
                </div>
              )}

              <div className="mt-6 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-300 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
                >
                  {t.dialogs.cancel}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConfirmDelete()}
                  className={`rounded-xl px-4 py-2 text-xs font-medium text-white ${
                    isRemoveRoots
                      ? "bg-[#0072DE] hover:bg-[#0064C4]"
                      : "bg-rose-600 hover:bg-rose-500"
                  }`}
                >
                  {confirmLabel}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Target Folder Picker (Ctrl+V in All Media / Favorites OR Move To...) */}
      {folderPicker && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => setFolderPicker(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                {folderPicker.mode === "paste"
                  ? t.dialogs.pasteTargetTitle
                  : t.dialogs.moveTargetTitle}
              </h3>
              <button
                type="button"
                onClick={() => setFolderPicker(null)}
                className="rounded-xl p-1.5 text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-2 text-xs text-neutral-500 dark:text-neutral-400">
              {t.dialogs.chooseSubfolderHint}
            </p>
            <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
              {folders.map((folder) => (
                <button
                  key={folder.id}
                  type="button"
                  onClick={async () => {
                    const current = folderPicker;
                    setFolderPicker(null);
                    try {
                      if (current.mode === "paste") {
                        const count = await pasteInto(folder.path);
                        if (count && count > 0) {
                          showToast(t.toasts.pasted.replace("{count}", String(count)));
                        }
                      } else {
                        const done = await moveOrCopyPaths(current.paths, folder.path, true);
                        if (done) {
                          showToast(
                            t.toasts.moved.replace(
                              "{count}",
                              String(current.paths.length),
                            ),
                          );
                        }
                      }
                    } catch (err) {
                      showToast(String(err), "error");
                    }
                  }}
                  className="flex w-full items-center gap-3 rounded-2xl border border-neutral-200 bg-neutral-50 px-3.5 py-2.5 text-left transition hover:border-blue-500/50 hover:bg-blue-500/10 dark:border-[#3D3D3D] dark:bg-neutral-800/60"
                >
                  <Folder className="h-4 w-4 shrink-0 text-amber-500" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-xs font-medium text-neutral-900 dark:text-neutral-100">
                      {folder.name}
                    </div>
                    <div className="truncate font-mono text-[10px] text-neutral-400">
                      {folder.path}
                    </div>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Password Prompt for Encrypted Archives */}
      {pendingExtractPassword && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!extractBusy) setPendingExtractPassword(null);
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={async (e) => {
              e.preventDefault();
              if (extractBusy || !extractPw) return;
              setExtractBusy(true);
              const req = pendingExtractPassword;
              try {
                const ok = await extractArchivePaths(
                  req.paths,
                  req.intoSubfolder,
                  extractPw,
                );
                if (ok) {
                  showToast(
                    t.toasts.extracted.replace(
                      "{count}",
                      String(req.paths.length),
                    ),
                  );
                }
              } catch (err) {
                setPendingExtractPassword(null);
                showToast(String(err), "error");
              } finally {
                setExtractBusy(false);
              }
            }}
            className="w-full max-w-md rounded-3xl border border-neutral-200 bg-white p-6 shadow-2xl dark:border-[#3D3D3D] dark:bg-[#2B2B2B]"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-2xl bg-[#0072DE]/12 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400">
                  <Lock className="h-4 w-4" />
                </div>
                <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
                  {t.dialogs.extractPasswordTitle}
                </h3>
              </div>
              <button
                type="button"
                disabled={extractBusy}
                onClick={() => setPendingExtractPassword(null)}
                className="rounded-xl p-1.5 text-neutral-500 hover:bg-neutral-100 disabled:opacity-40 dark:hover:bg-neutral-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3 truncate rounded-xl bg-neutral-100 px-3 py-1.5 font-mono text-[11px] text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">
              {pendingExtractPassword.archiveName}
            </div>

            <label className="mt-3 block text-xs font-medium text-neutral-700 dark:text-neutral-300">
              {t.dialogs.extractPasswordLabel}
            </label>
            <div className="relative mt-1.5">
              <input
                ref={extractPwInputRef}
                type={showExtractPw ? "text" : "password"}
                value={extractPw}
                disabled={extractBusy}
                onChange={(e) => setExtractPw(e.target.value)}
                placeholder={t.dialogs.extractPasswordPlaceholder}
                className="w-full rounded-xl border border-neutral-300 bg-neutral-50 py-2 pl-3 pr-9 text-sm text-neutral-900 focus:border-[#0072DE] focus:outline-none dark:border-[#3D3D3D] dark:bg-[#202020] dark:text-neutral-100"
              />
              <button
                type="button"
                tabIndex={-1}
                onClick={() => setShowExtractPw((v) => !v)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1 text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
              >
                {showExtractPw ? (
                  <EyeOff className="h-4 w-4" />
                ) : (
                  <Eye className="h-4 w-4" />
                )}
              </button>
            </div>

            {pendingExtractPassword.wrongPassword && (
              <p className="mt-2 text-xs font-medium text-rose-600 dark:text-rose-400">
                {t.dialogs.extractWrongPassword}
              </p>
            )}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                disabled={extractBusy}
                onClick={() => setPendingExtractPassword(null)}
                className="rounded-xl bg-neutral-200 px-4 py-2 text-xs font-medium text-neutral-800 hover:bg-neutral-300 disabled:opacity-40 dark:bg-neutral-800 dark:text-neutral-200 dark:hover:bg-neutral-700"
              >
                {t.dialogs.cancel}
              </button>
              <button
                type="submit"
                disabled={extractBusy || !extractPw}
                className="rounded-xl bg-[#0072DE] px-4 py-2 text-xs font-medium text-white hover:bg-[#0064C4] disabled:opacity-45"
              >
                {extractBusy ? "..." : t.dialogs.extractPasswordBtn}
              </button>
            </div>
          </form>
        </div>
      )}
    </>
  );
}
