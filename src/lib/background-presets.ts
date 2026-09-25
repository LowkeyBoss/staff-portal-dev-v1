import type { AppearanceSettings } from "./types";

/** A personal preset is a snapshot of the existing appearance fields, not a
 * second renderer or a second active-background setting. DB rows belong to one
 * account; applying a row copies these fields into the normal appearance JSON. */
export type SavedBackgroundKind = "image" | "gif" | "video";
export type BackgroundFit = AppearanceSettings["backgroundFit"];
export type BackgroundEffectsSnapshot = Pick<AppearanceSettings, "blur" | "opacity" | "saturation" | "speed" | "scrim" | "vignette" | "parallax" | "effectsIntensity">;

export interface SavedBackgroundInput {
  name: string;
  kind: SavedBackgroundKind;
  mediaUrl: string;
  fit: BackgroundFit;
  position: string;
  effects: BackgroundEffectsSnapshot;
}

export interface SavedBackground extends SavedBackgroundInput {
  id: string;
  createdAt: string;
  updatedAt: string;
}

export const MAX_SAVED_BACKGROUNDS = 32;
export const MAX_CUSTOM_BACKGROUND_BYTES = 4_000_000; // unchanged upload safeguard
export const MAX_BACKGROUND_DATA_URL_CHARS = 6_000_000; // existing safeImage ceiling

export class MediaStorageUnavailableError extends Error {
  constructor() {
    super("Media storage (Cloudinary) is not configured. Use a direct GIF or MP4 URL, or preview the file for this session only.");
    this.name = "MediaStorageUnavailableError";
  }
}

export const isAnimatedImageUrl = (url: string): boolean =>
  /^data:image\/gif[;,]/i.test(url) || /\.gif(?:[?#]|$)/i.test(url);

/** A new animated-library entry must be a direct, persistent media URL. Legacy
 * animatedBackground.mediaUrl values are still read as before. */
export function isSupportedAnimatedUrl(url: string, kind: "gif" | "video"): boolean {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" && (kind === "gif" ? /\.gif$/i : /\.mp4$/i).test(parsed.pathname);
  } catch {
    return false;
  }
}

export function backgroundEffectsFrom(appearance: AppearanceSettings): BackgroundEffectsSnapshot {
  return {
    blur: appearance.blur, opacity: appearance.opacity, saturation: appearance.saturation,
    speed: appearance.speed, scrim: appearance.scrim, vignette: appearance.vignette,
    parallax: appearance.parallax, effectsIntensity: appearance.effectsIntensity,
  };
}

export function snapshotBackground(appearance: AppearanceSettings, kind: SavedBackgroundKind, name: string, mediaUrl: string): SavedBackgroundInput {
  const animated = kind !== "image";
  return {
    name: name.trim(), kind, mediaUrl,
    fit: animated ? appearance.animatedBackground.fit : appearance.backgroundFit,
    position: animated ? appearance.animatedBackground.position : appearance.backgroundPosition,
    effects: backgroundEffectsFrom(appearance),
  };
}

/** Reuses the existing backgroundId/backgroundImage and animatedBackground
 * renderer paths. A static choice pauses, but never discards, the old animated
 * URL; accessibility settings (effects/reduceMotion) are deliberately NOT part
 * of a personal preset and can never be overridden by applying one. */
export function appearanceForSavedBackground(saved: SavedBackground, current: AppearanceSettings): Partial<AppearanceSettings> {
  if (saved.kind === "image") {
    return {
      ...saved.effects,
      backgroundId: "custom", backgroundImage: saved.mediaUrl,
      backgroundFit: saved.fit, backgroundPosition: saved.position,
      animatedBackground: { ...current.animatedBackground, enabled: false },
      selectedBackgroundId: saved.id,
    };
  }
  return {
    ...saved.effects,
    animatedBackground: { enabled: true, source: saved.kind, mediaUrl: saved.mediaUrl, fit: saved.fit, position: saved.position },
    selectedBackgroundId: saved.id,
  };
}
