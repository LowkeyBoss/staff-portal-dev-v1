/**
 * Changelog domain model.
 *
 * The changelog is a **chronological development log**, not a release index:
 *
 *  - every entry carries an authoritative recorded timestamp,
 *  - the timeline is always newest → oldest,
 *  - a version/build identifier is optional metadata, never invented,
 *  - entries are grouped semantically (Added / Changed / Fixed / …) inside that
 *    single chronological stream.
 *
 * Legacy release-style entries (a version with sections) keep rendering: they are
 * normalized into the same shape and sorted by their best available recorded
 * moment. Entries whose real time is unknown keep `timePrecision: "date"` so the
 * UI shows the date and never fabricates a time.
 */

import type { ChangelogEntry } from "./types";

export type ChangelogCategory = "added" | "changed" | "improved" | "fixed" | "security" | "deprecated" | "removed" | "infrastructure";

export interface ChangelogCategoryMeta {
  id: ChangelogCategory;
  label: string;
  description: string;
  tone: "success" | "info" | "accent" | "danger" | "warning" | "neutral" | "violet";
}

/** Semantic categories used to group changes inside the chronological stream. */
export const CHANGELOG_CATEGORIES: readonly ChangelogCategoryMeta[] = [
  { id: "added", label: "Added", description: "New capability, page or system.", tone: "success" },
  { id: "changed", label: "Changed", description: "Existing behaviour that now works differently.", tone: "info" },
  { id: "improved", label: "Improved", description: "A refinement of something that already existed.", tone: "accent" },
  { id: "fixed", label: "Fixed", description: "A defect that was corrected.", tone: "violet" },
  { id: "security", label: "Security", description: "Authorization, session or data-protection work.", tone: "danger" },
  { id: "deprecated", label: "Deprecated", description: "Something scheduled for removal.", tone: "warning" },
  { id: "removed", label: "Removed", description: "Something that is gone.", tone: "warning" },
  { id: "infrastructure", label: "Infrastructure", description: "Schema, deployment and internal platform work with user-visible effect.", tone: "neutral" },
];

const CATEGORY_INDEX = new Map(CHANGELOG_CATEGORIES.map((c) => [c.id, c]));

export function isChangelogCategory(value: unknown): value is ChangelogCategory {
  return typeof value === "string" && CATEGORY_INDEX.has(value as ChangelogCategory);
}

export function categoryMeta(category: string | null | undefined): ChangelogCategoryMeta {
  return CATEGORY_INDEX.get((category ?? "") as ChangelogCategory) ?? CATEGORY_INDEX.get("changed")!;
}

export type ChangelogTimePrecision = "date" | "datetime";
export type ChangelogSource = "user" | "system";

/** Entry shape used by the timeline UI (a superset of the persisted record). */
export interface ChangelogTimelineEntry extends ChangelogEntry {
  category: ChangelogCategory | null;
  description: string;
  occurredAt: string | null;
  timePrecision: ChangelogTimePrecision;
  area: string | null;
  source: ChangelogSource;
  authorName: string | null;
}

const timeOf = (value: string | null | undefined): number => {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

/** Fill defaults so legacy release entries and new changes render identically. */
export function normalizeChangelogEntry(entry: ChangelogEntry): ChangelogTimelineEntry {
  const occurredAt = entry.occurredAt ?? entry.releasedAt ?? (entry.createdAt ? entry.createdAt : null);
  // A legacy entry only ever knew its release date, so it must never be shown
  // with a precise time we do not actually have.
  const precision: ChangelogTimePrecision = entry.timePrecision ?? (entry.occurredAt ? "datetime" : entry.releasedAt ? "date" : "date");
  return {
    ...entry,
    version: entry.version && entry.version.trim() ? entry.version : null,
    category: isChangelogCategory(entry.category) ? (entry.category as ChangelogCategory) : null,
    description: entry.description ?? "",
    occurredAt,
    timePrecision: precision,
    area: entry.area ?? null,
    source: entry.source === "system" ? "system" : "user",
    authorName: entry.authorName ?? entry.createdByName ?? null,
  };
}

/** Newest → oldest. `occurredAt` leads; unknown moments fall to the back. */
export function compareChangelogNewestFirst(a: ChangelogEntry, b: ChangelogEntry): number {
  const byOccurred = timeOf(b.occurredAt ?? b.releasedAt) - timeOf(a.occurredAt ?? a.releasedAt);
  if (byOccurred !== 0) return byOccurred;
  const byCreated = timeOf(b.createdAt) - timeOf(a.createdAt);
  if (byCreated !== 0) return byCreated;
  return String(b.id).localeCompare(String(a.id));
}

export function sortChangelogNewestFirst<T extends ChangelogEntry>(entries: readonly T[]): T[] {
  return [...entries].sort(compareChangelogNewestFirst);
}

/** The moment displayed for an entry, plus whether a time is known. */
export function changelogMoment(entry: ChangelogEntry): { at: string | null; precision: ChangelogTimePrecision } {
  const at = entry.occurredAt ?? entry.releasedAt ?? (entry.createdAt || null);
  const precision: ChangelogTimePrecision = entry.timePrecision ?? (entry.occurredAt ? "datetime" : "date");
  return { at, precision };
}

/** Day bucket key (`YYYY-MM-DD`) for the timeline's date separators. */
export function changelogDayKey(at: string | null): string {
  if (!at) return "unknown";
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "unknown";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export interface ChangelogDayGroup<T extends ChangelogEntry> {
  key: string;
  at: string | null;
  entries: T[];
}

/** Groups a sorted (newest-first) list into consecutive days. */
export function groupChangelogByDay<T extends ChangelogEntry>(entries: readonly T[]): ChangelogDayGroup<T>[] {
  const groups: ChangelogDayGroup<T>[] = [];
  for (const entry of entries) {
    const { at } = changelogMoment(entry);
    const key = changelogDayKey(at);
    const last = groups.at(-1);
    if (last && last.key === key) last.entries.push(entry);
    else groups.push({ key, at, entries: [entry] });
  }
  return groups;
}

export function matchesChangelogQuery(entry: ChangelogEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const sections = (entry.sections ?? []).flatMap((s) => s.items).join(" ");
  return [
    entry.title,
    entry.summary ?? "",
    entry.description ?? "",
    entry.version ?? "",
    entry.area ?? "",
    entry.authorName ?? "",
    categoryMeta(entry.category).label,
    sections,
  ].join(" ").toLowerCase().includes(q);
}

/** Builds an entry with the authoritative "now" timestamp attached. */
export function createChangelogEntry(input: {
  title: string;
  category: ChangelogCategory;
  description: string;
  occurredAt?: string | null;
  timePrecision?: ChangelogTimePrecision;
  version?: string | null;
  area?: string | null;
  source?: ChangelogSource;
  authorName?: string | null;
  createdBy?: string | null;
  status?: "draft" | "published";
}): ChangelogEntry {
  const now = new Date().toISOString();
  return {
    id: "",
    version: input.version?.trim() || null,
    title: input.title,
    summary: "",
    sections: [],
    status: input.status ?? "published",
    releasedAt: null,
    createdBy: input.createdBy ?? null,
    createdByName: input.authorName ?? null,
    createdAt: now,
    updatedAt: now,
    category: input.category,
    description: input.description,
    occurredAt: input.occurredAt ?? now,
    timePrecision: input.timePrecision ?? "datetime",
    area: input.area ?? null,
    source: input.source ?? "user",
    authorName: input.authorName ?? null,
  };
}
