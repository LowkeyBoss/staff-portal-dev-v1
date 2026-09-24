import { isRole, roleRank } from "@/lib/permissions";
import { newestHistoryFirst, normalizeHistoryInput, normalizeRecordInput, type HistoryInput, type InternalRecordInput, type InternalStaffRecord } from "@/lib/staff-governance";
import type { HistoryEvent, Role } from "@/lib/types";
import type { StaffHistoryManagerService, StaffRecordsManagerService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushAudit } from "./store";
import { demoActor, DemoAccessError, requireDemoPermission } from "./security";
import { uid } from "@/lib/utils";

function target(staffId: string, privateRecord = false) {
  const member = findStaff(staffId);
  if (!member) throw new DemoAccessError("Staff member not found.", "not_found");
  if (privateRecord) {
    const rank = demoActor().role;
    if (rank !== "owner" && (!isRole(rank) || roleRank(rank as Role) <= roleRank(member.role))) throw new DemoAccessError("No internal records are available for this account.");
  }
  return member;
}
function record(id: string) {
  const item = getState().privateRecords.find((r) => r.id === id);
  if (!item) throw new DemoAccessError("Record not found.", "not_found");
  target(item.staffId, true);
  return item;
}
function event(id: string) {
  const item = getState().history.find((h) => h.id === id);
  if (!item) throw new DemoAccessError("History event not found.", "not_found");
  return item;
}
function recordInput(input: InternalRecordInput) {
  try { return normalizeRecordInput(input as unknown as Record<string, unknown>); }
  catch (error) { throw new DemoAccessError((error as Error).message, "invalid_input"); }
}
function historyInput(input: HistoryInput) {
  try { return normalizeHistoryInput(input as unknown as Record<string, unknown>); }
  catch (error) { throw new DemoAccessError((error as Error).message, "invalid_input"); }
}
function log(action: import("@/lib/types").AuditAction, staffId: string) {
  pushAudit({ action, actorId: demoActor().id, targetType: "staff", targetId: staffId, severity: "notice", summary: `Staff governance: ${action.replaceAll("_", " ")}` });
  commit();
}

export const mockStaffRecordsManagerService: StaffRecordsManagerService = {
  async list(filters = {}) {
    requireDemoPermission("view:staff_records");
    await delay(0.3);
    if (filters.staffId) target(filters.staffId, true);
    const q = filters.q?.trim().toLowerCase();
    return clone(getState().privateRecords.filter((item) => {
      if (!findStaff(item.staffId)) return false;
      if (demoActor().role !== "owner" && roleRank(demoActor().role) <= roleRank(findStaff(item.staffId)!.role)) return false;
      return (!filters.staffId || item.staffId === filters.staffId) && (!filters.type || filters.type === "all" || item.type === filters.type)
        && (!filters.status || filters.status === "all" || item.status === filters.status)
        && (!q || `${item.title} ${item.description}`.toLowerCase().includes(q));
    }).sort((a, b) => b.occurredAt.localeCompare(a.occurredAt) || b.id.localeCompare(a.id)));
  },
  async create(input) {
    requireDemoPermission("view:staff_records");
    requireDemoPermission("create:staff_records");
    const value = recordInput(input);
    target(value.staffId, true);
    await delay(0.3);
    const now = nowIso();
    const item: InternalStaffRecord = {
      ...value, id: uid("PR"), createdBy: demoActor().id, status: "open", resolution: null,
      resolvedBy: null, resolvedAt: null, archivedAt: null, createdAt: now, updatedAt: now,
    };
    getState().privateRecords.push(item);
    log("staff.internal_record_created", item.staffId);
    return clone(item);
  },
  async edit(id, patch) {
    requireDemoPermission("view:staff_records"); requireDemoPermission("edit:staff_records");
    const item = record(id);
    if (item.status === "archived") throw new DemoAccessError("Restore this record before editing it.");
    const value = recordInput(patch);
    target(value.staffId, true);
    Object.assign(item, value, { updatedAt: nowIso() });
    log("staff.internal_record_updated", item.staffId);
    return clone(item);
  },
  async resolve(id, resolution) {
    requireDemoPermission("view:staff_records"); requireDemoPermission("resolve:staff_records");
    const item = record(id);
    if (item.status !== "open") throw new DemoAccessError("Only open records can be resolved.");
    if (!resolution.trim() || resolution.length > 4000) throw new DemoAccessError("Describe the resolution.");
    item.status = "resolved"; item.resolution = resolution.trim(); item.resolvedAt = nowIso(); item.updatedAt = item.resolvedAt; item.resolvedBy = demoActor().id;
    log("staff.internal_record_resolved", item.staffId);
    return clone(item);
  },
  async archive(id) {
    requireDemoPermission("view:staff_records"); requireDemoPermission("archive:staff_records");
    const item = record(id);
    if (item.status === "archived") throw new DemoAccessError("Already archived.");
    item.status = "archived"; item.archivedAt = nowIso(); item.updatedAt = item.archivedAt;
    log("staff.internal_record_archived", item.staffId);
    return clone(item);
  },
  async restore(id) {
    requireDemoPermission("view:staff_records"); requireDemoPermission("archive:staff_records");
    const item = record(id);
    if (item.status !== "archived") throw new DemoAccessError("Not archived.");
    item.status = item.resolvedAt ? "resolved" : "open"; item.archivedAt = null; item.updatedAt = nowIso();
    log("staff.internal_record_restored", item.staffId);
    return clone(item);
  },
  async remove(id) {
    requireDemoPermission("view:staff_records"); requireDemoPermission("delete:staff_records");
    const item = record(id);
    getState().privateRecords = getState().privateRecords.filter((row) => row.id !== id);
    log("staff.internal_record_deleted", item.staffId);
  },
};

