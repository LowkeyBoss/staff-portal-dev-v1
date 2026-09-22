import { APP_CONFIG } from "@/config/app.config";
import type { AppearanceSettings, ProfileLink, UserPreferences, UserSettings } from "@/lib/types";
import { DEFAULT_APPEARANCE } from "@/lib/types";
import { uid } from "@/lib/utils";
import type { SettingsService, UploadService } from "../types";
import { commit, delay, findStaff, getState, nowIso, pushAudit } from "./store";

const STORE_KEY = "ph.user-settings";

/** Which account the settings belong to — read from the active session. */
function currentUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storage.session) ?? window.sessionStorage.getItem(APP_CONFIG.storage.session);
    return raw ? (JSON.parse(raw) as { userId: string }).userId : null;
  } catch {
    return null;
  }
}

function readAll(): Record<string, UserSettings> {
  if (typeof window === "undefined") return {};
  try {
    return JSON.parse(window.localStorage.getItem(STORE_KEY) ?? "{}") as Record<string, UserSettings>;
  } catch {
    return {};
  }
}
function writeAll(all: Record<string, UserSettings>): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(all));
  } catch {
    /* ignore */
  }
}

/**
 * Per-account settings store.
 *
 * In demo this persists per user id so signing in as someone else restores *their* look.
 * In production `apiSettingsService` PUTs the same payload to `/api/settings`, so a member's
 * theme, accent, palette, background and preferences follow them to any device.
 */
export const mockSettingsService: SettingsService = {
  async load() {
    const id = currentUserId();
    if (!id) return null;
    await delay(0.3);
    return readAll()[id] ?? null;
  },

  async saveAppearance(appearance: AppearanceSettings) {
    const id = currentUserId();
    if (!id) return;
    const all = readAll();
    all[id] = { ...(all[id] ?? blank()), appearance, updatedAt: nowIso() };
    writeAll(all);
  },

  async saveTheme(patch) {
    const id = currentUserId();
    if (!id) return;
    const all = readAll();
    all[id] = { ...(all[id] ?? blank()), ...patch, updatedAt: nowIso() };
    writeAll(all);
  },

  async saveNotifications(notifications: UserPreferences["notifications"]) {
    const id = currentUserId();
    if (!id) return;
    const all = readAll();
    all[id] = { ...(all[id] ?? blank()), notifications, updatedAt: nowIso() };
    writeAll(all);
    pushAudit({ actorId: id, action: "settings.updated", targetType: "settings", severity: "info", summary: "Notification preferences updated" });
    commit();
  },

  async saveLanguage(language: string) {
    const id = currentUserId();
    if (!id) return;
    const all = readAll();
    all[id] = { ...(all[id] ?? blank()), language, updatedAt: nowIso() };
    writeAll(all);
  },

  async reset() {
    const id = currentUserId();
    if (!id) return;
    const all = readAll();
    delete all[id];
    writeAll(all);
  },

  /* ---- profile links (partners / connected profiles) ---- */
  async listLinks(staffId) {
    await delay(0.3);
    return [...(getState().profileLinks[staffId] ?? [])];
  },

  async addLink(staffId, input, actorId) {
    await delay(0.6);
    const state = getState();
    const partner = input.staffId ? findStaff(input.staffId) : null;
    const link: ProfileLink = {
      id: uid("PL"),
      staffId: input.staffId ?? null,
      displayName: partner?.displayName ?? input.displayName.trim(),
      avatar: partner?.avatar ?? input.avatar ?? null,
      relationship: input.relationship,
      since: input.since ?? null,
      note: input.note ?? null,
      // Links to staff start unconfirmed until the other person accepts; external links are instant.
      confirmed: !input.staffId,
    };
    state.profileLinks[staffId] = [...(state.profileLinks[staffId] ?? []), link];
    if (input.staffId) {
      const mirror: ProfileLink = { ...link, id: uid("PL"), staffId, displayName: findStaff(staffId)?.displayName ?? "Staff member", avatar: findStaff(staffId)?.avatar ?? null, confirmed: false };
      state.profileLinks[input.staffId] = [...(state.profileLinks[input.staffId] ?? []), mirror];
    }
    pushAudit({ actorId, action: "settings.updated", targetType: "staff", targetId: staffId, severity: "info", summary: `Connected profile: ${link.displayName}` });
    commit();
    return [...state.profileLinks[staffId]!];
  },

  async confirmLink(staffId, linkId) {
    await delay(0.3);
    const list = getState().profileLinks[staffId] ?? [];
    const link = list.find((l) => l.id === linkId);
    if (link) link.confirmed = true;
    commit();
    return [...list];
  },

  async removeLink(staffId, linkId) {
    await delay(0.3);
    const state = getState();
    const removed = (state.profileLinks[staffId] ?? []).find((l) => l.id === linkId);
    state.profileLinks[staffId] = (state.profileLinks[staffId] ?? []).filter((l) => l.id !== linkId);
    if (removed?.staffId) {
      state.profileLinks[removed.staffId] = (state.profileLinks[removed.staffId] ?? []).filter((l) => l.staffId !== staffId);
    }
    commit();
    return [...(state.profileLinks[staffId] ?? [])];
  },
};

