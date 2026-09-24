import type { ChangelogCategory, ChangelogEntry } from "@/lib/types";
import { DEVELOPMENT_CATEGORIES, newestChangesFirst, type DevelopmentLogEntry } from "@/lib/development-log";
import { uid } from "@/lib/utils";
import type { ChangelogService } from "../types";
import { clone, commit, delay, getState, nowIso } from "./store";
import { demoActor, DemoAccessError, requireDemoPermission } from "./security";

/** Keep old release bundles readable; a date-only release never becomes a
 * fictitious midnight event. No made-up per-entry category for bundles. */
function legacy(entry: ChangelogEntry): DevelopmentLogEntry {
  return {
    id: entry.id, title: entry.title, category: null, description: entry.summary,
    recordedAt: entry.releasedAt, precision: entry.releasedAt ? "date" : null,
    version: entry.version, build: null, author: null, source: null,
    status: entry.status, legacySections: entry.sections,
    createdAt: entry.createdAt || null, updatedAt: entry.updatedAt || null,
  };
}
function valid(category: unknown): category is ChangelogCategory {
  return typeof category === "string" && (DEVELOPMENT_CATEGORIES as readonly string[]).includes(category);
}
function validate(input: { category?: unknown; title?: unknown; description?: unknown; version?: unknown; build?: unknown; source?: unknown }) {
  if (!valid(input.category)) throw new DemoAccessError("Choose a semantic category.", "invalid_input");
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
    return clone(newestChangesFirst(entries.filter((entry) => manager || entry.status === "published")));
  },
  async create(input) {
    requireDemoPermission("manage:changelog");
    await delay();
    validate(input);
    if (input.status !== "draft" && input.status !== "published") throw new DemoAccessError("Invalid status.", "invalid_input");
    const now = nowIso();
    const entry: DevelopmentLogEntry = {
      ...input, id: uid("cl"), category: input.category as ChangelogCategory, title: input.title.trim(), description: input.description.trim(),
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
    const entry = getState().developmentLog.find((row) => row.id === id);
    if (!entry) throw new DemoAccessError("Only individual log entries can be edited.", "not_found");
    if (patch.status !== undefined && !["draft", "published", "archived"].includes(patch.status)) throw new DemoAccessError("Invalid status.", "invalid_input");
    const next = { ...entry, ...patch };
    validate(next);
    Object.assign(entry, {
      category: next.category, title: next.title.trim(), description: next.description.trim(),
      version: next.version?.trim() || null, build: next.build?.trim() || null, source: next.source?.trim() || null,
      status: next.status, updatedAt: nowIso(),
    });
    commit();
    return clone(entry);
  },
  async remove(id) {
    requireDemoPermission("manage:changelog");
    await delay();
    if (!getState().developmentLog.some((entry) => entry.id === id)) throw new DemoAccessError("Entry not found.", "not_found");
    getState().developmentLog = getState().developmentLog.filter((entry) => entry.id !== id);
    commit();
  },
};

export const isValidChangelogCategory = valid;
