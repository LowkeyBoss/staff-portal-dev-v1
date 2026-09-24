import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffRecords } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, audit, loadAccount, newId, requirePermission } from "@/server/staff-service";
import { isStaffRecordSeverity, isStaffRecordType, recordTypeMeta, severityToLegacyWarning } from "@/lib/staff-records";
import type { StaffRecord } from "@/lib/types";

export const dynamic = "force-dynamic";

type Row = typeof staffRecords.$inferSelect;

function mapRecord(row: Row): StaffRecord {
  return {
    id: row.id,
    staffId: row.staffId,
    kind: (row.kind as StaffRecord["kind"]) ?? "note",
    severity: (row.severity as StaffRecord["severity"]) ?? null,
    title: row.title,
    body: row.body ?? "",
    status: row.status as StaffRecord["status"],
    createdBy: row.createdBy ?? "",
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
    resolutionNote: row.resolutionNote ?? null,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    reviewAt: row.reviewAt?.toISOString() ?? null,
    recordType: row.recordType ?? null,
    severityLevel: row.severityLevel ?? null,
    reasonCategory: row.reasonCategory ?? null,
    occurredAt: row.occurredAt?.toISOString() ?? null,
    occurredHasTime: row.occurredHasTime ?? false,
    followUpAt: row.followUpAt?.toISOString() ?? null,
    internalNotes: row.internalNotes ?? "",
    attachments: (row.attachments ?? []) as StaffRecord["attachments"],
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy ?? null,
    resolvedBy: row.resolvedBy ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    archivedBy: row.archivedBy ?? null,
  };
}

