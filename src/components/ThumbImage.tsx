import { memo, useEffect, useState } from "react";
import { Film, ImageOff } from "lucide-react";
import { getMediaUrl, getThumbUrl } from "@/lib/tauri";

interface ThumbImageProps {
  path: string;
  mtime?: number | null;
  size?: number | null;
  mediaType?: string;
  alt?: string;
  className?: string;
  draggable?: boolean;
}

export const ThumbImage = memo(function ThumbImage({
  path,
  mtime,
  size,
  mediaType = "image",
  alt = "",
  className = "h-full w-full object-cover",
  draggable = false,
}: ThumbImageProps) {
  const [stage, setStage] = useState<"thumb" | "asset" | "error">("thumb");

  useEffect(() => {
    setStage("thumb");
  }, [path, mtime, size]);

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
      ? getThumbUrl(path, mtime ?? undefined, size ?? undefined)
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
