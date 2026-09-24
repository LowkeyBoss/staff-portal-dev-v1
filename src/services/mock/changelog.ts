import { APP_CONFIG } from "@/config/app.config";
import type { ChangelogEntry } from "@/lib/types";
import { isChangelogCategory } from "@/lib/changelog";
import { uid } from "@/lib/utils";
import type { ChangelogService } from "../types";
import { clone, commit, delay, getState, nowIso } from "./store";

/**
 * Demo changelog store, backed by the shared mock state (persisted to
 * localStorage for the current day, like every other demo dataset).
 *
 * The changelog is a chronological development log: every entry keeps the
 * authoritative moment it was recorded, and entries without a real recorded
 * time are stored with `timePrecision: "date"` so the UI shows a date and never
 * invents a clock time.
 */
export const mockChangelogService: ChangelogService = {
  async list() {
    await delay();
    const rows = getState().changelog ?? [];
    // Newest → oldest: recorded moment first, then the row's own creation time.
    return clone([...rows].sort((a, b) => {
      const left = new Date(a.occurredAt ?? a.releasedAt ?? a.createdAt).getTime() || 0;
      const right = new Date(b.occurredAt ?? b.releasedAt ?? b.createdAt).getTime() || 0;
      return right - left || String(b.id).localeCompare(String(a.id));
    }));
  },

  async create(input) {
    await delay();
    const state = getState();
    const status = input.status === "archived" ? "archived" : input.status === "published" ? "published" : "draft";
    const now = nowIso();
    const occurredAt = input.occurredAt ?? now;
    const entry: ChangelogEntry = {
      id: uid("cl"),
      // A version is optional metadata; nothing invents one.
      version: input.version?.trim() || null,
      title: input.title?.trim() ?? "",
      summary: input.summary ?? "",
      sections: input.sections ?? [],
      status,
      releasedAt: status === "published" ? occurredAt : null,
      createdBy: currentUserId(),
      createdByName: null,
      createdAt: now,
      updatedAt: now,
      category: isChangelogCategory(input.category) ? input.category : null,
      description: input.description ?? "",
      occurredAt,
      // A bare YYYY-MM-DD means only the day is known.
      timePrecision: input.occurredAt && /^\d{4}-\d{2}-\d{2}$/.test(input.occurredAt.trim()) ? "date" : "datetime",
      area: input.area ?? null,
      source: "user",
      authorName: null,
    };
    state.changelog = [...(state.changelog ?? []), entry];
    commit();
    return clone(entry);
  },

  async update(id, patch) {
    await delay();
    const state = getState();
    const list = state.changelog ?? [];
    const entry = list.find((e) => e.id === id);
    if (!entry) throw new Error("Changelog entry not found.");
    if (patch.title !== undefined) entry.title = patch.title;
    if (patch.summary !== undefined) entry.summary = patch.summary;
    if (patch.description !== undefined) entry.description = patch.description;
    if (patch.category !== undefined) entry.category = isChangelogCategory(patch.category) ? patch.category : null;
    if (patch.area !== undefined) entry.area = patch.area;
    if (patch.version !== undefined) entry.version = patch.version?.trim() || null;
    if (patch.sections !== undefined) entry.sections = patch.sections;
    if (patch.occurredAt !== undefined) {
      entry.occurredAt = patch.occurredAt ?? entry.occurredAt;
      entry.timePrecision = patch.occurredAt && /^\d{4}-\d{2}-\d{2}$/.test(patch.occurredAt.trim()) ? "date" : "datetime";
    }
    if (patch.status !== undefined) {
      entry.status = patch.status;
      if (patch.status === "published" && !entry.releasedAt) entry.releasedAt = entry.occurredAt ?? nowIso();
    }
    entry.updatedAt = nowIso();
    commit();
    return clone(entry);
  },

  async remove(id) {
    await delay();
    const state = getState();
    state.changelog = (state.changelog ?? []).filter((e) => e.id !== id);
    commit();
  },
};

function currentUserId(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(APP_CONFIG.storage.session) ?? window.sessionStorage.getItem(APP_CONFIG.storage.session);
    return raw ? (JSON.parse(raw) as { userId: string }).userId : null;
  } catch {
    return null;
  }
}

/** Guard: never accept an unknown category (mirrors the API route). */
export function isValidChangelogCategory(value: unknown): boolean {
  return isChangelogCategory(value);
}