export const mockStaffHistoryManagerService: StaffHistoryManagerService = {
  async list(filters = {}) {
    requireDemoPermission("view:staff_history");
    if (filters.includeArchived) requireDemoPermission("archive:staff_history");
    await delay(0.3);
    const q = filters.q?.trim().toLowerCase();
    return clone(newestHistoryFirst(getState().history.filter((item) =>
      (filters.includeArchived || !item.archivedAt)
      && (!filters.staffId || item.staffId === filters.staffId)
      && (!filters.type || filters.type === "all" || item.type === filters.type)
      && (!q || `${item.title ?? ""} ${item.description ?? item.note}`.toLowerCase().includes(q)),
    )));
  },
  async create(input) {
    requireDemoPermission("view:staff_history"); requireDemoPermission("create:staff_history");
    const value = historyInput(input);
    target(value.staffId);
    await delay(0.3);
    const now = nowIso();
    const item: HistoryEvent = { id: uid("HS"), staffId: value.staffId, actorId: demoActor().id, type: value.type,
      from: null, to: null, note: value.description, title: value.title, description: value.description,
      icon: value.icon, date: value.date, timeKnown: value.timeKnown, reference: value.reference, metadata: value.metadata,
      archivedAt: null, createdAt: now, updatedAt: now };
    getState().history.push(item);
    log("staff.history_created", item.staffId);
    return clone(item);
  },
  async edit(id, patch) {
    requireDemoPermission("view:staff_history"); requireDemoPermission("edit:staff_history");
    const item = event(id);
    if (item.archivedAt) throw new DemoAccessError("Restore this event before editing it.");
    const value = historyInput(patch);
    target(value.staffId);
    Object.assign(item, value, { note: value.description, updatedAt: nowIso() });
    log("staff.history_updated", item.staffId);
    return clone(item);
  },
  async archive(id) {
    requireDemoPermission("view:staff_history"); requireDemoPermission("archive:staff_history");
    const item = event(id);
    if (item.archivedAt) throw new DemoAccessError("Already archived.");
    item.archivedAt = nowIso(); item.updatedAt = item.archivedAt;
    log("staff.history_archived", item.staffId);
    return clone(item);
  },
  async restore(id) {
    requireDemoPermission("view:staff_history"); requireDemoPermission("archive:staff_history");
    const item = event(id);
    if (!item.archivedAt) throw new DemoAccessError("Not archived.");
    item.archivedAt = null; item.updatedAt = nowIso();
    log("staff.history_restored", item.staffId);
    return clone(item);
  },
  async remove(id) {
    requireDemoPermission("view:staff_history"); requireDemoPermission("delete:staff_history");
    const item = event(id);
    getState().history = getState().history.filter((row) => row.id !== id);
    log("staff.history_deleted", item.staffId);
  },
};
