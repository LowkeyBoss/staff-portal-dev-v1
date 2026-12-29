import type { ChangelogCategory } from "./types";

/** One entry = one version or one dated change. A version BUNDLE carries a
 * semantic category list (`sections`, categories with change lists — the
 * built-in shape); a single individual change carries one `category` instead.
 * Older release bundles may have a known date but no exact time or category. */
export interface DevelopmentLogEntry {
  deletedAt?:string|null;
  id: string;
  title: string;
  category: ChangelogCategory | null;
  description: string;
  recordedAt: string | null;
  precision: "time" | "date" | null;
  version: string | null;
  build: string | null;
  author: string | null;
  source: string | null;
  status: "draft" | "published" | "archived";
  sections?: Array<{ category: ChangelogCategory; items: string[] }>;
  createdAt: string | null;
  updatedAt: string | null;
}
export type DevelopmentLogSection = NonNullable<DevelopmentLogEntry["sections"]>[number];
export type DevelopmentLogInput = Pick<DevelopmentLogEntry, "title" | "description" | "category" | "version" | "build" | "source"> & {
  status: "draft" | "published";
  /** Bundle mode: 1–12 semantic sections (category NULL for bundle entries). */
  sections?: DevelopmentLogSection[];
};

export const DEVELOPMENT_CATEGORIES: readonly ChangelogCategory[] = [
  "added", "changed", "fixed", "improved", "security", "deprecated", "removed", "infrastructure",
];

/** NULL (unknown) dates are last. IDs make ties deterministic, not insertion order. */
export function newestChangesFirst<T extends Pick<DevelopmentLogEntry, "id" | "recordedAt">>(entries: readonly T[]): T[] {
  return [...entries].sort((a, b) => {
    if (!a.recordedAt || !b.recordedAt) return a.recordedAt ? -1 : b.recordedAt ? 1 : b.id.localeCompare(a.id);
    return Date.parse(b.recordedAt) - Date.parse(a.recordedAt) || b.id.localeCompare(a.id);
  });
}

/** The seven implementation changes fold into ONE bundle entry (one entry = one
 * version). Never invent timestamps: the folded row keeps the minimum of its
 * source rows' recordedAt, and migration 0007 / the demo seed reuse this exact
 * title and summary so every surface tells the same story. */
export const IMPL_FOLD_ID = "impl-folded-bundle";
export const IMPL_FOLD_TITLE = "Staff Records, Staff History and shared dialog systems";
export const IMPL_FOLD_SUMMARY =
  "Implementation pass adding restricted Staff Records, the Staff History Manager, shared premium dialogs, refreshed application dialogs, restored toast progress, single-prompt session renewal and the continuous development log.";
const FOLD_SECTION_ORDER: readonly ChangelogCategory[] = ["added", "fixed", "improved", "changed"];

/** Groups implementation rows into the folded bundle's semantic sections. */
export function foldImplementationRows<T extends { title: string; description: string; category: ChangelogCategory | null }>(
  rows: readonly T[],
): Pick<DevelopmentLogEntry, "id" | "title" | "description" | "category" | "sections"> {
  const sections = FOLD_SECTION_ORDER.map((category) => ({
    category,
    items: rows.filter((row) => row.category === category).map((row) => `${row.title}. ${row.description}`),
  })).filter((section) => section.items.length > 0);
  return { id: IMPL_FOLD_ID, title: IMPL_FOLD_TITLE, description: IMPL_FOLD_SUMMARY, category: null, sections };
}

/** Event descriptions recorded when this implementation is installed in a
 * production DB, or when a new demo store is initialized. Never backdated. */
export const IMPLEMENTATION_CHANGES: ReadonlyArray<{ id: string; title: string; category: ChangelogCategory; description: string }> = [
  { id: "impl-toast-progress", title: "Toast progress restored", category: "fixed", description: "Shared notifications show a green remaining-time bar synchronized with dismissal, including hover and keyboard focus pause and reduced-motion handling." },
  { id: "impl-session-renewal", title: "Single session renewal warning", category: "fixed", description: "Extend Session now renews the server-authoritative session token and resets the countdown without a follow-up popup or toast; failures stay in the warning dialog." },
  { id: "impl-staff-records", title: "Private Staff Records manager", category: "added", description: "Restricted internal warnings, concerns and administrative actions can be created, edited, resolved, archived and deleted with server-enforced permissions, rank ceilings and audit trails." },
  { id: "impl-staff-history", title: "Staff History Manager", category: "added", description: "Authorized staff can manage dated profile milestones, search/filter events and preview the exact profile timeline, always newest by actual event date." },
  { id: "impl-modal-system", title: "Shared premium modal system", category: "improved", description: "Dashboard dialogs share responsive surfaces, animated backdrops, accessible close controls, focus trapping, keyboard navigation, reduced-motion behavior and managed overlay stacking." },
  { id: "impl-app-modals", title: "Staff Application dialogs refreshed", category: "improved", description: "Application previews, details, historical views, draft editing, version restore and confirmations use the shared premium modal presentation without changing their data." },
  { id: "impl-development-log", title: "Continuous chronological changelog", category: "changed", description: "Changelog entries now record authoritative date and time, category, source and optional build metadata. The newest changes lead; older releases remain undated where their dates are unknown." },
];
