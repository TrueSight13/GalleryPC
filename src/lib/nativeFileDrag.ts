import { isTauriEnv, winStartFileDrag } from "@/lib/tauri";

/**
 * Starts a real Windows OLE DoDragDrop (for photos, videos, zips, and folders)
 * from Pointer Events after a 6px movement threshold.
 *
 * Avoids HTML5 `draggable` / `onDragStart`, which is unreliable in Tauri v2 WebView2
 * when `user-select: none` and `-webkit-user-drag: none` are active.
 */
export function startPendingNativeFileDrag(
  e: React.PointerEvent,
  getDragPaths: () => string[],
): void {
  if (!isTauriEnv() || e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest("button, input, textarea, select")) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let started = false;

  const cleanup = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", cleanup);
    window.removeEventListener("pointercancel", cleanup);
  };

  const onPointerMove = (ev: PointerEvent) => {
    if (started) return;
    if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) {
      return;
    }
    started = true;
    cleanup();

    const paths = getDragPaths();
    if (paths.length === 0) return;

    // Suppress any trailing click after the OS drag finishes
    const blockClick = (clickEv: MouseEvent) => {
      clickEv.stopPropagation();
      clickEv.preventDefault();
    };
    window.addEventListener("click", blockClick, { capture: true, once: true });
    window.setTimeout(() => {
      window.removeEventListener("click", blockClick, { capture: true });
    }, 180);

    window.dispatchEvent(new CustomEvent("gallerypc-native-drag-start"));
    void winStartFileDrag(paths).finally(() => {
      window.dispatchEvent(new CustomEvent("gallerypc-native-drag-end"));
    });
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", cleanup);
  window.addEventListener("pointercancel", cleanup);
}
