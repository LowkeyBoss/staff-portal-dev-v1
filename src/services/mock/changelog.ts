import { APP_CONFIG } from "@/config/app.config";
import type { ChangelogCategory, ChangelogEntry } from "@/lib/types";
import { uid } from "@/lib/utils";
import type { ChangelogService } from "../types";
import { clone, commit, delay, getState, nowIso } from "./store";

const CATEGORIES: ChangelogCategory[] = ["added", "changed", "fixed", "removed", "security", "deprecated"];

/**
 * Demo changelog store, backed by the shared mock state (persisted to
 * localStorage for the current day, like every other demo dataset).
 *
 * No historical entries are seeded — the record genuinely starts empty, and the
 * built-in "V2 dashboard launches" note is rendered by the page itself. This
 * mirrors the production API, which is authoritative for drafts/publishing.
 */
export const mockChangelogService: ChangelogService = {
  async list() {
    await delay();
    const rows = getState().changelog ?? [];
    return clone([...rows].sort((a, b) => (b.releasedAt ?? b.createdAt).localeCompare(a.releasedAt ?? a.createdAt)));
  },

  async create(input) {
    await delay();
    const state = getState();
    const status = input.status === "published" ? "published" : "draft";
    const entry: ChangelogEntry = {
      id: uid("cl"),
      version: input.version,
      title: input.title,
      summary: input.summary,
      sections: input.sections,
      status,
      releasedAt: status === "published" ? (input.releasedAt ?? nowIso()) : input.releasedAt ?? null,
      createdBy: currentUserId(),
      createdAt: nowIso(),
      updatedAt: nowIso(),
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
    if (patch.sections !== undefined) entry.sections = patch.sections;
    if (patch.status !== undefined) {
      entry.status = patch.status;
      if (patch.status === "published" && !entry.releasedAt) entry.releasedAt = nowIso();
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
export function isValidChangelogCategory(value: unknown): value is ChangelogCategory {
  return typeof value === "string" && (CATEGORIES as string[]).includes(value);
}
