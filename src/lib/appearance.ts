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
  base.animatedBackground = { ...DEFAULT_APPEARANCE.animatedBackground, ...(base.animatedBackground ?? {}) };
  base.backToTop = { ...DEFAULT_APPEARANCE.backToTop, ...(base.backToTop ?? {}) };
  return base;
}
