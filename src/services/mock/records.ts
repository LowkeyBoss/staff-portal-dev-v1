import { uid } from "@/lib/utils";
import type { StaffRecordInput, StaffRecordsAdminService } from "../types";
import { clone, commit, delay, getState, nowIso } from "./store";
import { DemoAccessError, demoActor, requireDemoPermission } from "./security";
import { isStaffRecordSeverity, isStaffRecordType, recordTypeMeta, severityToLegacyWarning, sortStaffRecords } from "@/lib/staff-records";
import type { StaffRecord } from "@/lib/types";

/**
 * Demo Staff Records service.
 *
 * The demo is a sample-data environment, but the authorization contract is the
 * same one the API enforces: every method checks the effective permission set
 * (rank defaults → rank overrides → individual overrides) and fails closed, so
 * the tool behaves identically here and in production.
 */
function requireWrite(permission: Parameters<typeof requireDemoPermission>[0]): void {
  requireDemoPermission(permission);
}

function validateType(value: unknown): string {
  if (!isStaffRecordType(value)) throw new DemoAccessError("Choose a valid record type.");
  return value;
}
function validateSeverity(value: unknown): string {
  if (!isStaffRecordSeverity(value)) throw new DemoAccessError("Choose a valid severity.");
  return value;
}

export const mockStaffRecordsService: StaffRecordsAdminService = {
  async list(options) {
    requireDemoPermission("view:staff_records");
    await delay();
    const state = getState();
    const rows = state.staffRecords.filter((record) => {
      if (options?.staffId && record.staffId !== options.staffId) return false;
      if (!options?.includeArchived && record.archivedAt) return false;
      return true;
    });
    return clone(sortStaffRecords(rows, "occurred_desc"));
  },

  async create(input: StaffRecordInput) {
    requireWrite("create:staff_records");
    await delay();
    const state = getState();
    const recordType = validateType(input.recordType);
    const severityLevel = validateSeverity(input.severityLevel);
    const title = String(input.title ?? "").trim().slice(0, 140);
    const body = String(input.body ?? "").trim().slice(0, 4000);
    if (!title || !body) throw new DemoAccessError("Provide a short title and the record details.");
    const actor = demoActor();
    const now = nowIso();
    const record: StaffRecord = {
      id: uid("sr"),
      staffId: input.staffId,
      kind: recordTypeMeta(recordType).kind,
      severity: recordTypeMeta(recordType).family === "warning" ? severityToLegacyWarning(severityLevel as never) : null,
      title,
      body,
      status: "open",
      createdBy: actor.id,
      createdAt: now,
      resolvedAt: null,
      resolutionNote: null,
      acknowledgedAt: null,
      reviewAt: input.followUpAt ?? null,
      recordType,
      severityLevel,
      reasonCategory: input.reasonCategory ?? null,
      occurredAt: input.occurredAt ?? now,
      occurredHasTime: input.occurredHasTime === true,
      followUpAt: input.followUpAt ?? null,
      internalNotes: input.internalNotes ?? "",
      attachments: input.attachments ?? [],
      updatedAt: now,
      updatedBy: actor.id,
      archivedAt: null,
      archivedBy: null,
    };
    state.staffRecords = [...state.staffRecords, record];
    commit();
    return clone(record);
  },

  async update(id, patch) {
    requireWrite("edit:staff_records");
    await delay();
    const state = getState();
    const record = state.staffRecords.find((r) => r.id === id);
    if (!record) throw new DemoAccessError("Record not found.");
    if (patch.recordType !== undefined) {
      const recordType = validateType(patch.recordType);
      record.recordType = recordType;
      record.kind = recordTypeMeta(recordType).kind;
      record.severity = recordTypeMeta(recordType).family === "warning" ? (record.severity ?? "documented") : null;
    }
    if (patch.severityLevel !== undefined) {
      const severityLevel = validateSeverity(patch.severityLevel);
      record.severityLevel = severityLevel;
      if (recordTypeMeta(record.recordType).family === "warning") record.severity = severityToLegacyWarning(severityLevel as never);
    }
    if (patch.title !== undefined) {
      const title = String(patch.title).trim().slice(0, 140);
      if (!title) throw new DemoAccessError("Title cannot be empty.");
      record.title = title;
    }
    if (patch.body !== undefined) record.body = String(patch.body).trim().slice(0, 4000);
    if (patch.reasonCategory !== undefined) record.reasonCategory = patch.reasonCategory;
    if (patch.internalNotes !== undefined) record.internalNotes = patch.internalNotes ?? "";
    if (patch.attachments !== undefined) record.attachments = patch.attachments ?? [];
    if (patch.occurredAt !== undefined) record.occurredAt = patch.occurredAt ?? record.createdAt;
    if (patch.occurredHasTime !== undefined) record.occurredHasTime = patch.occurredHasTime;
    if (patch.followUpAt !== undefined) {
      record.followUpAt = patch.followUpAt;
      record.reviewAt = patch.followUpAt;
    }
    record.updatedAt = nowIso();
    record.updatedBy = demoActor().id;
    commit();
    return clone(record);
  },

  async resolve(id, resolutionNote) {
    requireWrite("resolve:staff_records");
    await delay();
    const state = getState();
    const record = state.staffRecords.find((r) => r.id === id);
    if (!record) throw new DemoAccessError("Record not found.");
    const note = String(resolutionNote ?? "").trim().slice(0, 1000);
    if (!note) throw new DemoAccessError("Describe the resolution or action taken.");
    if (record.status === "resolved") throw new DemoAccessError("Record is already resolved.");
    const actor = demoActor();
    record.status = "resolved";
    record.resolvedAt = nowIso();
    record.resolvedBy = actor.id;
    record.resolutionNote = note;
    record.updatedAt = record.resolvedAt!;
    record.updatedBy = actor.id;
    commit();
    return clone(record);
  },

  async archive(id) {
    requireWrite("archive:staff_records");
    await delay();
    const state = getState();
    const record = state.staffRecords.find((r) => r.id === id);
    if (!record) throw new DemoAccessError("Record not found.");
    record.archivedAt = nowIso();
    record.archivedBy = demoActor().id;
    record.updatedAt = record.archivedAt;
    commit();
    return clone(record);
  },

  async unarchive(id) {
    requireWrite("archive:staff_records");
    await delay();
    const state = getState();
    const record = state.staffRecords.find((r) => r.id === id);
    if (!record) throw new DemoAccessError("Record not found.");
    record.archivedAt = null;
    record.archivedBy = null;
    record.updatedAt = nowIso();
    record.updatedBy = demoActor().id;
    commit();
    return clone(record);
  },

  async acknowledge(id) {
    await delay();
    const state = getState();
    const record = state.staffRecords.find((r) => r.id === id);
    if (!record) throw new DemoAccessError("Record not found.");
    const actor = demoActor();
    // The subject may acknowledge their own record; anyone else needs the
    // resolve capability. Either way the record is only ever shown to people
    // who can already see it.
    if (record.staffId !== actor.id) requireDemoPermission("resolve:staff_records");
    if (record.acknowledgedAt) throw new DemoAccessError("Already acknowledged.");
    record.acknowledgedAt = nowIso();
    record.updatedAt = record.acknowledgedAt;
    record.updatedBy = actor.id;
    commit();
    return clone(record);
  },

  async remove(id) {
    requireWrite("delete:staff_records");
    await delay();
    const state = getState();
    if (!state.staffRecords.some((r) => r.id === id)) throw new DemoAccessError("Record not found.");
    state.staffRecords = state.staffRecords.filter((r) => r.id !== id);
    commit();
  },
};
