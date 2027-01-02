import type { SearchResult } from "@/lib/types";
import { ROLE_META, hasPermission } from "@/lib/permissions";
import { MODERATION_PROCEDURES, PUNISHMENT_GUIDELINES } from "@/data/knowledge";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import type { HandbookService, ModerationService, ResourceService, SearchService } from "../types";
import type { DocumentType, PortalDocument } from "@/lib/documents";
import { toHandbookArticle, toResource } from "../api/documents";
import { clone, commit, delay, getState, staffName } from "./store";

/**
 * Reader-facing documentation services (demo).
 *
 * The demo handbook and resource readers read the same seeded document store
 * the manager tools write, so a publish in the Handbook Manager is visible in
 * the reader immediately — identical behaviour to production. Readers only
 * ever see published, non-hidden, non-archived documents.
 */
function liveDocuments(type: DocumentType): PortalDocument[] {
  return getState().documents
    .filter((d) => d.type === type && d.status === "published" && !d.hidden && !d.archivedAt)
    .sort((a, b) => a.position - b.position || a.title.localeCompare(b.title));
}

/**
 * Slug resolution with rename history: the current address first, then the
 * alias table, so deep links shared before a rename keep working — the same
 * rule the API's getDocumentBySlug applies.
 */
function findLiveBySlug(type: DocumentType, slug: string): PortalDocument | null {
  const current = liveDocuments(type).find((d) => d.slug === slug);
  if (current) return current;
  const alias = getState().documentSlugAliases.find((a) => a.type === type && a.slug === slug);
  if (!alias) return null;
  return liveDocuments(type).find((d) => d.id === alias.documentId) ?? null;
}

export const mockResourceService: ResourceService = {
  async list() {
    await delay();
    return liveDocuments("resource").map(toResource);
  },
  async getBySlug(slug) {
    await delay(0.7);
    const doc = findLiveBySlug("resource", slug);
    return doc ? toResource(doc) : null;
  },
  async getFavorites(userId) {
    await delay(0.3);
    return [...(getState().favorites[userId] ?? [])];
  },
  async toggleFavorite(userId, resourceId) {
    await delay(0.3);
    const favorites = getState().favorites;
    const current = favorites[userId] ?? [];
    favorites[userId] = current.includes(resourceId) ? current.filter((id) => id !== resourceId) : [...current, resourceId];
    commit();
    return [...favorites[userId]];
  },
};

export const mockHandbookService: HandbookService = {
  async list() {
    await delay(0.8);
    return liveDocuments("handbook").map(toHandbookArticle);
  },
  async getBySlug(slug) {
    await delay(0.6);
    const doc = findLiveBySlug("handbook", slug);
    return doc ? toHandbookArticle(doc) : null;
  },
};

export const mockModerationService: ModerationService = {
  async getGuide() {
    await delay(0.8);
    return { procedures: clone(MODERATION_PROCEDURES), punishments: clone(PUNISHMENT_GUIDELINES) };
  },
};

const norm = (s: string) => s.toLowerCase();

export const mockSearchService: SearchService = {
  async search(query, user) {
    await delay(0.4);
    const q = norm(query.trim());
    if (q.length < 2) return [];
    const results: SearchResult[] = [];
    const { staff, announcements, evaluations } = getState();

    staff.filter((s) => norm(`${s.displayName} ${s.username} ${s.id} ${ROLE_META[s.role].label}`).includes(q)).slice(0, 5)
      .forEach((s) => results.push({ type: "staff", id: s.id, title: s.displayName, subtitle: `${ROLE_META[s.role].label} · ${s.id}`, href: s.id === user.id ? "/dashboard/profile" : `/dashboard/directory/${s.id}` }));

    // Global search reads the same live document store as the readers, so a
    // hidden or archived document never surfaces in results.
    liveDocuments("handbook").filter((a) => norm(`${a.title} ${a.description} ${a.sections.map((s) => `${s.heading} ${s.body}`).join(" ")}`).includes(q)).slice(0, 5)
      .forEach((a) => results.push({ type: "handbook", id: a.id, title: a.title, subtitle: a.description, href: `/dashboard/handbook/${a.slug}` }));

    liveDocuments("resource").filter((r) => norm(`${r.title} ${r.description} ${r.tags.join(" ")} ${r.content}`).includes(q)).slice(0, 5)
      .forEach((r) => results.push({ type: "resource", id: r.id, title: r.title, subtitle: r.description, href: `/dashboard/resources/${r.slug}` }));

    announcements.filter((a) => norm(`${a.title} ${a.body}`).includes(q)).slice(0, 4)
      .forEach((a) => results.push({ type: "announcement", id: a.id, title: a.title, subtitle: a.authorId ? `by ${staffName(a.authorId)}` : "Announcement", href: "/dashboard/announcements" }));

    ALL_MODULES.filter((m) => norm(`${m.title} ${m.description}`).includes(q)).slice(0, 4)
      .forEach((m) => results.push({ type: "training", id: m.id, title: m.title, subtitle: TRAINING_TRACKS.find((t) => t.id === m.trackId)?.title ?? "Training", href: `/dashboard/training/${m.id}` }));

    const visibleEvals = hasPermission(user, "view:team_evaluations") ? evaluations : evaluations.filter((e) => e.staffId === user.id);
    visibleEvals.filter((e) => e.status === "completed" && norm(`${e.period} ${staffName(e.staffId)} ${e.notes}`).includes(q)).slice(0, 4)
      .forEach((e) => results.push({ type: "evaluation", id: e.id, title: `${e.period}: ${staffName(e.staffId)}`, subtitle: `${e.overallScore ?? "—"}/10 · by ${staffName(e.evaluatorId)}`, href: `/dashboard/evaluations?open=${e.id}` }));

    return results;
  },
};
