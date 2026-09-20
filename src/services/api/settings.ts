import { DEFAULT_APPEARANCE } from "@/lib/i18n";
import type { AppearanceSettings, ProfileLink, UserPreferences, UserSettings } from "@/lib/types";
import type { SettingsService } from "../types";
import { governanceRequest } from "./permissions";

const EMPTY_NOTIFICATIONS: UserPreferences["notifications"] = { announcements: true, evaluations: true, training: true, birthdays: true, requests: true, security: true };

interface StoredSettings {
  language: string;
  theme: string | null;
  accentId: string | null;
  accentCustom: string | null;
  paletteId: string | null;
  paletteCustom: string | null;
  appearance: AppearanceSettings | Record<string, never>;
  notifications: Record<string, boolean>;
}

/**
 * Production adapter: per-account preferences persisted in PostgreSQL via
 * /api/settings, so they follow the member across devices.
 */
export const apiSettingsService: SettingsService = {
  async load() {
    try {
      const row = await governanceRequest<StoredSettings>("/settings");
      return {
        language: row.language,
        appearance: { ...DEFAULT_APPEARANCE, ...(row.appearance && typeof row.appearance === "object" ? row.appearance : {}) },
        notifications: { ...EMPTY_NOTIFICATIONS, ...(row.notifications ?? {}) },
        theme: (row.theme as UserSettings["theme"]) ?? "dark",
        accentId: row.accentId ?? "violet",
        accentCustom: row.accentCustom,
        paletteId: row.paletteId ?? "midnight",
        paletteCustom: row.paletteCustom,
        updatedAt: new Date().toISOString(),
      } satisfies UserSettings;
    } catch {
      return null;
    }
  },
  async saveAppearance(appearance: AppearanceSettings) {
    await governanceRequest("/settings", { method: "PUT", body: JSON.stringify({ appearance }) });
  },
  async saveTheme(patch: Partial<Pick<UserSettings, "theme" | "accentId" | "accentCustom" | "paletteId" | "paletteCustom">>) {
    await governanceRequest("/settings", { method: "PUT", body: JSON.stringify(patch) });
  },
  async saveNotifications(notifications: UserPreferences["notifications"]) {
    await governanceRequest("/settings", { method: "PUT", body: JSON.stringify({ notifications }) });
  },
  async saveLanguage(language: string) {
    await governanceRequest("/settings", { method: "PUT", body: JSON.stringify({ language }) });
  },
  async reset() {
    await governanceRequest("/settings", { method: "PUT", body: JSON.stringify({ appearance: DEFAULT_APPEARANCE, theme: null, accentId: null, accentCustom: null, paletteId: null, paletteCustom: null }) });
  },
  // Partner links are not persisted yet: mutations fail loudly instead of pretending.
  async listLinks() { return [] as ProfileLink[]; },
  async addLink() { throw new Error("Partner links are not persisted yet. This workflow is scheduled for a later phase."); },
  async confirmLink() { throw new Error("Partner links are not persisted yet. This workflow is scheduled for a later phase."); },
  async removeLink() { throw new Error("Partner links are not persisted yet. This workflow is scheduled for a later phase."); },
};