/**
 * GET /api/staff-records
 *
 * Staff Records are sensitive internal files: the whole endpoint fails closed
 * behind `view:staff_records`, and archived rows are excluded unless the caller
 * explicitly asks for them (the management tool does).
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:staff_records");
  const params = new URL(request.url).searchParams;
  const staffId = params.get("staffId");
  const includeArchived = params.get("includeArchived") === "true";
  const filters = [];
  if (staffId) filters.push(eq(staffRecords.staffId, staffId.slice(0, 64)));
  if (!includeArchived) filters.push(isNull(staffRecords.archivedAt));
  const rows = await getDb().select().from(staffRecords)
    .where(filters.length ? and(...filters) : undefined)
    .orderBy(desc(staffRecords.occurredAt), desc(staffRecords.createdAt), asc(staffRecords.id))
    .limit(500);
  return NextResponse.json({ records: rows.map(mapRecord) });
});

function readType(value: unknown): string {
  if (!isStaffRecordType(value)) throw new AccessError(400, "invalid_input", "Choose a valid record type.");
  return value;
}
function readSeverity(value: unknown): string {
  if (!isStaffRecordSeverity(value)) throw new AccessError(400, "invalid_input", "Choose a valid severity.");
  return value;
}
function optionalDate(value: unknown, field: string): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") throw new AccessError(400, "invalid_input", `Invalid ${field}.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AccessError(400, "invalid_input", `Invalid ${field}.`);
  return date;
}
function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

/** POST /api/staff-records — file a new formal record. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "create:staff_records", { mutation: true });
  const body = await jsonObject(request);
  const target = await loadAccount(body.staffId);
  assertCeiling(auth, target, "file a record for");
  const recordType = readType(body.recordType);
  const severityLevel = readSeverity(body.severityLevel);
  const title = text(body.title, 140);
  const description = text(body.body, 4000);
  if (!title || !description) throw new AccessError(400, "invalid_input", "Provide a short title and the record details.");
  const occurred = optionalDate(body.occurredAt, "record date");
  const followUp = optionalDate(body.followUpAt, "follow-up date");
  const severity = severityToLegacyWarning(severityLevel as never);

  const [row] = await getDb().insert(staffRecords).values({
    id: newId(),
    staffId: target.id,
    kind: recordTypeMeta(recordType).kind,
    severity: recordTypeMeta(recordType).family === "warning" ? severity : null,
    title,
    body: description,
    status: "open",
    createdBy: auth.actor.id,
    reviewAt: followUp ?? null,
    recordType,
    severityLevel,
    reasonCategory: text(body.reasonCategory, 80) || null,
    occurredAt: occurred ?? new Date(),
    occurredHasTime: body.occurredHasTime === true,
    followUpAt: followUp ?? null,
    internalNotes: text(body.internalNotes, 4000),
    attachments: Array.isArray(body.attachments) ? body.attachments.slice(0, 20) : [],
    updatedBy: auth.actor.id,
  }).returning();
  await audit(
    auth, "staff.record_created",
    `Filed a ${recordTypeMeta(recordType).label} record for ${target.displayName}: ${title}`,
    { id: target.id, displayName: target.displayName }, null,
    severityLevel === "critical" ? "critical" : "warning",
  );
  return NextResponse.json({ record: mapRecord(row!) });
});

/** PATCH /api/staff-records — edit, resolve, archive or restore a record. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const id = typeof body.id === "string" ? body.id : "";
  const [record] = id ? await getDb().select().from(staffRecords).where(eq(staffRecords.id, id)).limit(1) : [];
  if (!record) throw new AccessError(404, "not_found", "Record not found.");
  const target = await loadAccount(record.staffId);

  if (body.action === "acknowledge") {
    // A member may acknowledge a record about themselves; doing it for someone
    // else is a management action.
    if (record.staffId !== auth.actor.id) requirePermission(auth, "resolve:staff_records");
    if (record.acknowledgedAt) throw new AccessError(400, "invalid_input", "Already acknowledged.");
    const [row] = await getDb().update(staffRecords).set({
      acknowledgedAt: new Date(),
      updatedAt: new Date(),
      updatedBy: auth.actor.id,
    }).where(eq(staffRecords.id, record.id)).returning();
    await audit(auth, "staff.record_acknowledged", `Acknowledged record "${record.title}"`, { id: target.id, displayName: target.displayName }, null);
    return NextResponse.json({ record: mapRecord(row!) });
  }

  if (body.action === "archive" || body.action === "unarchive") {
    requirePermission(auth, "archive:staff_records");
    assertCeiling(auth, target, "archive a record for");
    const archived = body.action === "archive";
    const [row] = await getDb().update(staffRecords).set({
      archivedAt: archived ? new Date() : null,
      archivedBy: archived ? auth.actor.id : null,
      updatedAt: new Date(),
      updatedBy: auth.actor.id,
    }).where(eq(staffRecords.id, record.id)).returning();
    await audit(auth, archived ? "staff.record_archived" : "staff.record_restored", `${archived ? "Archived" : "Restored"} record "${record.title}"`, { id: target.id, displayName: target.displayName }, null, "notice");
    return NextResponse.json({ record: mapRecord(row!) });
  }

  if (body.action === "resolve") {
    requirePermission(auth, "resolve:staff_records");
    assertCeiling(auth, target, "resolve a record for");
    if (record.status === "resolved") throw new AccessError(400, "invalid_input", "Record is already resolved.");
    const note = text(body.resolutionNote, 1000);
    if (!note) throw new AccessError(400, "invalid_input", "Describe the resolution or action taken.");
    const [row] = await getDb().update(staffRecords).set({
      status: "resolved",
      resolvedAt: new Date(),
      resolvedBy: auth.actor.id,
      resolutionNote: note,
      updatedAt: new Date(),
      updatedBy: auth.actor.id,
    }).where(eq(staffRecords.id, record.id)).returning();
    await audit(auth, "staff.record_resolved", `Resolved record "${record.title}"`, { id: target.id, displayName: target.displayName }, note);
    return NextResponse.json({ record: mapRecord(row!) });
  }

  if (body.action === "update") {
    requirePermission(auth, "edit:staff_records");
    assertCeiling(auth, target, "edit a record for");
    const patch: Partial<typeof staffRecords.$inferInsert> = { updatedAt: new Date(), updatedBy: auth.actor.id };
    if (body.recordType !== undefined) {
      const recordType = readType(body.recordType);
      patch.recordType = recordType;
      patch.kind = recordTypeMeta(recordType).kind;
    }
    if (body.severityLevel !== undefined) {
      const severityLevel = readSeverity(body.severityLevel);
      patch.severityLevel = severityLevel;
      const type = isStaffRecordType(patch.recordType) ? patch.recordType : (isStaffRecordType(record.recordType) ? record.recordType : null);
      if (type && recordTypeMeta(type).family === "warning") patch.severity = severityToLegacyWarning(severityLevel as never);
      else patch.severity = null;
    }
    if (body.title !== undefined) {
      const title = text(body.title, 140);
      if (!title) throw new AccessError(400, "invalid_input", "Title cannot be empty.");
      patch.title = title;
    }
    if (body.body !== undefined) {
      const description = text(body.body, 4000);
      if (!description) throw new AccessError(400, "invalid_input", "Record details cannot be empty.");
      patch.body = description;
    }
    if (body.reasonCategory !== undefined) patch.reasonCategory = text(body.reasonCategory, 80) || null;
    if (body.internalNotes !== undefined) patch.internalNotes = text(body.internalNotes, 4000);
    if (body.attachments !== undefined) patch.attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 20) : [];
    const occurred = optionalDate(body.occurredAt, "record date");
    if (occurred !== undefined) patch.occurredAt = occurred ?? record.createdAt;
    if (body.occurredHasTime !== undefined) patch.occurredHasTime = body.occurredHasTime === true;
    const followUp = optionalDate(body.followUpAt, "follow-up date");
    if (followUp !== undefined) {
      patch.followUpAt = followUp;
      patch.reviewAt = followUp;
    }
    const [row] = await getDb().update(staffRecords).set(patch).where(eq(staffRecords.id, record.id)).returning();
    await audit(auth, "staff.record_updated", `Updated record "${record.title}"`, { id: target.id, displayName: target.displayName }, null, "notice");
    return NextResponse.json({ record: mapRecord(row!) });
  }

  throw new AccessError(400, "invalid_input", "Unknown record action.");
});

/** DELETE /api/staff-records — permanent removal (elevated permission). */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "delete:staff_records", { mutation: true });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const [record] = id ? await getDb().select().from(staffRecords).where(eq(staffRecords.id, id)).limit(1) : [];
  if (!record) throw new AccessError(404, "not_found", "Record not found.");
  const target = await loadAccount(record.staffId);
  assertCeiling(auth, target, "delete a record for");
  await getDb().delete(staffRecords).where(eq(staffRecords.id, record.id));
  await audit(auth, "staff.record_deleted", `Deleted record "${record.title}"`, { id: target.id, displayName: target.displayName }, null, "critical");
  return NextResponse.json({ ok: true });
});