function blank(): UserSettings {
  return { language: "en", appearance: DEFAULT_APPEARANCE, notifications: { announcements: true, evaluations: true, training: true, birthdays: true, requests: true, security: true }, theme: "dark", accentId: "pride", accentCustom: null, paletteId: "midnight", paletteCustom: null, updatedAt: nowIso() };
}

/**
 * Image uploads.
 *
 * Preferred path: the file is sent to Cloudinary (unsigned upload preset) and only the
 * resulting secure URL is stored in the backend. If the user pastes a URL instead, it goes
 * straight to the backend with no Cloudinary round-trip.
 */
export const mockUploadService: UploadService = {
  isConfigured() {
    return Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME && process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET);
  },

  async uploadImage(file, folder = "staff") {
    const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
    if (file.size > 8_000_000) throw new Error("Images must be under 8 MB.");
    if (!file.type.startsWith("image/")) throw new Error("That file isn't an image.");

    if (cloud && preset) {
      const body = new FormData();
      body.append("file", file);
      body.append("upload_preset", preset);
      body.append("folder", `pridehaven/${folder}`);
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/image/upload`, { method: "POST", body });
      if (!res.ok) throw new Error("Cloudinary rejected the upload.");
      const data = (await res.json()) as { secure_url: string };
      return data.secure_url;
    }

    // No Cloudinary configured (demo): fall back to an inline data URL so the flow still works.
    return new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read that file."));
      reader.readAsDataURL(file);
    });
  },

  /**
   * Animated background media (GIF / MP4). Profile images are small enough to
   * fall back to data URLs in a demo, but background video is not — without
   * Cloudinary we refuse to store it, so the UI previews it session-only
   * instead of pretending it persisted.
   */
  async uploadMedia(file, folder = "backgrounds") {
    const cloud = process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
    const preset = process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
    const isGif = file.type === "image/gif";
    const isMp4 = file.type === "video/mp4";
    if (!isGif && !isMp4) throw new Error("Animated backgrounds accept GIF or MP4 files only.");
    const maxBytes = isGif ? 25_000_000 : 100_000_000;
    if (file.size > maxBytes) throw new Error(`${isGif ? "GIF" : "Video"} must be under ${Math.round(maxBytes / 1_000_000)} MB.`);

    if (cloud && preset) {
      const body = new FormData();
      body.append("file", file);
      body.append("upload_preset", preset);
      body.append("folder", `pridehaven/${folder}`);
      const endpoint = isGif ? "image/upload" : "video/upload";
      const res = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/${endpoint}`, { method: "POST", body });
      if (!res.ok) throw new Error("Cloudinary rejected the upload.");
      const data = (await res.json()) as { secure_url: string };
      return data.secure_url;
    }

    throw new Error("Media storage (Cloudinary) is not configured, so this file can't be saved. You can still preview it for this session, or paste a direct .gif / .mp4 URL.");
  },

  /** Pasted URLs bypass Cloudinary entirely and are stored as-is. */
  async useUrl(url) {
    if (!/^https?:\/\//i.test(url.trim())) throw new Error("Enter a full http(s) image URL.");
    return url.trim();
  },
};
