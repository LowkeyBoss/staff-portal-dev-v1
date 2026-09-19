import type { SearchResult } from "@/lib/types";
import { ROLE_META, hasPermission } from "@/lib/permissions";
import { HANDBOOK, MODERATION_PROCEDURES, PUNISHMENT_GUIDELINES, RESOURCES } from "@/data/knowledge";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import type { HandbookService, ModerationService, ResourceService, SearchService } from "../types";
import { clone, commit, delay, getState, staffName } from "./store";

export const mockResourceService: ResourceService = {
  async list() {
    await delay();
    return clone(RESOURCES);
  },
  async getBySlug(slug) {
    await delay(0.7);
    const r = RESOURCES.find((x) => x.slug === slug);
    return r ? clone(r) : null;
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
    return clone(HANDBOOK);
  },
  async getBySlug(slug) {
    await delay(0.6);
    const a = HANDBOOK.find((x) => x.slug === slug);
    return a ? clone(a) : null;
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

    HANDBOOK.filter((a) => norm(`${a.title} ${a.description} ${a.sections.map((s) => `${s.heading} ${s.body}`).join(" ")}`).includes(q)).slice(0, 5)
      .forEach((a) => results.push({ type: "handbook", id: a.id, title: a.title, subtitle: a.description, href: `/dashboard/handbook/${a.slug}` }));

    RESOURCES.filter((r) => norm(`${r.title} ${r.description} ${r.tags.join(" ")} ${r.content}`).includes(q)).slice(0, 5)
      .forEach((r) => results.push({ type: "resource", id: r.id, title: r.title, subtitle: r.description, href: `/dashboard/resources/${r.slug}` }));

    announcements.filter((a) => norm(`${a.title} ${a.content}`).includes(q)).slice(0, 4)
      .forEach((a) => results.push({ type: "announcement", id: a.id, title: a.title, subtitle: `by ${staffName(a.authorId)}`, href: "/dashboard/announcements" }));

    ALL_MODULES.filter((m) => norm(`${m.title} ${m.description}`).includes(q)).slice(0, 4)
      .forEach((m) => results.push({ type: "training", id: m.id, title: m.title, subtitle: TRAINING_TRACKS.find((t) => t.id === m.trackId)?.title ?? "Training", href: `/dashboard/training/${m.id}` }));

    const visibleEvals = hasPermission(user, "view:team_evaluations") ? evaluations : evaluations.filter((e) => e.staffId === user.id);
    visibleEvals.filter((e) => e.status === "completed" && norm(`${e.period} ${staffName(e.staffId)} ${e.notes}`).includes(q)).slice(0, 4)
      .forEach((e) => results.push({ type: "evaluation", id: e.id, title: `${e.period} — ${staffName(e.staffId)}`, subtitle: `${e.overallScore}/10 · by ${staffName(e.evaluatorId)}`, href: `/dashboard/evaluations?open=${e.id}` }));

    return results;
  },
};
