import { HANDBOOK, RESOURCES } from "./knowledge";
import { normalizeVersion, slugify, type DocumentSection, type RelationKind } from "@/lib/documents";

/**
 * Migration source for the documentation tables.
 *
 * The existing handbook and resource content is converted into `documents`
 * rows rather than discarded. Three product rules are applied here and nowhere
 * else, so the demo seed and the production migration cannot drift:
 *
 *  1. Every handbook chapter is authored by Carlos (PH-0001).
 *  2. Legacy two-part versions ("3.2") become semver ("3.2.0").
 *  3. Section ids become stable heading slugs instead of positional
 *     "${slug}-1" ids, so deep links survive reordering.
 *
 * No policy text is rewritten here. Where the handbook and a resource state
 * different rules, the pair is linked (see DUPLICATE_PAIRS) and surfaced for
 * review instead of one copy being silently chosen.
 */

/** The Staff Handbook is officially authored and owned by Carlos. */
export const HANDBOOK_AUTHOR_ID = "PH-0001";

export interface SeedDocument {
  type: "handbook" | "resource";
  slug: string;
  title: string;
  description: string;
  content: string;
  sections: DocumentSection[];
  category: string | null;
  tags: string[];
  authorId: string;
  status: "draft" | "published" | "archived";
  hidden: boolean;
  position: number;
  version: string;
  daysAgo: number;
}

/** Stable, non-positional section ids derived from the heading text. */
function sectionsFor(slug: string, sections: Array<{ heading: string; body: string }>): DocumentSection[] {
  const taken = new Set<string>();
  return sections.map((section) => {
    const base = slugify(section.heading) || "section";
    let id = base;
    let n = 2;
    while (taken.has(id)) id = `${base}-${n++}`;
    taken.add(id);
    return { id, heading: section.heading, body: section.body };
  });
}

export function handbookSeed(): SeedDocument[] {
  return HANDBOOK.map((article, index) => ({
    type: "handbook" as const,
    slug: article.slug,
    title: article.title,
    description: article.description,
    content: "",
    sections: sectionsFor(article.slug, article.sections),
    category: null,
    tags: [],
    // Product rule: authorship is Carlos regardless of the legacy value.
    authorId: HANDBOOK_AUTHOR_ID,
    status: "published" as const,
    hidden: false,
    position: (index + 1) * 10,
    version: normalizeVersion(article.version),
    daysAgo: daysAgoFromIso(article.updatedAt),
  }));
}

export function resourceSeed(): SeedDocument[] {
  return RESOURCES.map((resource, index) => ({
    type: "resource" as const,
    slug: resource.slug,
    title: resource.title,
    description: resource.description,
    content: resource.content,
    sections: [],
    category: resource.category,
    tags: [...resource.tags],
    // Resource authorship is genuine and is preserved exactly as-is.
    authorId: resource.authorId,
    status: "published" as const,
    hidden: false,
    position: (index + 1) * 10,
    version: normalizeVersion(resource.version),
    daysAgo: daysAgoFromIso(resource.updatedAt),
  }));
}

function daysAgoFromIso(value: string): number {
  const then = new Date(value).getTime();
  if (Number.isNaN(then)) return 0;
  return Math.max(0, Math.round((Date.now() - then) / 86_400_000));
}

/**
 * Resource slug -> handbook slug for the six duplicated policy documents the
 * audit identified. Each pair is recorded as a `canonical_source` relation so
 * readers can see which copy is authoritative.
 *
 * `conflict` marks pairs whose text states genuinely different rules at the
 * same version number. These are NOT reconciled automatically: a human has to
 * decide the policy. The Article Manager surfaces them for review.
 */
export const DUPLICATE_PAIRS: Array<{ resource: string; handbook: string; kind: RelationKind; conflict?: string }> = [
  { resource: "staff-handbook", handbook: "introduction", kind: "canonical_source" },
  { resource: "moderation-guidelines", handbook: "moderation", kind: "canonical_source" },
  { resource: "promotion-guidelines", handbook: "promotions", kind: "canonical_source" },
  { resource: "escalation-guide", handbook: "escalation", kind: "canonical_source" },
  { resource: "code-of-conduct", handbook: "staff-conduct", kind: "canonical_source" },
  { resource: "inactivity-policy", handbook: "leave-and-inactivity", kind: "canonical_source" },
  {
    resource: "staff-expectations",
    handbook: "staff-expectations",
    kind: "canonical_source",
    conflict:
      "Both documents are version 2.6 but state different activity minimums: the handbook chapter lists four ranks including Administrator, the resource lists three and adds responsiveness SLAs. A human decision is required; neither copy was edited.",
  },
];

/**
 * Content contradictions that must be resolved by the team, not by code.
 * Surfaced in the Article Manager review queue.
 */
export const CONTENT_REVIEW_NOTES: Array<{ scope: string; summary: string }> = [
  {
    scope: "staff-expectations",
    summary:
      "Handbook chapter and resource share version 2.6 but disagree: the chapter includes an Administrator row (5 active days, oversight duties); the resource omits it and adds 24h/48h responsiveness targets.",
  },
  {
    scope: "punishments",
    summary:
      "The handbook punishment ladder omits two offenses that the moderation quick reference enforces: 'Outing / deadnaming' (immediate ban) and 'Advertising / DM ads' (warning, 3d mute, ban).",
  },
];
