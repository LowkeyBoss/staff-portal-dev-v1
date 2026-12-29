import { isDateFormat } from "@/lib/dates";
import { DEFAULT_APPEARANCE } from "@/lib/i18n";
import type { AppearanceSettings, ProfileLink, UserPreferences, UserSettings } from "@/lib/types";
import type { SettingsService } from "../types";
import { governanceRequest } from "./permissions";
import { ApiError, apiRequestOk } from "./client";

const EMPTY_NOTIFICATIONS: UserPreferences["notifications"] = { announcements: true, evaluations: true, training: true, birthdays: true, requests: true, security: true };
const THEMES = ["dark", "light", "system"] as const;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isNullableText(value: unknown): value is string | null { return value === null || typeof value === "string"; }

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
    const row = await governanceRequest<unknown>("/settings");
    const rawNotifications = isRecord(row) ? row.notifications : null;
    const validNotifications = isRecord(rawNotifications)
      && Object.keys(EMPTY_NOTIFICATIONS).every((key) => typeof rawNotifications[key] === "boolean");
    if (!isRecord(row)
      || typeof row.language !== "string"
      || !isRecord(row.appearance)
      || !validNotifications
      || !(row.theme === null || THEMES.includes(row.theme as typeof THEMES[number]))
      || !isNullableText(row.accentId)
      || !isNullableText(row.accentCustom)
      || !isNullableText(row.paletteId)
      || !isNullableText(row.paletteCustom)
      || (row.updatedAt !== undefined && typeof row.updatedAt !== "string")) {
      throw new ApiError(502, "The settings service returned an incomplete or unsupported response.", "invalid_response");
    }
    return {
      dateFormat: isDateFormat(row.dateFormat) ? row.dateFormat : "MM-DD-YYYY",
      language: row.language,
      appearance: { ...DEFAULT_APPEARANCE, ...(row.appearance as Record<string, unknown>) } as AppearanceSettings,
      notifications: { ...EMPTY_NOTIFICATIONS, ...(row.notifications as Record<string, boolean>) } as UserPreferences["notifications"],
      theme: (row.theme as UserSettings["theme"] | null) ?? "dark",
      accentId: row.accentId ?? "violet",
      accentCustom: row.accentCustom,
      paletteId: row.paletteId ?? "midnight",
      paletteCustom: row.paletteCustom,
      updatedAt: typeof row.updatedAt === "string" ? row.updatedAt : "",
    } satisfies UserSettings;
  },
  async saveAppearance(appearance: AppearanceSettings) {
    await apiRequestOk("/settings", { method: "PUT", body: JSON.stringify({ appearance }) });
  },
  async saveTheme(patch: Partial<Pick<UserSettings, "theme" | "accentId" | "accentCustom" | "paletteId" | "paletteCustom">>) {
    await apiRequestOk("/settings", { method: "PUT", body: JSON.stringify(patch) });
  },
  async saveNotifications(notifications: UserPreferences["notifications"]) {
    await apiRequestOk("/settings", { method: "PUT", body: JSON.stringify({ notifications }) });
  },
  async saveDateFormat(dateFormat) { await apiRequestOk("/settings",{method:"PUT",body:JSON.stringify({dateFormat})}); },
  async saveLanguage(language: string) {
    await apiRequestOk("/settings", { method: "PUT", body: JSON.stringify({ language }) });
  },
  async reset() {
    await apiRequestOk("/settings", { method: "PUT", body: JSON.stringify({ appearance: DEFAULT_APPEARANCE, theme: null, accentId: null, accentCustom: null, paletteId: null, paletteCustom: null }) });
  },
  // No verified backend contract exists for profile connections. Reads and
  // mutations fail explicitly; the profile must not present an empty list as fact.
  async listLinks(): Promise<ProfileLink[]> { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async addLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async confirmLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
  async removeLink() { throw new ApiError(501, "Profile connections are not available until the backend exposes a verified API contract.", "not_implemented"); },
};
