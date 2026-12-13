import { useCallback, useEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import {
  ArrowLeft,
  ChevronDown,
  Copy,
  FolderOutput,
  Loader2,
  Pause,
  Play,
  Save,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useT } from "@/i18n";
import { formatBytes } from "@/lib/format";
import {
  getMediaUrl,
  isTauriEnv,
  type MediaItem,
  type TrimSaveMode,
  videoTrim,
  type VideoTrimProgress,
} from "@/lib/tauri";
import { useAppStore } from "@/stores/appStore";
import { useGalleryStore } from "@/stores/galleryStore";

interface VideoTrimModalProps {
  item: MediaItem;
  naturalDims: { w: number; h: number } | null;
  onClose: () => void;
  onSaved: (savedPath: string, overwritten: boolean) => void;
}

const MIN_TRIM_GAP_SEC = 0.2;

function formatTrimClock(secs: number): string {
  if (!Number.isFinite(secs) || secs < 0) return "00:00:00";
  const totalSec = Math.floor(secs);
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function VideoTrimModal({
  item,
  naturalDims,
  onClose,
  onSaved,
}: VideoTrimModalProps) {
  const t = useT();
  const showToast = useGalleryStore((s) => s.showToast);
  const videoMuted = useAppStore((s) => s.videoMuted);
  const setVideoMuted = useAppStore((s) => s.setVideoMuted);
  const videoVolume = useAppStore((s) => s.videoVolume);

  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const dragModeRef = useRef<"start" | "end" | "playhead" | null>(null);

  const [duration, setDuration] = useState(
    item.durationMs ? item.durationMs / 1000 : 0,
  );
  const [startSec, setStartSec] = useState(0);
  const [endSec, setEndSec] = useState(
    item.durationMs ? item.durationMs / 1000 : 0,
  );
  const [currentTime, setCurrentTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [saveMenuOpen, setSaveMenuOpen] = useState(false);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savePercent, setSavePercent] = useState(0);
  const [releasedForOverwrite, setReleasedForOverwrite] = useState(false);

  const mediaSrc = getMediaUrl(item.path);

  // Sync volume & mute to preview video
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    v.volume = videoVolume;
    v.muted = videoMuted;
  }, [videoVolume, videoMuted]);

  // Listen to Rust render progress events
  useEffect(() => {
    if (!isTauriEnv()) return;
    let unlisten: (() => void) | undefined;
    void listen<VideoTrimProgress>("video-trim-progress", (ev) => {
      if (typeof ev.payload?.percent === "number") {
        setSavePercent(Math.round(ev.payload.percent));
      }
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const seekTo = useCallback((sec: number) => {
    const v = videoRef.current;
    const clamped = Math.max(0, Math.min(duration || 0, sec));
    setCurrentTime(clamped);
    if (v) {
      v.currentTime = clamped;
    }
  }, [duration]);

  const togglePlay = useCallback(() => {
    const v = videoRef.current;
    if (!v || saving) return;
    if (v.paused) {
      if (v.currentTime < startSec || v.currentTime >= endSec - 0.05) {
        v.currentTime = startSec;
        setCurrentTime(startSec);
      }
      void v.play();
    } else {
      v.pause();
    }
  }, [startSec, endSec, saving]);

  // Keyboard shortcuts: Space (Play/Pause), Left/Right (±0.1s, Shift ±1s), Esc / Back (Close)
  useEffect(() => {
    const dismissTopLayer = () => {
      if (confirmOverwrite) {
        setConfirmOverwrite(false);
      } else if (saveMenuOpen) {
        setSaveMenuOpen(false);
      } else {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (saving) {
        e.preventDefault();
        return;
      }
      if (e.key === "Escape" || (e.altKey && e.key === "ArrowLeft")) {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        dismissTopLayer();
      } else if (e.key === " ") {
        e.preventDefault();
        e.stopPropagation();
        togglePlay();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        e.stopPropagation();
        const step = e.shiftKey ? 1.0 : 0.1;
        const base = videoRef.current?.currentTime ?? currentTime;
        seekTo(Math.max(startSec, base - step));
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        e.stopPropagation();
        const step = e.shiftKey ? 1.0 : 0.1;
        const base = videoRef.current?.currentTime ?? currentTime;
        seekTo(Math.min(endSec, base + step));
      } else if (e.key === "m" || e.key === "M") {
        e.preventDefault();
        setVideoMuted(!videoMuted);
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
        if (!saving) {
          dismissTopLayer();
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
    saving,
    confirmOverwrite,
    saveMenuOpen,
    onClose,
    togglePlay,
    currentTime,
    startSec,
    endSec,
    seekTo,
    videoMuted,
    setVideoMuted,
  ]);

  const timeFromClientX = useCallback(
    (clientX: number): number => {
      const track = trackRef.current;
      if (!track || duration <= 0) return 0;
      const rect = track.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
      return ratio * duration;
    },
    [duration],
  );

  const applyPointerPosition = useCallback(
    (clientX: number) => {
      const mode = dragModeRef.current;
      if (!mode || duration <= 0) return;
      const tSec = timeFromClientX(clientX);

      if (mode === "start") {
        const nextStart = Math.max(0, Math.min(endSec - MIN_TRIM_GAP_SEC, tSec));
        setStartSec(nextStart);
        seekTo(nextStart);
      } else if (mode === "end") {
        const nextEnd = Math.min(duration, Math.max(startSec + MIN_TRIM_GAP_SEC, tSec));
        setEndSec(nextEnd);
        seekTo(nextEnd);
      } else if (mode === "playhead") {
        const clamped = Math.max(startSec, Math.min(endSec, tSec));
        seekTo(clamped);
      }
    },
    [duration, endSec, startSec, timeFromClientX, seekTo],
  );

  const beginDrag = (
    mode: "start" | "end" | "playhead",
    e: React.PointerEvent<HTMLElement>,
  ) => {
    if (saving || duration <= 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragModeRef.current = mode;
    if (videoRef.current && !videoRef.current.paused) {
      videoRef.current.pause();
    }
    e.currentTarget.setPointerCapture(e.pointerId);
    applyPointerPosition(e.clientX);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragModeRef.current) return;
    applyPointerPosition(e.clientX);
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (!dragModeRef.current) return;
    dragModeRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const runSave = async (mode: TrimSaveMode) => {
    if (saving || duration <= 0) return;
    setSaveMenuOpen(false);
    setConfirmOverwrite(false);

    let customOutputPath: string | null = null;
    if (mode === "save_as") {
      const dotIdx = item.name.lastIndexOf(".");
      const stem = dotIdx > 0 ? item.name.slice(0, dotIdx) : item.name;
      const defaultPath = `${item.parentDir}\\${stem}_trim.mp4`;
      const picked = await saveDialog({
        defaultPath,
        filters: [{ name: "MP4 Video", extensions: ["mp4"] }],
      });
      if (!picked) return;
      customOutputPath = picked;
    }

    const sameAsSource =
      mode === "overwrite" ||
      (!!customOutputPath &&
        customOutputPath.replace(/[\\/]+$/, "").toLowerCase() ===
          item.path.replace(/[\\/]+$/, "").toLowerCase());

    setSaving(true);
    setSavePercent(0);

    if (videoRef.current) {
      videoRef.current.pause();
    }

    // Release file read handle on Windows before overwriting original file
    if (sameAsSource) {
      setReleasedForOverwrite(true);
      if (videoRef.current) {
        videoRef.current.removeAttribute("src");
        videoRef.current.load();
      }
      await new Promise((r) => window.setTimeout(r, 90));
    }

    try {
      const savedPath = await videoTrim({
        sourcePath: item.path,
        startMs: Math.round(startSec * 1000),
        endMs: Math.round(endSec * 1000),
        mode,
        customOutputPath,
      });
      onSaved(savedPath, sameAsSource);
    } catch (err) {
      setReleasedForOverwrite(false);
      showToast(String(err), "error");
    } finally {
      setSaving(false);
    }
  };

  const startPct = duration > 0 ? (startSec / duration) * 100 : 0;
  const endPct = duration > 0 ? (endSec / duration) * 100 : 100;
  const playheadPct = duration > 0 ? (currentTime / duration) * 100 : 0;
  const selectedDuration = Math.max(0, endSec - startSec);
  const canSave = !saving && duration > 0 && selectedDuration >= MIN_TRIM_GAP_SEC;
  const displayW = naturalDims?.w ?? item.width;
  const displayH = naturalDims?.h ?? item.height;

  return (
    <div
      onClick={() => setSaveMenuOpen(false)}
      className="fixed inset-0 z-50 flex flex-col bg-[#F7F7F8] text-neutral-900 select-none dark:bg-[#1B1B1B] dark:text-neutral-100"
    >
      {/* Top Bar — Windows 11 Photos Minimalist Trim Header */}
      <div className="relative z-20 flex h-14 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          disabled={saving}
          onClick={onClose}
          title={t.lightbox.trimBack}
          className="flex h-9 w-9 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] disabled:opacity-40 dark:text-neutral-200 dark:hover:bg-white/[0.08]"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>

        <div className="mx-4 min-w-0 truncate text-center text-[13px] font-semibold text-neutral-800 dark:text-neutral-100">
          {item.name}
        </div>

        {/* Save Split / Dropdown Button */}
        <div className="relative flex items-center" onClick={(e) => e.stopPropagation()}>
          <div className="flex items-center overflow-hidden rounded-lg bg-[#0072DE] text-white shadow-sm">
            <button
              type="button"
              disabled={!canSave}
              onClick={() => void runSave("copy")}
              className="flex h-8 items-center gap-1.5 px-3.5 text-xs font-semibold transition hover:bg-[#0064C4] disabled:opacity-50"
            >
              {saving ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>
                    {t.lightbox.trimSaving} {savePercent}%
                  </span>
                </>
              ) : (
                <span>{t.lightbox.trimSave}...</span>
              )}
            </button>
            <button
              type="button"
              disabled={!canSave}
              onClick={() => setSaveMenuOpen((v) => !v)}
              className="flex h-8 w-7 items-center justify-center border-l border-white/20 transition hover:bg-[#0064C4] disabled:opacity-50"
            >
              <ChevronDown className="h-3.5 w-3.5" />
            </button>
          </div>

          {saveMenuOpen && !saving && (
            <div className="absolute right-0 top-10 z-50 w-56 rounded-2xl border border-black/[0.08] bg-white p-1.5 text-[13px] shadow-2xl dark:border-white/10 dark:bg-[#2D2D2D]">
              <button
                type="button"
                onClick={() => void runSave("copy")}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.05] dark:text-neutral-100 dark:hover:bg-white/[0.07]"
              >
                <Copy className="h-4 w-4 text-[#0072DE] dark:text-blue-400" />
                <span>{t.lightbox.trimSaveAsCopy}</span>
              </button>
              <button
                type="button"
                onClick={() => void runSave("save_as")}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-neutral-800 hover:bg-black/[0.05] dark:text-neutral-100 dark:hover:bg-white/[0.07]"
              >
                <FolderOutput className="h-4 w-4 text-neutral-500" />
                <span>{t.lightbox.trimSaveAs}</span>
              </button>
              <div className="my-1 border-t border-black/[0.06] dark:border-white/10" />
              <button
                type="button"
                onClick={() => {
                  setSaveMenuOpen(false);
                  setConfirmOverwrite(true);
                }}
                className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
              >
                <Save className="h-4 w-4" />
                <span>{t.lightbox.trimOverwrite}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Center Video Preview Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden px-6 pb-2">
        {!releasedForOverwrite ? (
          <video
            ref={videoRef}
            src={mediaSrc}
            playsInline
            muted={videoMuted}
            onClick={togglePlay}
            onLoadedMetadata={(e) => {
              const dur = e.currentTarget.duration;
              if (Number.isFinite(dur) && dur > 0) {
                setDuration(dur);
                setStartSec(0);
                setEndSec(dur);
                setCurrentTime(0);
              }
            }}
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onTimeUpdate={(e) => {
              const tNow = e.currentTarget.currentTime;
              if (endSec > startSec && tNow >= endSec) {
                e.currentTarget.currentTime = startSec;
                setCurrentTime(startSec);
                return;
              }
              setCurrentTime(tNow);
            }}
            className="max-h-full max-w-full cursor-pointer rounded-sm object-contain shadow-lg"
          />
        ) : (
          <div className="flex flex-col items-center gap-3 text-neutral-500 dark:text-neutral-400">
            <Loader2 className="h-8 w-8 animate-spin text-[#0072DE]" />
            <span className="text-sm font-medium">
              {t.lightbox.trimSaving} {savePercent}%
            </span>
          </div>
        )}
      </div>

      {/* Bottom Time Readout + Trim Timeline Bar */}
      <div className="flex shrink-0 flex-col items-center gap-3 px-6 pb-3 pt-1">
        {/* Large Centered Clock Readout */}
        <div className="flex items-baseline gap-3 font-mono">
          <span className="text-lg font-semibold tracking-tight text-neutral-900 dark:text-white">
            {formatTrimClock(currentTime)}
          </span>
          <span className="text-sm text-neutral-400">/</span>
          <span className="text-lg font-medium tracking-tight text-neutral-500 dark:text-neutral-400">
            {formatTrimClock(duration)}
          </span>
          <span className="ml-2 rounded-full bg-[#0072DE]/12 px-2.5 py-0.5 text-[11px] font-semibold text-[#0072DE] dark:bg-blue-500/20 dark:text-blue-300">
            {t.lightbox.trimSelected}: {formatTrimClock(selectedDuration)}
          </span>
        </div>

        {/* Timeline Pill Container */}
        <div className="flex w-full max-w-3xl items-center gap-4 rounded-xl border border-black/[0.08] bg-white/90 px-4 py-3 shadow-lg backdrop-blur dark:border-white/[0.08] dark:bg-[#272727]/95">
          {/* Play / Pause */}
          <button
            type="button"
            disabled={saving}
            onClick={togglePlay}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-800 transition hover:bg-black/[0.06] disabled:opacity-40 dark:text-white dark:hover:bg-white/[0.1]"
          >
            {playing ? (
              <Pause className="h-4 w-4 fill-current" />
            ) : (
              <Play className="h-4 w-4 translate-x-[1px] fill-current" />
            )}
          </button>

          {/* Interactive Trim Track */}
          <div
            ref={trackRef}
            onPointerDown={(e) => beginDrag("playhead", e)}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            className="relative flex h-9 flex-1 cursor-pointer items-center touch-none"
          >
            {/* Base Track Rail */}
            <div className="h-1.5 w-full rounded-full bg-neutral-300 dark:bg-white/15" />

            {/* Selected Range Bar */}
            <div
              style={{
                left: `${startPct}%`,
                width: `${Math.max(0, endPct - startPct)}%`,
              }}
              className="pointer-events-none absolute h-1.5 rounded-full bg-[#4DA3FF]"
            />

            {/* Playhead Pin */}
            <div
              style={{ left: `${playheadPct}%` }}
              onPointerDown={(e) => beginDrag("playhead", e)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute top-0 z-20 flex -translate-x-1/2 cursor-ew-resize flex-col items-center"
            >
              <div className="h-3 w-3 rounded-full border-2 border-white bg-[#4DA3FF] shadow-md dark:border-[#272727]" />
              <div className="h-5 w-[2px] bg-[#4DA3FF]" />
            </div>

            {/* Start Handle */}
            <div
              style={{ left: `${startPct}%` }}
              onPointerDown={(e) => beginDrag("start", e)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute z-30 flex h-6 w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-full bg-[#4DA3FF] shadow-md ring-2 ring-white transition hover:scale-110 dark:ring-[#272727]"
              title={formatTrimClock(startSec)}
            >
              <div className="h-2.5 w-[2px] rounded-full bg-[#1B1B1B]" />
            </div>

            {/* End Handle */}
            <div
              style={{ left: `${endPct}%` }}
              onPointerDown={(e) => beginDrag("end", e)}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              className="absolute z-30 flex h-6 w-3.5 -translate-x-1/2 cursor-ew-resize items-center justify-center rounded-full bg-[#4DA3FF] shadow-md ring-2 ring-white transition hover:scale-110 dark:ring-[#272727]"
              title={formatTrimClock(endSec)}
            >
              <div className="h-2.5 w-[2px] rounded-full bg-[#1B1B1B]" />
            </div>
          </div>

          {/* Mute Toggle */}
          <button
            type="button"
            onClick={() => setVideoMuted(!videoMuted)}
            title={videoMuted ? t.lightbox.unmute : t.lightbox.mute}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-neutral-700 transition hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.1]"
          >
            {videoMuted ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>
        </div>

        {/* Footer Metadata + Shortcut Hint */}
        <div className="flex w-full items-center justify-between text-[11px] text-neutral-500 dark:text-neutral-400">
          <div className="flex items-center gap-3">
            <span className="font-semibold uppercase">{item.ext}</span>
            {displayW && displayH && (
              <span>
                {displayW} × {displayH}
              </span>
            )}
            <span>{formatBytes(item.size)}</span>
          </div>
          <span className="hidden sm:inline">{t.lightbox.trimHint}</span>
        </div>
      </div>

      {/* Overwrite Confirmation Dialog */}
      {confirmOverwrite && (
        <div
          onClick={() => setConfirmOverwrite(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-black/10 bg-white p-5 shadow-2xl dark:border-white/10 dark:bg-[#2D2D2D]"
          >
            <h3 className="text-sm font-bold text-neutral-900 dark:text-white">
              {t.lightbox.trimOverwrite}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-neutral-600 dark:text-neutral-300">
              {t.lightbox.trimOverwriteConfirm}
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmOverwrite(false)}
                className="rounded-lg px-3.5 py-1.5 text-xs font-semibold text-neutral-700 hover:bg-black/[0.06] dark:text-neutral-200 dark:hover:bg-white/[0.08]"
              >
                {t.lightbox.trimCancel}
              </button>
              <button
                type="button"
                onClick={() => void runSave("overwrite")}
                className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
              >
                {t.lightbox.trimOverwrite}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
