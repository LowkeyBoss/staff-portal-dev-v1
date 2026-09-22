"use client";

/* Background media is intentionally rendered as a native element: URLs may be
   user-provided and are not part of next/image's static remote allowlist. */
/* eslint-disable @next/next/no-img-element */
import { useEffect, useState } from "react";
import { addPageScrollListener, getPageScrollTop } from "@/lib/scroll";
import { cn } from "@/lib/utils";
import { getSessionMedia } from "@/lib/media-session";
import { BACKGROUNDS, findBackground, type BackgroundLayer } from "@/config/backgrounds";
import { useOptionalAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";

export function Logo({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <span className={cn("relative inline-grid shrink-0 place-items-center overflow-hidden rounded-xl shadow-glow", className)} style={{ width: size, height: size }} aria-hidden>
      <span className="absolute inset-0 bg-brand" />
      <span className="absolute inset-x-0 bottom-0 h-1/4 pride-bar opacity-80" />
      <svg viewBox="0 0 24 24" width={size * 0.58} height={size * 0.58} fill="none" stroke="white" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" className="relative drop-shadow">
        <path d="M3 11.5 12 4l9 7.5" />
        <path d="M5.5 10v9h13v-9" />
        <path d="M12 17.5s-3-2-3-4a1.7 1.7 0 0 1 3-1 1.7 1.7 0 0 1 3 1c0 2-3 4-3 4Z" fill="white" stroke="none" />
      </svg>
    </span>
  );
}

export function Wordmark({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Logo size={compact ? 32 : 36} />
      {!compact && (
        <span className="leading-tight">
          <span className="block font-display text-[15px] font-semibold tracking-tight text-fg">Pride Haven</span>
          <span className="block text-[11px] font-medium uppercase tracking-[0.16em] text-subtle">Staff Portal</span>
        </span>
      )}
    </span>
  );
}

const ANIMATION: Record<NonNullable<BackgroundLayer["animate"]>, string> = {
  float: "animate-float",
  "float-slow": "animate-float-slow",
  drift: "animate-drift",
  pulse: "animate-pulse-soft",
  "spin-slow": "animate-float-slow",
};

/**
 * Renders the selected dashboard background from the library (animated, static, pride or
 * custom image) with the user's blur / opacity / saturation / speed / scrim settings.
 */
export function AmbientBackground({ intense }: { intense?: boolean }) {
  const { appearance } = useTheme();
  const auth = useOptionalAuth();
  const [offset, setOffset] = useState(0);
  const [mediaFailed, setMediaFailed] = useState(false);

  useEffect(() => {
    if (!appearance.parallax) {
      setOffset(0);
      return;
    }
    const onScroll = () => setOffset(getPageScrollTop() * 0.06);
    onScroll();
    return addPageScrollListener(onScroll);
  }, [appearance.parallax]);

  const def = (appearance.backgroundId === "custom" ? BACKGROUNDS.find((b) => b.id === "custom") : findBackground(appearance.backgroundId)) ?? BACKGROUNDS[0]!;
  const intensity = Math.min(1.4, Math.max(0.5, appearance.effectsIntensity ?? 1));
  const speedFactor = Math.max(0.0001, appearance.speed / 100 / intensity);
  const baseOpacity = (intense ? 1.5 : 1) * (appearance.opacity / 100) * intensity;

  // Animated background (GIF / MP4). Only rendered for holders of
  // manage:animated_backgrounds; when the media can't load (or is a GIF under
  // reduced motion) we fall back to the library background instead of a hole.
  const animated = appearance.animatedBackground;
  const animatedAllowed = auth?.can("manage:animated_backgrounds") ?? false;
  const sessionMedia = typeof window !== "undefined" ? getSessionMedia() : null;
  const mediaUrl = animated.enabled && animatedAllowed && !mediaFailed ? (animated.mediaUrl ?? sessionMedia) : null;
  const mediaIsVideo = animated.source === "video" || (mediaUrl?.toLowerCase().endsWith(".mp4") ?? false);
  const reducedMotion = appearance.reduceMotion || appearance.effects !== "enabled";
  // GIFs can't be paused, so under reduced motion we drop to the static library.
  const showMedia = Boolean(mediaUrl) && !(mediaIsVideo ? false : reducedMotion);
  const mediaFilter = `saturate(${appearance.saturation}%)`;

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden style={{ transform: appearance.parallax ? `translate3d(0, ${-offset}px, 0)` : undefined }}>
      {showMedia && mediaUrl ? (
        mediaIsVideo ? (
          <video
            className="absolute inset-0 h-full w-full object-cover"
            src={mediaUrl}
            autoPlay={!reducedMotion}
            muted
            loop
            playsInline
            preload="auto"
            onError={() => setMediaFailed(true)}
            style={{ opacity: Math.min(1, baseOpacity), filter: mediaFilter }}
          />
        ) : (
          <img
            className="absolute inset-0 h-full w-full object-cover"
            src={mediaUrl}
            alt=""
            onError={() => setMediaFailed(true)}
            style={{ opacity: Math.min(1, baseOpacity), filter: mediaFilter }}
          />
        )
      ) : def.id === "custom" && appearance.backgroundImage ? (
        <div
          className="absolute inset-0 bg-cover bg-center"
          style={{ backgroundImage: `url(${appearance.backgroundImage})`, filter: `blur(${appearance.blur / 6}px) saturate(${appearance.saturation}%)`, opacity: Math.min(1, baseOpacity) }}
        />
      ) : (
        def.layers.map((layer, i) => (
          <div
            key={i}
            className={cn("absolute rounded-full", layer.animate && appearance.speed > 0 && ANIMATION[layer.animate])}
            style={{
              backgroundImage: layer.image,
              width: `${(layer.size ?? 100) * 0.6}vmax`,
              height: `${(layer.size ?? 100) * 0.6}vmax`,
              left: layer.position?.split(" ")[0] ?? "0%",
              top: layer.position?.split(" ")[1] ?? "0%",
              opacity: (layer.opacity ?? 1) * baseOpacity,
              filter: `blur(${appearance.blur}px) saturate(${appearance.saturation}%)`,
              animationDuration: layer.animate ? `${(layer.animate === "float-slow" ? 26 : layer.animate === "drift" ? 22 : 16) / speedFactor}s` : undefined,
              animationDelay: layer.delay,
              borderRadius: layer.image.includes("repeating") || layer.image.includes("linear-gradient(") ? 0 : undefined,
            }}
          />
        ))
      )}
      {def.overlay === "vignette" && <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_50%,transparent_35%,rgba(0,0,0,0.55))]" />}
      {appearance.vignette && <div className="absolute inset-0 bg-[radial-gradient(circle_at_50%_45%,transparent_40%,rgba(0,0,0,0.45))]" />}
      {/* Animated media is uncontrolled content, so guarantee a readability floor
          on top of it even when the user's own scrim is lighter. */}
      {(() => {
        const scrim = showMedia ? Math.max(appearance.scrim, 45) : appearance.scrim;
        return scrim > 0 ? <div className="absolute inset-0" style={{ background: `color-mix(in oklab, var(--bg) ${scrim}%, transparent)` }} /> : null;
      })()}
    </div>
  );
}
