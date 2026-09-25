import { DEFAULT_APPEARANCE, type AppearanceSettings } from "./types";

/**
 * Normalize account and browser appearance settings. `linkPreview` is a retired
 * legacy field: native anchor behavior and browser status UI are never toggled
 * by the dashboard, so it must not survive into active preference state.
 */
export function normalizeAppearance(raw: (Partial<AppearanceSettings> & { linkPreview?: unknown }) | null | undefined): AppearanceSettings {
  const saved = raw
    ? Object.fromEntries(Object.entries(raw).filter(([key]) => key !== "linkPreview")) as Partial<AppearanceSettings>
    : {};
  const base: AppearanceSettings = { ...DEFAULT_APPEARANCE, ...saved };
  if (base.sidebarOrientation !== "right") base.sidebarOrientation = "left";
  base.animatedBackground = { ...DEFAULT_APPEARANCE.animatedBackground, ...(base.animatedBackground ?? {}) };
  base.backToTop = { ...DEFAULT_APPEARANCE.backToTop, ...(base.backToTop ?? {}) };
  // Fail closed: an unknown value can never enable the preview UI.
  if (base.linkPreviewBehavior !== "hover") base.linkPreviewBehavior = "disabled";
  return base;
}
