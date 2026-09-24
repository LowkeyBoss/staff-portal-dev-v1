import { uid } from "@/lib/utils";
import type { StaffHistoryAdminService, StaffHistoryInput } from "../types";
import { clone, commit, delay, getState, nowIso } from "./store";
import { DemoAccessError, demoActor, requireDemoPermission } from "./security";
import {
  defaultIconForEventType, isStaffHistoryEventType, sortHistoryNewestFirst, type StaffHistoryEntry,
} from "@/lib/staff-history";
import { ICONS, type IconName } from "@/config/icons";

/** Editing another member's timeline needs the "manage for other staff" grant. */
function requireHistoryWrite(staffId: string, permission: Parameters<typeof requireDemoPermission>[0]): void {
  requireDemoPermission(permission);
  const actor = demoActor();
  if (staffId !== actor.id && !actor.permissions.includes("manage:staff_history")) {
    throw new DemoAccessError("You need the \"Manage history for other staff\" permission to change someone else's history.");
  }
}

function readIcon(value: unknown, fallback: IconName): IconName {
  if (value === undefined || value === null || value === "") return fallback;
  if (typeof value !== "string" || !(value in ICONS)) throw new DemoAccessError("Choose a valid icon.");
  return value as IconName;
}

/** Demo Staff History service — same rules and ordering as the production API. */
export const mockStaffHistoryService: StaffHistoryAdminService = {
  async list(options) {
    requireDemoPermission("view:staff_history");
    await delay();
    const state = getState();
    const rows = state.staffHistoryEntries.filter((entry) => {
      if (options?.staffId && entry.staffId !== options.staffId) return false;
      if (!options?.includeArchived && entry.archivedAt) return false;
      return true;
    });
    // Newest → oldest, always: the order is a product rule, not a query detail.
    return clone(sortHistoryNewestFirst(rows));
  },

  async create(input: StaffHistoryInput) {
    requireHistoryWrite(input.staffId, "create:staff_history");
    await delay();
    const title = String(input.title ?? "").trim().slice(0, 140);
    if (!title) throw new DemoAccessError("Give the event a short title.");
    const eventType = isStaffHistoryEventType(input.eventType) ? input.eventType : "other";
    const actor = demoActor();
    const now = nowIso();
    const entry: StaffHistoryEntry = {
      id: uid("she"),
      staffId: input.staffId,
      eventType,
      title,
      description: String(input.description ?? "").trim().slice(0, 2000),
      icon: readIcon(input.icon, defaultIconForEventType(eventType)),
      occurredAt: input.occurredAt ?? now,
      hasTime: input.hasTime === true,
      reference: input.reference ?? null,
      metadata: input.metadata ?? null,
      createdBy: actor.id,
      updatedBy: null,
      createdAt: now,
      updatedAt: now,
      archivedAt: null,
      source: "manual",
    };
    const state = getState();
    state.staffHistoryEntries = [...state.staffHistoryEntries, entry];
    commit();
    return clone(entry);
  },

  async update(id, patch) {
    await delay();
    const state = getState();
    const entry = state.staffHistoryEntries.find((e) => e.id === id);
    if (!entry) throw new DemoAccessError("History event not found.");
    requireHistoryWrite(entry.staffId, "edit:staff_history");
    if (patch.eventType !== undefined) {
      const eventType = isStaffHistoryEventType(patch.eventType) ? patch.eventType : "other";
      entry.eventType = eventType;
      if (patch.icon === undefined && !entry.icon) entry.icon = defaultIconForEventType(eventType);
    }
    if (patch.icon !== undefined) entry.icon = readIcon(patch.icon, defaultIconForEventType(entry.eventType));
    if (patch.title !== undefined) {
      const title = String(patch.title).trim().slice(0, 140);
      if (!title) throw new DemoAccessError("Title cannot be empty.");
      entry.title = title;
    }
    if (patch.description !== undefined) entry.description = String(patch.description ?? "").trim().slice(0, 2000);
    if (patch.occurredAt !== undefined) entry.occurredAt = patch.occurredAt ?? entry.createdAt;
    if (patch.hasTime !== undefined) entry.hasTime = patch.hasTime;
    if (patch.reference !== undefined) entry.reference = patch.reference;
    if (patch.metadata !== undefined) entry.metadata = patch.metadata;
    entry.updatedAt = nowIso();
    entry.updatedBy = demoActor().id;
    commit();
    return clone(entry);
  },

  async archive(id) {
    await delay();
    const state = getState();
    const entry = state.staffHistoryEntries.find((e) => e.id === id);
    if (!entry) throw new DemoAccessError("History event not found.");
    requireHistoryWrite(entry.staffId, "edit:staff_history");
    entry.archivedAt = nowIso();
    entry.updatedAt = entry.archivedAt;
    entry.updatedBy = demoActor().id;
    commit();
    return clone(entry);
  },

  async unarchive(id) {
    await delay();
    const state = getState();
    const entry = state.staffHistoryEntries.find((e) => e.id === id);
    if (!entry) throw new DemoAccessError("History event not found.");
    requireHistoryWrite(entry.staffId, "edit:staff_history");
    entry.archivedAt = null;
    entry.updatedAt = nowIso();
    entry.updatedBy = demoActor().id;
    commit();
    return clone(entry);
  },

  async remove(id) {
    await delay();
    const state = getState();
    const entry = state.staffHistoryEntries.find((e) => e.id === id);
    if (!entry) throw new DemoAccessError("History event not found.");
    requireHistoryWrite(entry.staffId, "delete:staff_history");
    state.staffHistoryEntries = state.staffHistoryEntries.filter((e) => e.id !== id);
    commit();
  },
};
