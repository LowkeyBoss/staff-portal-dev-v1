import { DEFAULT_APPEARANCE, type AppearanceSettings } from "./types";

/**
 * Normalize account and browser appearance settings. `linkPreview` and
 * `linkPreviewBehavior` are retired legacy fields — the dashboard no longer
 * renders its own bottom-left link destination preview, and browser-native
 * status-bar previews cannot be controlled by a webpage.
 */
export function normalizeAppearance(
  raw: (Partial<AppearanceSettings> & { linkPreview?: unknown; linkPreviewBehavior?: unknown }) | null | undefined,
): AppearanceSettings {
  const saved = raw
    ? (Object.fromEntries(
        Object.entries(raw).filter(([key]) => key !== "linkPreview" && key !== "linkPreviewBehavior"),
      ) as Partial<AppearanceSettings>)
    : {};
  const base: AppearanceSettings = { ...DEFAULT_APPEARANCE, ...saved };
  if (base.sidebarOrientation !== "right") base.sidebarOrientation = "left";
  // Backward compat for new background fit/position fields
  if (base.backgroundFit !== "contain") base.backgroundFit = "cover";
  if (typeof base.backgroundPosition !== "string" || !base.backgroundPosition.trim() || base.backgroundPosition.length > 64) {
    base.backgroundPosition = "50% 50%";
  } else {
    // Basic sanitization: allow only safe characters for object-position (percent, px, keywords)
    const pos = base.backgroundPosition.trim();
    if (!/^[a-z0-9%\s.,-]+$/i.test(pos)) base.backgroundPosition = "50% 50%";
  }
  if (typeof base.selectedBackgroundId !== "string" || !/^[a-f0-9-]{36}$/i.test(base.selectedBackgroundId)) {
    base.selectedBackgroundId = null;
  }
  base.animatedBackground = { ...DEFAULT_APPEARANCE.animatedBackground, ...(base.animatedBackground ?? {}) };
  // Older GIF/MP4 configurations always used cover + center, even when the
  // static custom image used another fit or focal point.
  if (base.animatedBackground.fit !== "contain") base.animatedBackground.fit = "cover";
  if (typeof base.animatedBackground.position !== "string" || !/^[a-z0-9%\s.,-]{1,64}$/i.test(base.animatedBackground.position.trim())) {
    base.animatedBackground.position = "50% 50%";
  }
  base.backToTop = { ...DEFAULT_APPEARANCE.backToTop, ...(base.backToTop ?? {}) };
  return base;
}
