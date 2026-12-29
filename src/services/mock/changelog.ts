import type { ChangelogCategory, ChangelogEntry } from "@/lib/types";
import { DEVELOPMENT_CATEGORIES, newestChangesFirst, type DevelopmentLogEntry, type DevelopmentLogInput, type DevelopmentLogSection } from "@/lib/development-log";
import { uid } from "@/lib/utils";
import type { ChangelogService } from "../types";
import { clone, commit, delay, getState, nowIso,pushAudit } from "./store";
import { demoActor, DemoAccessError, requireDemoPermission } from "./security";

/** Keep old release bundles readable; a date-only release never becomes a
 * fictitious midnight event. Bundle entries stay category-NULL with sections. */
function legacy(entry: ChangelogEntry): DevelopmentLogEntry {
  return {
    id: entry.id, title: entry.title, category: null, description: entry.summary,
    recordedAt: entry.releasedAt, precision: entry.releasedAt ? "date" : null,
    version: entry.version, build: null, author: null, source: null,
    status: entry.status, sections: entry.sections,
    createdAt: entry.createdAt || null, updatedAt: entry.updatedAt || null,
  };
}
function valid(category: unknown): category is ChangelogCategory {
  return typeof category === "string" && (DEVELOPMENT_CATEGORIES as readonly string[]).includes(category);
}
/** Validates bundle sections (1–12 sections, 1–60 items ≤ 2,000 chars each).
 * `undefined` = not provided; a provided value must be a non-empty list. */
function validateSections(sections: unknown): DevelopmentLogSection[] | undefined {
  if (sections === undefined) return undefined;
  if (!Array.isArray(sections) || sections.length < 1 || sections.length > 12) {
    throw new DemoAccessError("Provide between 1 and 12 change sections.", "invalid_input");
  }
  return sections.map((raw) => {
    if (!raw || typeof raw !== "object") throw new DemoAccessError("Invalid change section.", "invalid_input");
    const section = raw as { category?: unknown; items?: unknown };
    if (!valid(section.category)) throw new DemoAccessError("Every section needs a semantic category.", "invalid_input");
    if (!Array.isArray(section.items) || section.items.length < 1 || section.items.length > 60) {
      throw new DemoAccessError("Each section needs 1–60 listed changes.", "invalid_input");
    }
    const items = section.items.map((item) => {
      if (typeof item !== "string" || !item.trim() || item.trim().length > 2000) {
        throw new DemoAccessError("Each change must be 1–2,000 characters.", "invalid_input");
      }
      return item.trim();
    });
    return { category: section.category, items };
  });
}
function validate(input: { category?: unknown; title?: unknown; description?: unknown; version?: unknown; build?: unknown; source?: unknown; sections?: unknown }) {
  const sections = validateSections(input.sections);
  // Single-category back-compat: category required ONLY when no sections given.
  if (!sections && !valid(input.category)) throw new DemoAccessError("Choose a semantic category or add change sections.", "invalid_input");
  if (typeof input.title !== "string" || !input.title.trim() || input.title.length > 140) throw new DemoAccessError("Provide a title (up to 140 characters).", "invalid_input");
  if (typeof input.description !== "string" || !input.description.trim() || input.description.length > 4000) throw new DemoAccessError("Describe the change (up to 4,000 characters).", "invalid_input");
  if (input.version && (typeof input.version !== "string" || !/^\d+\.\d+\.\d+$/.test(input.version))) throw new DemoAccessError("Version metadata must be semantic.", "invalid_input");
  for (const key of ["build", "source"] as const) if (input[key] != null && (typeof input[key] !== "string" || input[key].length > 120)) throw new DemoAccessError(`${key} metadata is invalid.`, "invalid_input");
}

export const mockChangelogService: ChangelogService = {
  async list() {
    requireDemoPermission("view:dashboard");
    await delay();
    const manager = demoActor().permissions.includes("manage:changelog");
    const entries = [...(getState().developmentLog ?? []), ...(getState().changelog ?? []).map(legacy)];
    return clone(newestChangesFirst(entries.filter((entry) => !entry.deletedAt && (manager || entry.status === "published"))));
  },
  async create(input) {
    requireDemoPermission("manage:changelog");
    await delay();
    validate(input);
    if (input.status !== "draft" && input.status !== "published") throw new DemoAccessError("Invalid status.", "invalid_input");
    const now = nowIso();
    const sections = validateSections(input.sections);
    const entry: DevelopmentLogEntry = {
      ...input, id: uid("cl"), title: input.title.trim(), description: input.description.trim(),
      // Bundle entries (sections present) are category-NULL; single changes keep theirs.
      category: sections ? null : (input.category as ChangelogCategory),
      ...(sections ? { sections } : {}),
      version: input.version?.trim() || null, build: input.build?.trim() || null, source: input.source?.trim() || null,
      recordedAt: now, precision: "time", createdAt: now, updatedAt: now,
      author: getState().staff.find((staff) => staff.id === demoActor().id)?.displayName ?? null,
    };
    getState().developmentLog.push(entry);
    commit();
    return clone(entry);
  },
  async update(id, patch) {
    requireDemoPermission("manage:changelog");
    await delay();
    const entry = getState().developmentLog.find((row) => row.id === id&&!row.deletedAt);
    // Demo legacy bundles live in developmentLog too — they ARE editable;
    // only built-ins (not stored here) and non-managers are blocked.
    if (!entry) throw new DemoAccessError("Entry not found.", "not_found");
    if ((entry.status==="archived"||patch.status==="archived"||(entry.status==="published"&&patch.status==="draft"))&&demoActor().role!=="owner")throw new DemoAccessError("Owner required.");
    if (patch.status !== undefined && !["draft", "published", "archived"].includes(patch.status)) throw new DemoAccessError("Invalid status.", "invalid_input");
    const sections = validateSections(patch.sections);
    const next = { ...entry, ...patch, ...(sections ? { sections } : {}) } as DevelopmentLogEntry;
    validate(next);
    const finalSections = sections ?? (entry.sections?.length ? entry.sections : undefined);
    Object.assign(entry, {
      // Category stays NULL while sections are present; clearing sections
      // without supplying a category fails validation above.
      category: finalSections?.length ? null : (next.category as ChangelogCategory),
      ...(sections ? { sections } : {}),
      title: next.title.trim(), description: next.description.trim(),
      version: next.version?.trim() || null, build: next.build?.trim() || null, source: next.source?.trim() || null,
      status: next.status, updatedAt: nowIso(),
    });
    if(patch.status==="archived")pushAudit({actorId:demoActor().id,action:"changelogs.archived" as import("@/lib/types").AuditAction,targetId:id,summary:"Archived changelog entry",severity:"warning"});
    commit();
    return clone(entry);
  },
  async remove(id) {
    requireDemoPermission("delete:changelog");
    requireDemoPermission("manage:changelog");
    await delay();
    if (!getState().developmentLog.some((entry) => entry.id === id)) throw new DemoAccessError("Entry not found.", "not_found");
    const entry=getState().developmentLog.find(e=>e.id===id&&!e.deletedAt);if(!entry)throw new DemoAccessError("Entry not found.","not_found");
    entry.deletedAt=nowIso();entry.updatedAt=entry.deletedAt;entry.status="archived";
    pushAudit({actorId:demoActor().id,action:"changelogs.deleted" as import("@/lib/types").AuditAction,targetId:id,summary:"Deleted changelog entry",severity:"critical"});
    commit();
  },
};

export const isValidChangelogCategory = valid;
export type { DevelopmentLogInput };
