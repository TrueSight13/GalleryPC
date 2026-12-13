import { useAppStore } from "@/stores/appStore";
import {
  type FolderDragHoverTarget,
  useGalleryStore,
} from "@/stores/galleryStore";

export interface StartFolderDragParams {
  kind: "thispc" | "folder" | "pin";
  sourcePath: string;
  sourceName: string;
}

function resolveHoverTarget(
  kind: StartFolderDragParams["kind"],
  _sourcePath: string,
  clientX: number,
  clientY: number,
): FolderDragHoverTarget {
  if (kind === "pin") return null;
  const els = document.elementsFromPoint(clientX, clientY);
  for (const el of els) {
    const htmlEl = el as HTMLElement;
    const pinZone = htmlEl.closest?.("[data-pin-drop-zone]");
    if (pinZone) {
      return { kind: "pin-zone" };
    }
  }
  return null;
}

/**
 * Pointer-based in-app drag controller for reordering This PC folders,
 * dragging folders into Pin, and reordering Pin items.
 * Works reliably inside Tauri v2 WebView2 where native IDropTarget blocks HTML5 drag/drop.
 */
export function startPendingFolderDrag(
  e: React.PointerEvent,
  params: StartFolderDragParams,
): void {
  if (e.button !== 0) return;
  const target = e.target as HTMLElement | null;
  if (target?.closest("button, input, textarea, select")) return;

  const startX = e.clientX;
  const startY = e.clientY;
  let active = false;

  const onPointerMove = (ev: PointerEvent) => {
    if (!active) {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) < 6) {
        return;
      }
      active = true;
    }
    const hoverTarget = resolveHoverTarget(
      params.kind,
      params.sourcePath,
      ev.clientX,
      ev.clientY,
    );
    useGalleryStore.getState().setFolderDrag({
      kind: params.kind,
      sourcePath: params.sourcePath,
      sourceName: params.sourceName,
      x: ev.clientX,
      y: ev.clientY,
      hoverTarget,
    });
  };

  const cleanup = () => {
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerCancel);
  };

  const onPointerCancel = () => {
    cleanup();
    if (active) {
      useGalleryStore.getState().setFolderDrag(null);
    }
  };

  const onPointerUp = (ev: PointerEvent) => {
    cleanup();
    if (!active) return;

    // Prevent the trailing click from opening/selecting after a drag
    const blockClick = (clickEv: MouseEvent) => {
      clickEv.stopPropagation();
      clickEv.preventDefault();
    };
    window.addEventListener("click", blockClick, { capture: true, once: true });
    window.setTimeout(() => {
      window.removeEventListener("click", blockClick, { capture: true });
    }, 80);

    const finalTarget = resolveHoverTarget(
      params.kind,
      params.sourcePath,
      ev.clientX,
      ev.clientY,
    );
    useGalleryStore.getState().setFolderDrag(null);

    if (!finalTarget) return;
    if (finalTarget.kind === "thispc") {
      void useGalleryStore
        .getState()
        .reorderThisPcFolders(
          params.sourcePath,
          finalTarget.path,
          finalTarget.position,
        );
    } else if (finalTarget.kind === "pin-zone") {
      useAppStore.getState().pinFolder(params.sourcePath, params.sourceName);
    } else if (finalTarget.kind === "pin-item") {
      useAppStore
        .getState()
        .reorderPinnedFolders(
          params.sourcePath,
          finalTarget.path,
          finalTarget.position,
        );
    }
  };

  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerCancel);
}
