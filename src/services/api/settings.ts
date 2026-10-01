import { DEFAULT_APPEARANCE } from "@/lib/i18n";
import type { AppearanceSettings, ProfileLink, UserPreferences, UserSettings } from "@/lib/types";
import type { SettingsService } from "../types";
import { governanceRequest } from "./permissions";
import { ApiError } from "./client";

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
  updatedAt?: string;
}

/**
 * Production adapter for the external backend's settings route. The protected
 * GET path was observed, but its authenticated DTO and write contracts still
 * need verification against the backend before production use.
 */
export const apiSettingsService: SettingsService = {
  async load() {
    const row = await governanceRequest<StoredSettings>("/settings");
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      throw new ApiError(502, "The settings service returned an unexpected response.", "invalid_response");
    }
    return {
      language: typeof row.language === "string" ? row.language : "en",
      appearance: { ...DEFAULT_APPEARANCE, ...(row.appearance && typeof row.appearance === "object" ? row.appearance : {}) },
      notifications: { ...EMPTY_NOTIFICATIONS, ...(row.notifications ?? {}) },
      theme: (row.theme as UserSettings["theme"]) ?? "dark",
      accentId: row.accentId ?? "violet",
      accentCustom: row.accentCustom,
      paletteId: row.paletteId ?? "midnight",
      paletteCustom: row.paletteCustom,
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
    } satisfies UserSettings;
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
  // No verified backend contract exists for profile connections. Reads and
  // mutations fail explicitly; the profile must not present an empty list as fact.
  async listLinks(): Promise<ProfileLink[]> { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async addLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async confirmLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async removeLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
};
