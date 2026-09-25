"use client";

/* Images in this portal come from user-provided URLs (Cloudinary secure URLs,
   pasted addresses or demo data URLs). next/image cannot optimize an arbitrary
   host without changing the existing upload architecture, so every media
   primitive below renders a native element with an explicit, intentional
   rendering strategy. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Image as ImageIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Centralized image rendering.
 *
 * Every image in the dashboard should go through one of these components so the
 * correct strategy is applied per purpose instead of one blanket `object-fit`:
 *
 * | Purpose            | Component        | Strategy                                        |
 * | ------------------ | ---------------- | ----------------------------------------------- |
 * | Avatars            | `CoverImage`     | cover + centred (square/circular crop)          |
 * | Banners            | `BannerImage`    | cover at a fixed aspect ratio + focal position  |
 * | Backgrounds        | `BackgroundMedia`| cover the viewport layer, image **or** video    |
 * | Content / previews | `ContentImage`   | `contain` — natural proportions, never stretched|
 *
 * Shared guarantees: aspect ratio is never distorted (no `object-fill`), the
 * intrinsic resolution is never upscaled beyond the container by CSS tricks,
 * `loading`/`decoding` defaults keep large lists cheap, and every component has
 * a defined failure state instead of a broken-image icon.
 */

export type MediaFit = "cover" | "contain";

const FIT_CLASS: Record<MediaFit, string> = {
  cover: "object-cover",
  contain: "object-contain",
};

export interface MediaProps {
  src: string | null | undefined;
  /** Empty string marks the image as decorative (the default for pure chrome). */
  alt?: string;
  className?: string;
  style?: CSSProperties;
  /** Focal point, e.g. `50% 30%`. Only meaningful with `cover`. */
  position?: string;
  loading?: "lazy" | "eager";
  onError?(): void;
}

/**
 * Low-level media element. Prefer the purpose-built wrappers below; use this
 * directly only when a container already establishes its own sizing.
 */
export function Media({ src, alt = "", className, style, fit = "cover", position, loading = "lazy", onError }: MediaProps & { fit?: MediaFit }) {
  // Track the src that failed rather than a boolean, so a new src recovers
  // automatically without an effect resetting state after render.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return null;
  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={alt === "" ? true : undefined}
      loading={loading}
      decoding="async"
      className={cn("block h-full w-full", FIT_CLASS[fit], className)}
      style={{ objectPosition: position, ...style }}
      onError={() => {
        setFailedSrc(src);
        onError?.();
      }}
    />
  );
}

/**
 * Fills its container edge to edge, cropping the overflow and preserving the
 * source aspect ratio. Use for avatars, thumbnails and any tile that must not
 * show empty space. The container must establish the size.
 */
export function CoverImage({ position = "50% 50%", ...props }: MediaProps) {
  return <Media {...props} fit="cover" position={position} />;
}

/**
 * Content imagery (article, resource, changelog and modal previews). Natural
 * proportions are preserved inside the available box — never stretched, never
 * cropped. `maxHeight` keeps tall sources from dominating a page.
 */
export function ContentImage({ src, alt = "", className, maxHeight = "28rem", rounded = "rounded-xl" }: { src: string | null | undefined; alt?: string; className?: string; maxHeight?: string; rounded?: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return null;
  return (
    <img
      src={src}
      alt={alt}
      aria-hidden={alt === "" ? true : undefined}
      loading="lazy"
      decoding="async"
      className={cn("block h-auto w-auto max-w-full border border-border object-contain", rounded, className)}
      style={{ maxHeight }}
      onError={() => setFailedSrc(src)}
    />
  );
}

/** The portal's single banner aspect ratio. Every banner surface uses it so a
 * banner looks identical wherever it is rendered or previewed. */
export const BANNER_ASPECT = "1100 / 280";

/**
 * Banner surface. Establishes the canonical banner aspect ratio, fills it with
 * the image (aspect ratio preserved, overflow cropped) and honours the stored
 * vertical focal position so nothing important drifts out of frame. Renders the
 * `fallback` (usually a rank/brand gradient) when there is no usable image.
 */
export function BannerImage({
  src,
  alt = "",
  position = 50,
  className,
  imageClassName,
  fallback,
  children,
  ratio = BANNER_ASPECT,
  style,
}: {
  src: string | null | undefined;
  alt?: string;
  /** Vertical focal point 0–100. */
  position?: number;
  className?: string;
  imageClassName?: string;
  fallback?: ReactNode;
  children?: ReactNode;
  /** Override only when a surface genuinely has a different shape (e.g. a hero). */
  ratio?: string | null;
  style?: CSSProperties;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const usable = !!src && failedSrc !== src;
  return (
    <div className={cn("relative w-full overflow-hidden", className)} style={{ aspectRatio: ratio ?? undefined, ...style }}>
      {usable ? (
        <img
          src={src!}
          alt={alt}
          aria-hidden={alt === "" ? true : undefined}
          loading="lazy"
          decoding="async"
          className={cn("absolute inset-0 h-full w-full object-cover", imageClassName)}
          style={{ objectPosition: `50% ${Math.min(100, Math.max(0, position))}%` }}
          onError={() => setFailedSrc(src!)}
        />
      ) : (
        (fallback ?? <div className="absolute inset-0 bg-surface-2" />)
      )}
      {children}
    </div>
  );
}

/**
 * Background media (static image, GIF or MP4). Always covers the layer while
 * preserving the source aspect ratio; video keeps its intrinsic ratio through
 * `object-cover` rather than being squashed to the viewport shape.
 */
export function BackgroundMedia({ src, video, className, style, autoPlay = true, fit = "cover", position = "50% 50%", loading = "eager", onError, onLoad }: { src: string; video: boolean; className?: string; style?: CSSProperties; autoPlay?: boolean; fit?: "cover" | "contain"; position?: string; loading?: "lazy" | "eager"; onError?(): void; onLoad?(): void }) {
  const fitClass = fit === "contain" ? "object-contain" : "object-cover";
  const videoRef = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    // Changing autoPlay alone does not stop an already playing video. Pause it
    // immediately if either the account or OS requests reduced motion.
    if (!autoPlay) element.pause();
    else void element.play().catch(() => undefined);
  }, [src, autoPlay, video]);
  if (video) {
    return (
      <video
        ref={videoRef}
        className={cn("absolute inset-0 h-full w-full", fitClass, className)}
        src={src}
        autoPlay={autoPlay}
        muted
        loop
        playsInline
        preload="auto"
        style={{ objectPosition: position, ...style }}
        onLoadedData={onLoad}
        onError={onError}
      />
    );
  }
  return (
    <img
      className={cn("absolute inset-0 h-full w-full", fitClass, className)}
      src={src}
      alt=""
      aria-hidden
      decoding="async"
      loading={loading}
      style={{ objectPosition: position, ...style }}
      onLoad={onLoad}
      onError={onError}
    />
  );
}

/**
 * Small square/rounded media thumbnail with a neutral placeholder. Used by
 * pickers and list rows so an empty value still occupies its slot instead of
 * collapsing the layout.
 */
export function MediaThumb({ src, className, rounded = "rounded-xl", alt = "" }: { src: string | null | undefined; className?: string; rounded?: string; alt?: string }) {
  return (
    <span className={cn("grid shrink-0 place-items-center overflow-hidden border border-border bg-surface-2 text-subtle", rounded, className)}>
      {src ? <CoverImage src={src} alt={alt} /> : <ImageIcon className="h-5 w-5" aria-hidden />}
    </span>
  );
}
