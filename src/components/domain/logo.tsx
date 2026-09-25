"use client";

import { useEffect, useState } from "react";
import { addPageScrollListener, getPageScrollTop } from "@/lib/scroll";
import { cn } from "@/lib/utils";
import { getSessionMedia } from "@/lib/media-session";
import { BACKGROUNDS, findBackground, findLibraryBackground, type BackgroundLayer } from "@/config/backgrounds";
import { isAnimatedImageUrl } from "@/lib/background-presets";
import { useBackgroundMotionReduced } from "@/hooks/use-background-motion";
import { useAuth } from "@/providers/auth-provider";
import { useTheme } from "@/providers/theme-provider";
import { BackgroundMedia } from "@/components/ui/media";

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

/**
 * Brand lockup. The mark is 32px and the gap 10px so that, inside a sidebar
 * header padded to match the nav list, the "Pride Haven" text starts on exactly
 * the same x-axis as the navigation labels below it.
 *
 * The two text lines are optically centred against the mark rather than
 * baseline-aligned to the first line only: the block uses a single `leading-4`
 * rhythm so the pair reads as one unit at the mark's vertical centre.
 */
export function Wordmark({ compact, className }: { compact?: boolean; className?: string }) {
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <Logo size={32} />
      {!compact && (
        <span className="flex flex-col justify-center">
          <span className="block font-display text-[15px] font-semibold leading-[18px] tracking-tight text-fg">Pride Haven</span>
          <span className="block text-[10.5px] font-medium uppercase leading-[14px] tracking-[0.16em] text-subtle">Staff Portal</span>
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
 * custom image) with the user's opacity / saturation / speed / scrim settings.
 * Preset layers use the blur control; custom image and animated media stay sharp so
 * the source is not softened or needlessly resampled.
 */
export function AmbientBackground({ intense }: { intense?: boolean }) {
  const { appearance } = useTheme();
  const auth = useAuth();
  const [offset, setOffset] = useState(0);
  const [failedMediaUrl, setFailedMediaUrl] = useState<string | null>(null);
  const [failedCustomUrl, setFailedCustomUrl] = useState<string | null>(null);
  const [, setSessionRevision] = useState(0);
  const reducedMotion = useBackgroundMotionReduced(appearance);

  useEffect(() => {
    const onSessionMedia = () => setSessionRevision((version) => version + 1);
    window.addEventListener("ph:background-session-media", onSessionMedia);
    return () => window.removeEventListener("ph:background-session-media", onSessionMedia);
  }, []);

  useEffect(() => {
    if (auth.status !== "authenticated" || !appearance.parallax || reducedMotion) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- Turning parallax off resets its previously captured scroll offset.
      setOffset(0);
      return;
    }
    const onScroll = () => setOffset(getPageScrollTop() * 0.06);
    onScroll();
    return addPageScrollListener(onScroll);
  }, [auth.status, appearance.parallax, reducedMotion]);

  const curated = findLibraryBackground(appearance.backgroundId);
  const selectedDef = findBackground(appearance.backgroundId) ?? BACKGROUNDS[0]!;
  const staticUrl = curated?.image ?? (selectedDef.id === "custom" ? appearance.backgroundImage : null);
  const animatedAllowed = auth.can("manage:animated_backgrounds");
  // Legacy custom GIF URLs keep working for authorized users, but must not
  // sidestep the animated permission or the reduced-motion fallback.
  const staticIsGif = !!staticUrl && isAnimatedImageUrl(staticUrl);
  const customMediaUnavailable = !!staticUrl && (failedCustomUrl === staticUrl || (staticIsGif && (!animatedAllowed || reducedMotion)));
  const def = customMediaUnavailable ? (findBackground("aurora") ?? BACKGROUNDS[0]!) : selectedDef;
  const intensity = Math.min(1.4, Math.max(0.5, appearance.effectsIntensity ?? 1));
  const speedFactor = Math.max(0.0001, appearance.speed / 100 / intensity);
  const baseOpacity = (intense ? 1.5 : 1) * (appearance.opacity / 100) * intensity;

  // Animated background (GIF / MP4). Only rendered for holders of
  // manage:animated_backgrounds; when the media can't load (or is a GIF under
  // reduced motion) we fall back to the library background instead of a hole.
  const animated = appearance.animatedBackground;
  const sessionMedia = typeof window !== "undefined" ? getSessionMedia() : null;
  const candidateMediaUrl = animated.enabled && animatedAllowed ? (animated.mediaUrl ?? sessionMedia) : null;
  const mediaUrl = candidateMediaUrl && failedMediaUrl !== candidateMediaUrl ? candidateMediaUrl : null;
  const mediaIsVideo = animated.source === "video" || (mediaUrl?.toLowerCase().endsWith(".mp4") ?? false);
  // GIFs can't be paused, so under reduced motion we drop to the static library.
  const showMedia = Boolean(mediaUrl) && !(mediaIsVideo ? false : reducedMotion);
  const mediaFilter = `saturate(${appearance.saturation}%)`;

  // Dashboard artwork is never a public/login background, even during an
  // unauthenticated portal redirect or a sign-out transition.
  if (auth.status !== "authenticated") return null;

  return (
    <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden style={{ transform: appearance.parallax && !reducedMotion ? `translate3d(0, ${-offset}px, 0)` : undefined }}>
      {showMedia && mediaUrl ? (
        <BackgroundMedia
          key={mediaUrl}
          src={mediaUrl}
          video={mediaIsVideo}
          autoPlay={!reducedMotion}
          fit={animated.fit}
          position={animated.position}
          onError={() => setFailedMediaUrl(mediaUrl)}
          style={{ opacity: Math.min(1, baseOpacity), filter: mediaFilter }}
        />
      ) : staticUrl && !customMediaUnavailable ? (
        /* Custom and curated images share the existing media renderer. It keeps
           original quality, preserves aspect via fit and honours the focal
           point; scrim/vignette manage readability without softening images. */
        <BackgroundMedia
          key={staticUrl}
          src={staticUrl}
          video={false}
          fit={appearance.backgroundFit ?? "cover"}
          position={appearance.backgroundPosition ?? "50% 50%"}
          style={{ opacity: Math.min(1, baseOpacity), filter: `saturate(${appearance.saturation}%)` }}
          onError={() => setFailedCustomUrl(staticUrl)}
        />
      ) : (
        def.layers.map((layer, i) => (
          <div
            key={i}
            className={cn("absolute rounded-full", layer.animate && !reducedMotion && appearance.speed > 0 && ANIMATION[layer.animate])}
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
