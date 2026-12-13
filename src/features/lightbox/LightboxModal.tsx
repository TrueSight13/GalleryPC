import { useEffect, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Edit3,
  ExternalLink,
  Film,
  FolderSearch,
  HardDrive,
  Heart,
  Image as ImageIcon,
  Info,
  Maximize,
  Maximize2,
  Minimize,
  MoreVertical,
  Pause,
  Play,
  Printer,
  Repeat,
  RotateCw,
  Scissors,
  Trash2,
  Volume1,
  Volume2,
  VolumeX,
} from "lucide-react";
import { ThumbImage } from "@/components/ThumbImage";
import { useT } from "@/i18n";
import { formatBytes, formatDateTime, formatDuration } from "@/lib/format";
import {
  getMediaUrl,
  getThumbUrl,
  isTauriEnv,
  winOpenDefaultApp,
  winOpenProperties,
  winPrintFile,
  winRevealInExplorer,
  winSetWallpaper,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";
import { VideoTrimModal } from "./VideoTrimModal";

const SPEEDS = [0.5, 1, 1.5, 2] as const;

function formatLightboxHeaderDate(unixSecs: number, lang: "vi" | "en"): string {
  const d = new Date(unixSecs * 1000);
  if (lang === "en") {
    return new Intl.DateTimeFormat("en-US", {
      month: "long",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(d);
  }
  return new Intl.DateTimeFormat("vi-VN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(d);
}

export function LightboxModal() {
  const t = useT();
  const language = useAppStore((s) => s.language);
  const videoVolume = useAppStore((s) => s.videoVolume);
  const videoMuted = useAppStore((s) => s.videoMuted);
  const setVideoVolume = useAppStore((s) => s.setVideoVolume);
  const setVideoMuted = useAppStore((s) => s.setVideoMuted);
  const items = useGalleryStore((s) => s.items);
  const lightboxIndex = useGalleryStore((s) => s.lightboxIndex);
  const setLightboxIndex = useGalleryStore((s) => s.setLightboxIndex);
  const toggleFavoritePaths = useGalleryStore((s) => s.toggleFavoritePaths);
  const copyPaths = useGalleryStore((s) => s.copyPaths);
  const cutSelectedPaths = useGalleryStore((s) => s.cutSelectedPaths);
  const setConfirmDelete = useGalleryStore((s) => s.setConfirmDelete);
  const confirmDelete = useGalleryStore((s) => s.confirmDelete);
  const renameTarget = useGalleryStore((s) => s.renameTarget);
  const renamePath = useGalleryStore((s) => s.renamePath);
  const setRenameTarget = useGalleryStore((s) => s.setRenameTarget);
  const refreshQuery = useGalleryStore((s) => s.refreshQuery);
  const openLooseFile = useGalleryStore((s) => s.openLooseFile);
  const showToast = useGalleryStore((s) => s.showToast);

  const stageRef = useRef<HTMLDivElement>(null);
  const filmstripRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const moreMenuContainerRef = useRef<HTMLDivElement>(null);
  const ctxMenuRef = useRef<HTMLDivElement>(null);

  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef({
    active: false,
    moved: false,
    startX: 0,
    startY: 0,
    panX: 0,
    panY: 0,
  });
  const clickTimerRef = useRef<number | null>(null);

  const [rotation, setRotation] = useState(0);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [showInfo, setShowInfo] = useState(false);
  const [showFilmstrip, setShowFilmstrip] = useState(false);
  const [previewError, setPreviewError] = useState(false);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(
    null,
  );
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [videoFocused, setVideoFocused] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState("");
  const nameInputRef = useRef<HTMLInputElement>(null);
  const skipInlineCommitRef = useRef(false);
  const enteredFsFromLightboxRef = useRef(false);
  const scrubbingRef = useRef(false);
  const wasPlayingBeforeScrubRef = useRef(false);
  const pendingSeekRef = useRef<number | null>(null);
  const lastSeekTsRef = useRef(0);
  const keySeekMutedRef = useRef(false);
  const [fullLoaded, setFullLoaded] = useState(false);

  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null);
  const [trimOpen, setTrimOpen] = useState(false);
  const [mediaRev, setMediaRev] = useState(0);

  // Video state
  const [playing, setPlaying] = useState(true);
  const [loop, setLoop] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volumeHud, setVolumeHud] = useState<number | null>(null);
  const volumeHudTimerRef = useRef<number | null>(null);
  const lastNonZeroVolumeRef = useRef(videoVolume > 0 ? videoVolume : 0.6);

  const muted = videoMuted || videoVolume <= 0;

  const flashVolumeHud = (pct: number) => {
    setVolumeHud(Math.round(pct));
    if (volumeHudTimerRef.current) {
      window.clearTimeout(volumeHudTimerRef.current);
    }
    volumeHudTimerRef.current = window.setTimeout(() => {
      setVolumeHud(null);
    }, 900);
  };

  const applyVolume = (nextVol: number, showHud = false) => {
    const clamped = Math.min(1, Math.max(0, Number(nextVol.toFixed(2))));
    if (clamped > 0) {
      lastNonZeroVolumeRef.current = clamped;
    }
    setVideoVolume(clamped);
    if (clamped === 0) {
      setVideoMuted(true);
    }
    if (videoRef.current) {
      videoRef.current.volume = clamped;
      if (!scrubbingRef.current && !keySeekMutedRef.current) {
        videoRef.current.muted = clamped === 0;
      }
    }
    if (showHud) flashVolumeHud(clamped * 100);
  };

  const toggleMute = (showHud = false) => {
    if (muted) {
      const restore = videoVolume > 0 ? videoVolume : lastNonZeroVolumeRef.current || 0.5;
      setVideoVolume(restore);
      setVideoMuted(false);
      if (videoRef.current) {
        videoRef.current.volume = restore;
        if (!scrubbingRef.current && !keySeekMutedRef.current) {
          videoRef.current.muted = false;
        }
      }
      if (showHud) flashVolumeHud(restore * 100);
    } else {
      if (videoVolume > 0) lastNonZeroVolumeRef.current = videoVolume;
      setVideoMuted(true);
      if (videoRef.current) {
        videoRef.current.muted = true;
      }
      if (showHud) flashVolumeHud(0);
    }
  };

  const item =
    lightboxIndex !== null && items[lightboxIndex] ? items[lightboxIndex] : null;

  // Reset per-item transforms & menus
  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
    setRotation(0);
    setPreviewError(false);
    setFullLoaded(false);
    setNaturalDims(null);
    setVideoFocused(false);
    setEditingName(false);
    scrubbingRef.current = false;
    pendingSeekRef.current = null;
    keySeekMutedRef.current = false;
    setPlaying(true);
    setCurrentTime(0);
    setDuration(0);
    setCtxMenu(null);
    setMoreMenuOpen(false);
    setTrimOpen(false);
  }, [item?.path]);

  // Sync fullscreen state when Lightbox opens/closes
  useEffect(() => {
    if (lightboxIndex === null) {
      if (enteredFsFromLightboxRef.current) {
        enteredFsFromLightboxRef.current = false;
        if (isTauriEnv()) {
          void getCurrentWindow().setFullscreen(false);
        } else if (document.fullscreenElement) {
          void document.exitFullscreen();
        }
        setIsFullscreen(false);
      }
      return;
    }
    if (isTauriEnv()) {
      void getCurrentWindow()
        .isFullscreen()
        .then((fs) => setIsFullscreen(fs))
        .catch(() => {});
    } else {
      setIsFullscreen(Boolean(document.fullscreenElement));
    }
  }, [lightboxIndex]);

  const toggleFullscreen = async () => {
    const next = !isFullscreen;
    try {
      if (isTauriEnv()) {
        await getCurrentWindow().setFullscreen(next);
      } else if (next) {
        await document.documentElement.requestFullscreen();
      } else if (document.fullscreenElement) {
        await document.exitFullscreen();
      }
      enteredFsFromLightboxRef.current = next;
      setIsFullscreen(next);
    } catch {
      // Ignore fullscreen denial
    }
  };

  // Preload adjacent full-resolution images for instant arrow-key navigation
  useEffect(() => {
    if (lightboxIndex === null) return;
    const offsets = [-1, 1, 2];
    const preloaded: HTMLImageElement[] = [];
    for (const off of offsets) {
      const candidate = items[lightboxIndex + off];
      if (candidate && candidate.mediaType === "image") {
        const img = new window.Image();
        img.src = getMediaUrl(candidate.path);
        preloaded.push(img);
      }
    }
    return () => {
      preloaded.length = 0;
    };
  }, [lightboxIndex, items]);

  // Keep active filmstrip thumbnail centered
  useEffect(() => {
    if (!showFilmstrip || lightboxIndex === null || !filmstripRef.current) return;
    const activeEl = filmstripRef.current.querySelector<HTMLElement>(
      `[data-film-idx="${lightboxIndex}"]`,
    );
    activeEl?.scrollIntoView({
      behavior: "smooth",
      inline: "center",
      block: "nearest",
    });
  }, [lightboxIndex, showFilmstrip]);

  // Close menus on global outside press or window blur
  useEffect(() => {
    if (!ctxMenu && !moreMenuOpen) return;
    const onOutsideDown = (e: Event) => {
      const target = e.target;
      if (
        target instanceof Node &&
        (moreMenuContainerRef.current?.contains(target) ||
          ctxMenuRef.current?.contains(target))
      ) {
        return;
      }
      setCtxMenu(null);
      setMoreMenuOpen(false);
    };
    const onBlur = () => {
      setCtxMenu(null);
      setMoreMenuOpen(false);
    };
    window.addEventListener("pointerdown", onOutsideDown, true);
    window.addEventListener("mousedown", onOutsideDown, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("pointerdown", onOutsideDown, true);
      window.removeEventListener("mousedown", onOutsideDown, true);
      window.removeEventListener("blur", onBlur);
    };
  }, [ctxMenu, moreMenuOpen]);

  // Keyboard navigation & shortcuts in Lightbox
  useEffect(() => {
    if (
      !item ||
      lightboxIndex === null ||
      trimOpen ||
      editingName ||
      renameTarget !== null ||
      confirmDelete !== null
    ) {
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTextInput =
        target &&
        ((target.tagName === "INPUT" &&
          (target as HTMLInputElement).type !== "range") ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable);
      if (isTextInput) {
        return;
      }

      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        setLightboxIndex(null);
        return;
      }
      if (e.key === "F11") {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        if (ctxMenu || moreMenuOpen) {
          setCtxMenu(null);
          setMoreMenuOpen(false);
        } else {
          setLightboxIndex(null);
        }
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        if (item.mediaType === "video" && videoFocused && videoRef.current) {
          const vid = videoRef.current;
          if (e.repeat && !keySeekMutedRef.current) {
            keySeekMutedRef.current = true;
            vid.muted = true;
          }
          const maxDur = vid.duration || duration || 0;
          const step = e.shiftKey ? 1.0 : 0.1;
          const next = Math.max(0, Math.min(maxDur, vid.currentTime - step));
          setCurrentTime(next);
          vid.currentTime = next;
        } else if (lightboxIndex > 0) {
          setLightboxIndex(lightboxIndex - 1);
        }
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        if (item.mediaType === "video" && videoFocused && videoRef.current) {
          const vid = videoRef.current;
          if (e.repeat && !keySeekMutedRef.current) {
            keySeekMutedRef.current = true;
            vid.muted = true;
          }
          const maxDur = vid.duration || duration || 0;
          const step = e.shiftKey ? 1.0 : 0.1;
          const next = Math.max(0, Math.min(maxDur, vid.currentTime + step));
          setCurrentTime(next);
          vid.currentTime = next;
        } else if (lightboxIndex < items.length - 1) {
          setLightboxIndex(lightboxIndex + 1);
        }
      } else if (e.key.toLowerCase() === "i" && !e.ctrlKey) {
        e.preventDefault();
        setShowInfo((v) => !v);
      } else if (e.key.toLowerCase() === "f" && !e.ctrlKey) {
        e.preventDefault();
        setShowFilmstrip((v) => !v);
      } else if (e.ctrlKey && e.key.toLowerCase() === "c") {
        e.preventDefault();
        void copyPaths([item.path]).then(() =>
          showToast(t.toasts.copied.replace("{count}", "1")),
        );
      } else if (e.ctrlKey && e.key.toLowerCase() === "x") {
        e.preventDefault();
        void cutSelectedPaths([item.path]).then(() =>
          showToast(t.toasts.cut.replace("{count}", "1")),
        );
      } else if (e.key === "F2") {
        e.preventDefault();
        setRenameTarget({ path: item.path, currentName: item.name });
      } else if (e.key === "Delete") {
        e.preventDefault();
        setConfirmDelete({
          kind: e.shiftKey ? "permanent" : "recycle",
          paths: [item.path],
        });
      } else if (e.key === "ArrowUp" && item.mediaType === "video") {
        e.preventDefault();
        const base = muted ? 0 : videoVolume;
        applyVolume(base + 0.05, true);
      } else if (e.key === "ArrowDown" && item.mediaType === "video") {
        e.preventDefault();
        const base = muted ? 0 : videoVolume;
        applyVolume(base - 0.05, true);
      } else if (e.key.toLowerCase() === "m" && !e.ctrlKey && item.mediaType === "video") {
        e.preventDefault();
        toggleMute(true);
      } else if (e.key === " " && item.mediaType === "video") {
        e.preventDefault();
        const vid = videoRef.current;
        if (!vid) return;
        if (vid.paused) {
          void vid.play();
          setPlaying(true);
        } else {
          vid.pause();
          setPlaying(false);
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (
        (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
        keySeekMutedRef.current
      ) {
        keySeekMutedRef.current = false;
        if (videoRef.current && !scrubbingRef.current) {
          videoRef.current.muted = muted;
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        setLightboxIndex(null);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("mouseup", onMouseUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("mouseup", onMouseUp);
    };
  }, [
    item,
    lightboxIndex,
    items.length,
    videoFocused,
    duration,
    muted,
    ctxMenu,
    moreMenuOpen,
    trimOpen,
    editingName,
    renameTarget,
    confirmDelete,
    setLightboxIndex,
    copyPaths,
    cutSelectedPaths,
    setConfirmDelete,
    setRenameTarget,
    showToast,
    t,
  ]);

  // Cancel inline filename edit when pressing Mouse Back or Alt+ArrowLeft
  useEffect(() => {
    if (!editingName) return;
    const cancelInlineEdit = () => {
      skipInlineCommitRef.current = true;
      setEditingName(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        cancelInlineEdit();
      }
    };
    const onMouseDown = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
      }
    };
    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        cancelInlineEdit();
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
  }, [editingName]);

  // Release zoom-pan drag even if mouse is released outside Lightbox stage or window loses focus
  useEffect(() => {
    if (lightboxIndex === null) return;
    const finishPan = () => {
      if (!dragRef.current.active) return;
      dragRef.current.active = false;
      setDragging(false);
    };
    window.addEventListener("mouseup", finishPan);
    window.addEventListener("blur", finishPan);
    return () => {
      window.removeEventListener("mouseup", finishPan);
      window.removeEventListener("blur", finishPan);
    };
  }, [lightboxIndex]);

  // Release video scrubbing cleanly even if pointer leaves slider
  useEffect(() => {
    const finishScrub = () => {
      if (!scrubbingRef.current) return;
      scrubbingRef.current = false;
      const vid = videoRef.current;
      const finalTarget = pendingSeekRef.current;
      pendingSeekRef.current = null;
      if (vid) {
        if (finalTarget !== null) {
          vid.currentTime = finalTarget;
        }
        vid.muted = muted;
        if (wasPlayingBeforeScrubRef.current) {
          void vid.play();
        }
      }
    };
    window.addEventListener("pointerup", finishScrub);
    window.addEventListener("pointercancel", finishScrub);
    return () => {
      window.removeEventListener("pointerup", finishScrub);
      window.removeEventListener("pointercancel", finishScrub);
    };
  }, [muted]);

  if (!item || lightboxIndex === null) return null;

  const isVideo = item.mediaType === "video";
  const mediaSrc = getMediaUrl(item.path);
  const thumbSrc = getThumbUrl(item.path, item.modifiedAt, item.size);
  const headerDate = formatLightboxHeaderDate(
    item.takenAt ?? item.modifiedAt,
    language,
  );

  const resetZoom = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const applyZoomAtPoint = (nextZoomRaw: number, clientX: number, clientY: number) => {
    const nextZoom = Math.min(8, Math.max(1, Number(nextZoomRaw.toFixed(3))));
    if (nextZoom <= 1.01) {
      setZoom(1);
      setPan({ x: 0, y: 0 });
      return;
    }

    const el = stageRef.current;
    if (!el) {
      setZoom(nextZoom);
      return;
    }
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const ratio = nextZoom / zoom;

    setZoom(nextZoom);
    setPan((prev) => ({
      x: dx - (dx - prev.x) * ratio,
      y: dy - (dy - prev.y) * ratio,
    }));
  };

  const handleStageWheel = (e: React.WheelEvent) => {
    if (previewError) return;
    if (isVideo) {
      e.preventDefault();
      const base = muted ? 0 : videoVolume;
      const step = e.deltaY < 0 ? 0.05 : -0.05;
      applyVolume(base + step, true);
      return;
    }
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
    applyZoomAtPoint(zoom * factor, e.clientX, e.clientY);
  };

  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || isVideo) return;
    dragRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    if (zoom > 1) setDragging(true);
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.hypot(dx, dy) > 4) {
      dragRef.current.moved = true;
    }
    if (zoom > 1) {
      setPan({
        x: dragRef.current.panX + dx,
        y: dragRef.current.panY + dy,
      });
    }
  };

  const handleStageMouseUp = () => {
    dragRef.current.active = false;
    setDragging(false);
  };

  const beginScrub = () => {
    setVideoFocused(true);
    const vid = videoRef.current;
    if (!vid) return;
    if (!scrubbingRef.current) {
      wasPlayingBeforeScrubRef.current = !vid.paused;
      scrubbingRef.current = true;
      vid.pause();
      vid.muted = true;
    }
  };

  const applyVideoSeek = (vid: HTMLVideoElement, target: number, fast: boolean) => {
    lastSeekTsRef.current = performance.now();
    if (fast && typeof vid.fastSeek === "function") {
      try {
        vid.fastSeek(target);
        return;
      } catch {
        // Fallback to exact currentTime
      }
    }
    vid.currentTime = target;
  };

  const scheduleScrubSeek = (next: number) => {
    setCurrentTime(next);
    pendingSeekRef.current = next;
    const vid = videoRef.current;
    if (!vid) return;
    const now = performance.now();
    if (!vid.seeking && now - lastSeekTsRef.current >= 50) {
      applyVideoSeek(vid, next, scrubbingRef.current);
    }
  };

  const handleVideoSeeked = () => {
    const vid = videoRef.current;
    if (!vid || !scrubbingRef.current) return;
    const pending = pendingSeekRef.current;
    if (pending !== null && Math.abs(vid.currentTime - pending) > 0.04) {
      applyVideoSeek(vid, pending, true);
    }
  };

  const handleStageClick = (e: React.MouseEvent) => {
    if (ctxMenu || moreMenuOpen) {
      setCtxMenu(null);
      setMoreMenuOpen(false);
      return;
    }
    if (dragRef.current.moved) {
      dragRef.current.moved = false;
      return;
    }
    if (
      (e.target as HTMLElement).closest(
        "button, input, video, [data-video-controls]",
      )
    ) {
      return;
    }
    if (videoFocused) {
      setVideoFocused(false);
    }

    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
      return;
    }
    clickTimerRef.current = window.setTimeout(() => {
      clickTimerRef.current = null;
      setChromeVisible((v) => !v);
    }, 190);
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("button, input, video")) return;
    if (clickTimerRef.current) {
      window.clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    setLightboxIndex(null);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setMoreMenuOpen(false);
    setCtxMenu({ x: e.clientX, y: e.clientY });
  };

  const togglePlayPause = () => {
    const vid = videoRef.current;
    if (!vid) return;
    if (vid.paused) {
      void vid.play();
      setPlaying(true);
    } else {
      vid.pause();
      setPlaying(false);
    }
  };

  const cycleSpeed = () => {
    const nextIdx = (speedIdx + 1) % SPEEDS.length;
    setSpeedIdx(nextIdx);
    if (videoRef.current) {
      videoRef.current.playbackRate = SPEEDS[nextIdx];
    }
  };

  const startInlineRename = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!item) return;
    skipInlineCommitRef.current = false;
    setDraftName(item.name);
    setEditingName(true);
    window.requestAnimationFrame(() => {
      const input = nameInputRef.current;
      if (!input) return;
      input.focus();
      const dotIdx = item.name.lastIndexOf(".");
      if (dotIdx > 0) {
        input.setSelectionRange(0, dotIdx);
      } else {
        input.select();
      }
    });
  };

  const commitInlineRename = async () => {
    if (skipInlineCommitRef.current) {
      skipInlineCommitRef.current = false;
      setEditingName(false);
      return;
    }
    skipInlineCommitRef.current = true;
    if (!item) {
      setEditingName(false);
      return;
    }
    const trimmed = draftName.trim();
    setEditingName(false);
    if (!trimmed || trimmed === item.name) return;
    try {
      await renamePath(item.path, trimmed);
      showToast(t.toasts.renamed);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const runSetWallpaper = async () => {
    try {
      await winSetWallpaper(item.path);
      showToast(t.toasts.wallpaperSet);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const runPrint = async () => {
    try {
      await winPrintFile(item.path);
    } catch (err) {
      showToast(String(err), "error");
    }
  };

  const menuWidth = 228;
  const menuHeight = 360;

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-[#F7F7F8] text-neutral-900 select-none dark:bg-[#202020] dark:text-neutral-100">
      {/* Top Overlay Header Bar (hides on 1-click for immersive view) */}
      <div
        className={`absolute inset-x-0 top-0 z-30 flex h-13 items-center justify-between bg-[#F7F7F8]/92 px-3 backdrop-blur-md transition-all duration-200 dark:bg-[#202020]/90 ${
          chromeVisible
            ? "translate-y-0 opacity-100"
            : "pointer-events-none -translate-y-full opacity-0"
        }`}
      >
        {/* Left: Back arrow + (Date, Time) | (Filename.ext - Resolution - Size) */}
        <div className="flex min-w-0 flex-1 items-center gap-2 pr-3">
          <button
            type="button"
            title={t.lightbox.close}
            onClick={() => setLightboxIndex(null)}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
          >
            <ChevronLeft className="h-5 w-5 stroke-[1.8]" />
          </button>
          <span className="shrink-0 text-[15px] font-semibold tracking-tight text-neutral-900 dark:text-neutral-100">
            {headerDate}
          </span>

          <span className="hidden h-4 w-px shrink-0 bg-neutral-300 sm:inline-block dark:bg-neutral-600" />

          <div className="hidden min-w-0 flex-1 items-center gap-3 text-[13px] text-neutral-500 sm:flex dark:text-neutral-400">
            {editingName ? (
              <input
                ref={nameInputRef}
                type="text"
                value={draftName}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setDraftName(e.target.value)}
                onBlur={() => void commitInlineRename()}
                onKeyDown={(e) => {
                  e.stopPropagation();
                  if (e.key === "Enter") {
                    void commitInlineRename();
                  } else if (e.key === "Escape") {
                    skipInlineCommitRef.current = true;
                    setEditingName(false);
                  }
                }}
                className="min-w-[140px] max-w-[360px] flex-1 rounded-md border border-[#0072DE] bg-white px-2 py-0.5 text-[13px] font-medium text-neutral-900 focus:outline-none dark:bg-[#2B2B2B] dark:text-neutral-100"
              />
            ) : (
              <button
                type="button"
                title={`${item.name} — ${t.actions.rename}`}
                onClick={startInlineRename}
                className="min-w-0 truncate rounded-md px-1.5 py-0.5 text-left font-medium text-neutral-800 transition hover:bg-black/[0.06] dark:text-neutral-100 dark:hover:bg-white/[0.08]"
              >
                {item.name}
              </button>
            )}

            {((item.width && item.height) || naturalDims) && (
              <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
                <Maximize2 className="h-3 w-3 opacity-75" />
                <span>
                  {item.width && item.height
                    ? `${item.width} × ${item.height}`
                    : `${naturalDims!.w} × ${naturalDims!.h}`}
                </span>
              </span>
            )}
            <span className="inline-flex shrink-0 items-center gap-1 tabular-nums">
              <HardDrive className="h-3 w-3 opacity-75" />
              <span>{formatBytes(item.size)}</span>
            </span>
          </div>
        </div>

        {/* Right: 5 quick action icons */}
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            title={item.isFavorite ? t.actions.unfavorite : t.actions.favorite}
            onClick={() => void toggleFavoritePaths([item.path], !item.isFavorite)}
            className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
          >
            <Heart
              className={`h-[18px] w-[18px] stroke-[1.7] ${
                item.isFavorite ? "fill-rose-500 text-rose-500" : ""
              }`}
            />
          </button>

          <button
            type="button"
            title={t.lightbox.info}
            onClick={() => setShowInfo((v) => !v)}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
              showInfo
                ? "bg-[#0072DE]/12 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                : "text-neutral-700 hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            }`}
          >
            <Info className="h-[18px] w-[18px] stroke-[1.7]" />
          </button>

          <button
            type="button"
            title={t.actions.deleteRecycle}
            onClick={() =>
              setConfirmDelete({ kind: "recycle", paths: [item.path] })
            }
            className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] hover:text-rose-600 dark:text-neutral-200 dark:hover:bg-white/[0.08] dark:hover:text-rose-400"
          >
            <Trash2 className="h-[18px] w-[18px] stroke-[1.7]" />
          </button>

          {!isVideo && (
            <button
              type="button"
              title={t.lightbox.rotate}
              onClick={() => setRotation((r) => (r + 90) % 360)}
              className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <RotateCw className="h-[18px] w-[18px] stroke-[1.7]" />
            </button>
          )}

          {isVideo && (
            <button
              type="button"
              title={t.lightbox.trim}
              onClick={() => {
                setMoreMenuOpen(false);
                setCtxMenu(null);
                videoRef.current?.pause();
                setTrimOpen(true);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <Scissors className="h-[18px] w-[18px] stroke-[1.7]" />
            </button>
          )}

          <button
            type="button"
            title={
              isFullscreen ? t.lightbox.exitFullscreen : t.lightbox.fullscreen
            }
            onClick={() => void toggleFullscreen()}
            className={`flex h-9 w-9 items-center justify-center rounded-full transition ${
              isFullscreen
                ? "bg-[#0072DE]/12 text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-400"
                : "text-neutral-700 hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            }`}
          >
            {isFullscreen ? (
              <Minimize className="h-[18px] w-[18px] stroke-[1.7]" />
            ) : (
              <Maximize className="h-[18px] w-[18px] stroke-[1.7]" />
            )}
          </button>

          {/* More Menu (⋮) */}
          <div ref={moreMenuContainerRef} className="relative">
            <button
              type="button"
              title={t.toolbar.moreOptions}
              onClick={(e) => {
                e.stopPropagation();
                setCtxMenu(null);
                setMoreMenuOpen((v) => !v);
              }}
              className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
            >
              <MoreVertical className="h-[18px] w-[18px] stroke-[1.7]" />
            </button>

            {moreMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="absolute right-0 top-11 z-50 w-56 rounded-2xl border border-black/[0.06] bg-white p-1.5 text-[13px] shadow-xl dark:border-white/10 dark:bg-[#2D2D2D]"
              >
                <button
                  type="button"
                  onClick={() => {
                    setShowFilmstrip((v) => !v);
                    setMoreMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                >
                  <span className="flex items-center gap-2.5">
                    <Film className="h-4 w-4 text-neutral-500" />
                    {t.lightbox.filmstrip}
                  </span>
                  {showFilmstrip && (
                    <span className="h-2 w-2 rounded-full bg-[#0072DE]" />
                  )}
                </button>

                {isVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      videoRef.current?.pause();
                      setTrimOpen(true);
                    }}
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                  >
                    <Scissors className="h-4 w-4 text-neutral-500" />
                    <span>{t.lightbox.trim}</span>
                  </button>
                )}

                {!isVideo && (
                  <button
                    type="button"
                    onClick={() => {
                      setMoreMenuOpen(false);
                      void runSetWallpaper();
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
                    setMoreMenuOpen(false);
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
                    setMoreMenuOpen(false);
                    void runPrint();
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                >
                  <Printer className="h-4 w-4 text-neutral-500" />
                  <span>{t.actions.print}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    void winOpenProperties(item.path);
                  }}
                  className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
                >
                  <Info className="h-4 w-4 text-neutral-500" />
                  <span>{t.actions.properties}</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Main Viewer Canvas + Optional Info Drawer */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={stageRef}
          onWheel={handleStageWheel}
          onMouseDown={handleStageMouseDown}
          onMouseMove={handleStageMouseMove}
          onMouseUp={handleStageMouseUp}
          onMouseLeave={handleStageMouseUp}
          onClick={handleStageClick}
          onDoubleClick={handleStageDoubleClick}
          onContextMenu={handleContextMenu}
          className={`relative flex flex-1 items-center justify-center overflow-hidden ${
            !isVideo && zoom > 1
              ? dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-default"
          }`}
        >
          {/* Floating Circular Prev / Next Buttons */}
          {lightboxIndex > 0 && (
            <button
              type="button"
              title={t.lightbox.prev}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex(lightboxIndex - 1);
              }}
              className="absolute left-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/55"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}
          {lightboxIndex < items.length - 1 && (
            <button
              type="button"
              title={t.lightbox.next}
              onClick={(e) => {
                e.stopPropagation();
                setLightboxIndex(lightboxIndex + 1);
              }}
              className="absolute right-4 z-20 flex h-10 w-10 items-center justify-center rounded-full bg-black/35 text-white backdrop-blur-sm transition hover:bg-black/55"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {/* Media Content */}
          {previewError ? (
            <div className="flex max-w-md flex-col items-center gap-4 rounded-3xl border border-neutral-200 bg-white p-6 text-center shadow-lg dark:border-[#3D3D3D] dark:bg-[#2D2D2D]">
              <div className="flex h-56 w-64 items-center justify-center overflow-hidden rounded-2xl">
                <ThumbImage
                  path={item.path}
                  mtime={item.modifiedAt}
                  size={item.size}
                  mediaType={item.mediaType}
                  alt={item.name}
                  className="max-h-56 max-w-full rounded-2xl object-contain"
                />
              </div>
              <p className="text-sm text-neutral-600 dark:text-neutral-300">
                {t.lightbox.unsupportedPreview}
              </p>
              <button
                type="button"
                onClick={() => void winOpenDefaultApp(item.path)}
                className="inline-flex items-center gap-2 rounded-full bg-[#0072DE] px-4 py-2 text-sm font-medium text-white transition hover:bg-[#0062BF]"
              >
                <ExternalLink className="h-4 w-4" />
                <span>{t.lightbox.openExternal}</span>
              </button>
            </div>
          ) : isVideo ? (
            <div className="flex h-full w-full flex-col items-center justify-center px-6 pb-4 pt-14">
              {!trimOpen && (
                <video
                  ref={videoRef}
                  key={`${item.path}#${mediaRev}`}
                  src={mediaSrc}
                  autoPlay
                  loop={loop}
                  muted={muted}
                  onClick={(e) => {
                    e.stopPropagation();
                    setVideoFocused(true);
                    togglePlayPause();
                  }}
                  onPlay={() => setPlaying(true)}
                  onPause={() => setPlaying(false)}
                  onTimeUpdate={(e) => {
                    if (!scrubbingRef.current) {
                      setCurrentTime(e.currentTarget.currentTime);
                    }
                  }}
                  onSeeked={handleVideoSeeked}
                  onLoadedMetadata={(e) => {
                    const vid = e.currentTarget;
                    vid.volume = videoVolume;
                    vid.muted = muted;
                    vid.playbackRate = SPEEDS[speedIdx];
                    setDuration(vid.duration || 0);
                    if (vid.videoWidth && vid.videoHeight) {
                      setNaturalDims({
                        w: vid.videoWidth,
                        h: vid.videoHeight,
                      });
                    }
                  }}
                  onError={() => {
                    if (!trimOpen) setPreviewError(true);
                  }}
                  className="max-h-[calc(100%-64px)] max-w-full cursor-pointer rounded-lg object-contain shadow-sm"
                />
              )}

              {volumeHud !== null && (
                <div className="pointer-events-none absolute bottom-20 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/75 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur">
                  {volumeHud === 0 ? (
                    <VolumeX className="h-3.5 w-3.5 text-neutral-300" />
                  ) : volumeHud <= 50 ? (
                    <Volume1 className="h-3.5 w-3.5 text-[#4DA3FF]" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#4DA3FF]" />
                  )}
                  <span className="font-mono tabular-nums">{volumeHud}%</span>
                </div>
              )}

              {/* Clean Video Control Bar */}
              <div
                data-video-controls="true"
                onMouseDown={() => setVideoFocused(true)}
                className={`mt-3 flex w-full max-w-2xl items-center gap-3 rounded-full border bg-white/90 px-4 py-1.5 text-neutral-800 shadow-md backdrop-blur transition dark:bg-[#2D2D2D]/90 dark:text-neutral-100 ${
                  videoFocused
                    ? "border-[#0072DE]/60 ring-1 ring-[#0072DE]/40"
                    : "border-black/[0.06] dark:border-white/10"
                }`}
              >
                <button
                  type="button"
                  onClick={togglePlayPause}
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10"
                >
                  {playing ? (
                    <Pause className="h-4 w-4" />
                  ) : (
                    <Play className="h-4 w-4 fill-current" />
                  )}
                </button>

                <span className="w-11 text-right font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                  {formatDuration(currentTime * 1000) || "00:00"}
                </span>

                <input
                  type="range"
                  min={0}
                  max={duration || 1}
                  step="any"
                  value={currentTime}
                  onPointerDown={beginScrub}
                  onChange={(e) => scheduleScrubSeek(Number(e.target.value))}
                  className="h-1.5 flex-1 cursor-pointer accent-[#0072DE]"
                />

                {videoFocused && (
                  <span className="hidden shrink-0 rounded-full bg-[#0072DE]/12 px-2 py-0.5 font-mono text-[10px] text-[#0072DE] sm:inline dark:bg-blue-500/20 dark:text-blue-300">
                    ←/→ ±0.1s
                  </span>
                )}

                <span className="w-11 font-mono text-[11px] text-neutral-500 dark:text-neutral-400">
                  {formatDuration(duration * 1000) || "00:00"}
                </span>

                <div
                  className="flex shrink-0 items-center gap-1.5"
                  onWheel={(e) => {
                    e.stopPropagation();
                    e.preventDefault();
                    const base = muted ? 0 : videoVolume;
                    applyVolume(base + (e.deltaY < 0 ? 0.05 : -0.05), true);
                  }}
                >
                  <button
                    type="button"
                    title={muted ? t.lightbox.unmute : t.lightbox.mute}
                    onClick={() => toggleMute(true)}
                    className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-black/[0.06] dark:hover:bg-white/10"
                  >
                    {muted ? (
                      <VolumeX className="h-4 w-4 text-neutral-400" />
                    ) : videoVolume <= 0.5 ? (
                      <Volume1 className="h-4 w-4" />
                    ) : (
                      <Volume2 className="h-4 w-4" />
                    )}
                  </button>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.01}
                    value={muted ? 0 : videoVolume}
                    title={`${t.lightbox.volume}: ${Math.round((muted ? 0 : videoVolume) * 100)}%`}
                    onChange={(e) => applyVolume(Number(e.target.value), false)}
                    className="h-1.5 w-20 cursor-pointer accent-[#0072DE]"
                  />
                </div>

                <button
                  type="button"
                  onClick={cycleSpeed}
                  title={t.lightbox.speed}
                  className="rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-xs hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/20"
                >
                  {SPEEDS[speedIdx]}x
                </button>

                <button
                  type="button"
                  onClick={() => setLoop((l) => !l)}
                  title={t.lightbox.loop}
                  className={`flex h-8 w-8 items-center justify-center rounded-full transition ${
                    loop
                      ? "bg-[#0072DE]/15 text-[#0072DE] dark:bg-blue-500/25 dark:text-blue-400"
                      : "hover:bg-black/[0.06] dark:hover:bg-white/10"
                  }`}
                >
                  <Repeat className="h-4 w-4" />
                </button>
              </div>
            </div>
          ) : (
            <>
              {!fullLoaded && thumbSrc && (
                <img
                  src={thumbSrc}
                  alt=""
                  draggable={false}
                  style={{
                    transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                  }}
                  className={`pointer-events-none max-w-full object-contain ${
                    chromeVisible ? "max-h-[calc(100%-52px)] mt-13" : "max-h-full"
                  }`}
                />
              )}
              <img
                key={item.path}
                src={mediaSrc}
                alt={item.name}
                draggable={false}
                onLoad={(e) => {
                  setFullLoaded(true);
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setNaturalDims({
                      w: img.naturalWidth,
                      h: img.naturalHeight,
                    });
                  }
                }}
                onError={() => setPreviewError(true)}
                style={{
                  transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
                }}
                className={`max-w-full object-contain transition-transform ${
                  dragging ? "duration-0" : "duration-75"
                } ${chromeVisible ? "max-h-[calc(100%-52px)] mt-13" : "max-h-full"} ${
                  fullLoaded ? "opacity-100" : "absolute opacity-0"
                }`}
              />
            </>
          )}

          {/* Subtle Zoom Pill (only visible when zoomed > 100%) */}
          {!isVideo && zoom > 1.01 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetZoom();
              }}
              className="absolute bottom-5 left-1/2 z-20 -translate-x-1/2 rounded-full bg-black/65 px-3.5 py-1 text-xs font-medium text-white shadow-lg backdrop-blur-sm transition hover:bg-black/80"
            >
              {Math.round(zoom * 100)}% • {t.lightbox.resetZoom}
            </button>
          )}
        </div>

        {/* Info Side Drawer (I) */}
        {showInfo && (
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
        )}
      </div>

      {/* Optional Bottom Filmstrip (hidden by default; toggle with F or ⋮ menu) */}
      {showFilmstrip && chromeVisible && items.length > 1 && (
        <div
          ref={filmstripRef}
          className="z-20 flex h-18 shrink-0 items-center gap-1.5 overflow-x-auto border-t border-neutral-200/80 bg-[#F7F7F8]/95 px-4 py-2 dark:border-[#3D3D3D] dark:bg-[#161618]/95"
        >
          {items.map((it, idx) => (
            <button
              key={it.id}
              type="button"
              data-film-idx={idx}
              onClick={() => setLightboxIndex(idx)}
              className={`relative h-12 w-12 shrink-0 overflow-hidden rounded-[4px] transition ${
                idx === lightboxIndex
                  ? "ring-2 ring-[#0072DE] scale-105"
                  : "opacity-60 hover:opacity-100"
              }`}
            >
              <ThumbImage
                path={it.path}
                mtime={it.modifiedAt}
                size={it.size}
                mediaType={it.mediaType}
              />
            </button>
          ))}
        </div>
      )}

      {/* Right-Click Context Menu inside Lightbox */}
      {ctxMenu && (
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
              setCtxMenu(null);
              await copyPaths([item.path]);
              showToast(t.toasts.copied.replace("{count}", "1"));
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Copy className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.copy}</span>
          </button>

          <button
            type="button"
            onClick={async () => {
              setCtxMenu(null);
              await cutSelectedPaths([item.path]);
              showToast(t.toasts.cut.replace("{count}", "1"));
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Scissors className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.cut}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              setRenameTarget({ path: item.path, currentName: item.name });
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Edit3 className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.rename}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              setConfirmDelete({ kind: "recycle", paths: [item.path] });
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
                setCtxMenu(null);
                void runSetWallpaper();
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
              setCtxMenu(null);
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
              setCtxMenu(null);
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
              setCtxMenu(null);
              setShowInfo((v) => !v);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Info className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.details}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              void runPrint();
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Printer className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.print}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setCtxMenu(null);
              void winOpenProperties(item.path);
            }}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.04] dark:text-neutral-200 dark:hover:bg-white/[0.06]"
          >
            <Info className="h-4 w-4 text-neutral-500" />
            <span>{t.actions.properties}</span>
          </button>
        </div>
      )}

      {trimOpen && isVideo && (
        <VideoTrimModal
          item={item}
          naturalDims={naturalDims}
          onClose={() => {
            setPreviewError(false);
            setTrimOpen(false);
          }}
          onSaved={(savedPath, overwritten) => {
            setPreviewError(false);
            setTrimOpen(false);
            showToast(t.lightbox.trimSaved);
            if (overwritten) {
              setMediaRev((r) => r + 1);
              if (!useGalleryStore.getState().looseFileMode) {
                void refreshQuery();
              }
              return;
            }
            void (async () => {
              if (useGalleryStore.getState().looseFileMode) {
                await openLooseFile(savedPath);
                return;
              }
              await refreshQuery();
              const updatedItems = useGalleryStore.getState().items;
              const targetKey = savedPath.toLowerCase();
              const foundIdx = updatedItems.findIndex(
                (it) => it.path.toLowerCase() === targetKey,
              );
              if (foundIdx >= 0) {
                setLightboxIndex(foundIdx);
              }
            })();
          }}
        />
      )}
    </div>
  );
}
