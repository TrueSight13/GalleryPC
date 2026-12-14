import { Pause, Play, Repeat, Volume1, Volume2, VolumeX } from "lucide-react";
import { useT } from "@/i18n";
import { formatDuration } from "@/lib/format";

interface LightboxVideoControlsProps {
  playing: boolean;
  currentTime: number;
  duration: number;
  videoFocused: boolean;
  muted: boolean;
  videoVolume: number;
  volumeHud: number | null;
  speed: number;
  loop: boolean;
  overlay?: boolean;
  overlayVisible?: boolean;
  onHoverChange?: (hovered: boolean) => void;
  onFocusVideo: () => void;
  onTogglePlayPause: () => void;
  onBeginScrub: () => void;
  onScrubSeek: (timeSec: number) => void;
  onToggleMute: (showHud: boolean) => void;
  onApplyVolume: (vol: number, showHud: boolean) => void;
  onCycleSpeed: () => void;
  onToggleLoop: () => void;
}

export function LightboxVideoControls({
  playing,
  currentTime,
  duration,
  videoFocused,
  muted,
  videoVolume,
  volumeHud,
  speed,
  loop,
  overlay = false,
  overlayVisible = true,
  onHoverChange,
  onFocusVideo,
  onTogglePlayPause,
  onBeginScrub,
  onScrubSeek,
  onToggleMute,
  onApplyVolume,
  onCycleSpeed,
  onToggleLoop,
}: LightboxVideoControlsProps) {
  const t = useT();

  return (
    <>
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
        onMouseDown={onFocusVideo}
        onMouseEnter={() => onHoverChange?.(true)}
        onMouseLeave={() => onHoverChange?.(false)}
        className={`flex items-center gap-3 rounded-full border px-4 py-1.5 shadow-md backdrop-blur transition-all duration-200 ${
          overlay
            ? `absolute bottom-5 left-1/2 z-30 w-[calc(100%-3rem)] max-w-2xl -translate-x-1/2 bg-black/70 text-white ${
                overlayVisible
                  ? "translate-y-0 opacity-100"
                  : "pointer-events-none translate-y-2 opacity-0"
              }`
            : "mt-3 w-full max-w-2xl bg-white/90 text-neutral-800 dark:bg-[#2D2D2D]/90 dark:text-neutral-100"
        } ${
          videoFocused
            ? "border-[#0072DE]/60 ring-1 ring-[#0072DE]/40"
            : overlay
              ? "border-white/15"
              : "border-black/[0.06] dark:border-white/10"
        }`}
      >
        <button
          type="button"
          onClick={onTogglePlayPause}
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
          onPointerDown={onBeginScrub}
          onChange={(e) => onScrubSeek(Number(e.target.value))}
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
            onApplyVolume(base + (e.deltaY < 0 ? 0.05 : -0.05), true);
          }}
        >
          <button
            type="button"
            title={muted ? t.lightbox.unmute : t.lightbox.mute}
            onClick={() => onToggleMute(true)}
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
            onChange={(e) => onApplyVolume(Number(e.target.value), false)}
            className="h-1.5 w-20 cursor-pointer accent-[#0072DE]"
          />
        </div>

        <button
          type="button"
          onClick={onCycleSpeed}
          title={t.lightbox.speed}
          className="rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-xs hover:bg-black/[0.1] dark:bg-white/10 dark:hover:bg-white/20"
        >
          {speed}x
        </button>

        <button
          type="button"
          onClick={onToggleLoop}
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
    </>
  );
}
