import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { ActionModals } from "@/features/dialogs/ActionModals";
import { ContextMenu } from "@/features/gallery/ContextMenu";
import { LightboxModal } from "@/features/lightbox/LightboxModal";
import { getViewerFiles, isTauriEnv } from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

export function ViewerApp() {
  const theme = useAppStore((s) => s.theme);
  const openLooseFiles = useGalleryStore((s) => s.openLooseFiles);
  const toast = useGalleryStore((s) => s.toast);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    if (isTauriEnv()) {
      void getCurrentWindow()
        .setTheme(theme === "dark" ? "dark" : "light")
        .catch(() => {});
    }
  }, [theme]);

  useEffect(() => {
    void (async () => {
      const initial = await getViewerFiles();
      if (initial.length > 0) {
        await openLooseFiles(initial);
      }
    })();

    if (!isTauriEnv()) return;

    let unlistenViewer: (() => void) | undefined;
    void listen<string[]>("viewer-open-files", (event) => {
      if (Array.isArray(event.payload) && event.payload.length > 0) {
        void openLooseFiles(event.payload);
      }
    }).then((fn) => {
      unlistenViewer = fn;
    });

    return () => {
      unlistenViewer?.();
    };
  }, [openLooseFiles]);

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#F7F7F8] text-neutral-900 dark:bg-[#202020] dark:text-neutral-100">
      <LightboxModal />
      <ContextMenu />
      <ActionModals />

      {toast && (
        <div
          className={`pointer-events-none fixed bottom-5 left-1/2 z-50 -translate-x-1/2 rounded-full px-4 py-2 text-xs font-medium text-white shadow-xl backdrop-blur ${
            toast.tone === "error"
              ? "bg-rose-600/95"
              : "bg-neutral-900/90 dark:bg-neutral-800/95"
          }`}
        >
          {toast.text}
        </div>
      )}
    </div>
  );
}
