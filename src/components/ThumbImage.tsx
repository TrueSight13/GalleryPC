import { memo, useEffect, useRef, useState } from "react";
import { Film, ImageOff } from "lucide-react";
import { getMediaUrl, getThumbUrl } from "@/lib/tauri";

interface ThumbImageProps {
  path: string;
  mtime?: number | null;
  size?: number | null;
  mediaType?: string;
  preferFullImage?: boolean;
  onDimensions?: (path: string, width: number, height: number) => void;
  alt?: string;
  className?: string;
  draggable?: boolean;
}

export const ThumbImage = memo(function ThumbImage({
  path,
  mtime,
  size,
  mediaType = "image",
  preferFullImage = false,
  onDimensions,
  alt = "",
  className = "h-full w-full object-cover",
  draggable = false,
}: ThumbImageProps) {
  const [stage, setStage] = useState<"thumb" | "asset" | "error">("thumb");
  const [fullReady, setFullReady] = useState(false);
  const onDimensionsRef = useRef(onDimensions);
  onDimensionsRef.current = onDimensions;

  useEffect(() => {
    setStage("thumb");
    setFullReady(false);
  }, [path, mtime, size, preferFullImage]);

  useEffect(() => {
    if (!preferFullImage || mediaType !== "image") return;
    const fullUrl = getMediaUrl(path);
    if (!fullUrl) return;
    let cancelled = false;
    const preloader = new window.Image();
    preloader.decoding = "async";
    preloader.onload = () => {
      if (!cancelled) {
        if (preloader.naturalWidth > 0 && preloader.naturalHeight > 0) {
          onDimensionsRef.current?.(
            path,
            preloader.naturalWidth,
            preloader.naturalHeight,
          );
        }
        setFullReady(true);
      }
    };
    preloader.src = fullUrl;
    return () => {
      cancelled = true;
      preloader.onload = null;
    };
  }, [path, mediaType, preferFullImage]);

  if (stage === "error") {
    return (
      <div className="flex h-full w-full items-center justify-center bg-neutral-200/70 text-neutral-400 dark:bg-neutral-800/80 dark:text-neutral-500">
        {mediaType === "video" ? (
          <Film className="h-6 w-6 stroke-[1.5]" />
        ) : (
          <ImageOff className="h-6 w-6 stroke-[1.5]" />
        )}
      </div>
    );
  }

  const src =
    stage === "thumb"
      ? fullReady && preferFullImage && mediaType === "image"
        ? getMediaUrl(path)
        : getThumbUrl(path, mtime ?? undefined, size ?? undefined)
      : getMediaUrl(path);

  if (!src) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-neutral-200/70 text-neutral-400 dark:bg-neutral-800/80 dark:text-neutral-500">
        <ImageOff className="h-6 w-6 stroke-[1.5]" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="eager"
      decoding="async"
      draggable={draggable}
      onLoad={(e) => {
        if (
          stage === "asset" &&
          e.currentTarget.naturalWidth > 0 &&
          e.currentTarget.naturalHeight > 0
        ) {
          onDimensionsRef.current?.(
            path,
            e.currentTarget.naturalWidth,
            e.currentTarget.naturalHeight,
          );
        }
      }}
      onError={() => {
        if (stage === "thumb" && mediaType === "image") {
          setStage("asset");
        } else {
          setStage("error");
        }
      }}
      className={className}
    />
  );
});
