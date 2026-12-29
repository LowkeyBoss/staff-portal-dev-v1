import {dayKey,utcDay} from "@/lib/dates";
import { and, desc, eq, ilike, inArray, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { privateStaffRecords, staffAccounts, staffRecords } from "@/db/schema";
import { roleRank, isRole } from "@/lib/permissions";
import { normalizeRecordInput, optionalText, requiredText, type InternalRecordStatus } from "@/lib/staff-governance";
import type { Role } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint, type Authorization } from "@/server/authorization";
import { loadAccount, newId, requirePermission, assertStrictlyAbove } from "@/server/staff-service";
import { governanceAudit } from "@/server/governance-audit";

export const dynamic = "force-dynamic";

type Row = typeof privateStaffRecords.$inferSelect;
function project(row: Row) {
  return {
    id: row.id, staffId: row.staffId, type: row.type, title: row.title,
    severity: row.severity, description: row.description, occurredAt: row.occurredAt.toISOString(),
    createdBy: row.createdBy, status: row.status as InternalRecordStatus,
    resolution: row.resolution, resolvedBy: row.resolvedBy, resolvedAt: row.resolvedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null, followUpAt: row.followUpAt ? utcDay(row.followUpAt) : null,
    internalNotes: row.internalNotes, sourceWarningId: row.sourceWarningId ?? null,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}

/** Explicit permissions plus a non-delegable rank ceiling on BOTH reads and writes.
 * A granted Senior can administer lower ranks; Owner can administer any rank. */
function canSeeTarget(auth: Authorization, rank: string): boolean {
  return auth.actor.rank === "owner" || (isRole(auth.actor.rank) && isRole(rank) && roleRank(auth.actor.rank as Role) > roleRank(rank as Role));
}
async function targetFor(auth: Authorization, staffId: unknown) {
  const target = await loadAccount(staffId);
  assertStrictlyAbove(auth, target, "access internal records for");
  return target;
}
function input(value: Record<string, unknown>) {
  try { return normalizeRecordInput(value); }
  catch (error) { throw new AccessError(400, "invalid_input", error instanceof Error ? error.message : "Invalid record."); }
}
function text(value: unknown, label: string, max: number) {
  try { return requiredText(value, label, max); }
  catch (error) { throw new AccessError(400, "invalid_input", (error as Error).message); }
}
async function findRow(id: unknown): Promise<Row> {
  if (typeof id !== "string" || id.length > 128) throw new AccessError(400, "invalid_input", "Provide a record ID.");
  const [row] = await getDb().select().from(privateStaffRecords).where(eq(privateStaffRecords.id, id)).limit(1);
  if (!row) throw new AccessError(404, "not_found", "Record not found.");
  return row;
}

/** Never delegates to /api/records, the member-visible legacy warning API. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:staff_records", { passive: true });
  const params = new URL(request.url).searchParams;
  const staffId = params.get("staffId");
  const accounts = await getDb().select({ id: staffAccounts.id, rank: staffAccounts.rank }).from(staffAccounts);
  if (staffId && (!accounts.some((a) => a.id === staffId) || !canSeeTarget(auth, accounts.find((a) => a.id === staffId)!.rank))) {
    throw new AccessError(403, "forbidden", "No internal records are available for this account.");
  }
  const ids = accounts.filter((a) => canSeeTarget(auth, a.rank) && (!staffId || a.id === staffId)).map((a) => a.id);
  if (!ids.length) {
    await governanceAudit(getDb(), auth, "staff.internal_records_viewed", "Viewed restricted staff record list", null);
    return NextResponse.json({ records: [] });
  }
  const status = params.get("status");
  const type = params.get("type");
  const q = (params.get("q") ?? "").trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  const rows = await getDb().select().from(privateStaffRecords).where(and(
    inArray(privateStaffRecords.staffId, ids),
    status ? eq(privateStaffRecords.status, status) : undefined,
    type ? eq(privateStaffRecords.type, type) : undefined,
    q ? or(ilike(privateStaffRecords.title, `%${q}%`), ilike(privateStaffRecords.description, `%${q}%`)) : undefined,
  )).orderBy(desc(privateStaffRecords.occurredAt), desc(privateStaffRecords.id)).limit(500);
  await governanceAudit(getDb(), auth, "staff.internal_records_viewed", "Viewed restricted staff record list", null);
  return NextResponse.json({ records: rows.map(project) });
});

export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "create:staff_records", { mutation: true });
  requirePermission(auth, "view:staff_records");
  const value = input(await jsonObject(request, 25_000));
  const target = await targetFor(auth, value.staffId);
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx.insert(privateStaffRecords).values({
      id: newId(), ...value, occurredAt: new Date(value.occurredAt), followUpAt: value.followUpAt ? new Date(dayKey(value.followUpAt)+"T00:00:00Z") : null,
      createdBy: auth.actor.id,
    }).returning();
    await governanceAudit(tx, auth, "staff.internal_record_created", "Created a restricted staff record", target);
    return saved!;
  });
  return NextResponse.json({ record: project(row) }, { status: 201 });
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:staff_records");
  const body = await jsonObject(request, 25_000);
  const row = await findRow(body.id);
  let target = await targetFor(auth, row.staffId);
  const action = body.action;
  const now = new Date();
  let patch: Partial<typeof privateStaffRecords.$inferInsert> = { updatedAt: now };
  if (action === "edit") {
    requirePermission(auth, "edit:staff_records");
    if (row.status === "archived") throw new AccessError(409, "archived", "Restore this record before editing it.");
    const value = input({ ...project(row), ...body });
    if (value.staffId !== row.staffId) target = await targetFor(auth, value.staffId);
    patch = { ...patch, ...value, occurredAt: new Date(value.occurredAt), followUpAt: value.followUpAt ? new Date(dayKey(value.followUpAt)+"T00:00:00Z") : null };
  } else if (action === "resolve") {
    requirePermission(auth, "resolve:staff_records");
    if (row.status !== "open") throw new AccessError(409, "invalid_state", "Only open records can be resolved.");
    patch = { ...patch, status: "resolved", resolution: text(body.resolution, "Resolution", 4000), resolvedAt: now, resolvedBy: auth.actor.id };
  } else if (action === "archive" || action === "restore") {
    requirePermission(auth, "archive:staff_records");
    if ((action === "archive") !== (row.status !== "archived")) throw new AccessError(409, "invalid_state", "Record is already in that state.");
    patch = { ...patch, status: action === "archive" ? "archived" : row.resolvedAt ? "resolved" : "open", archivedAt: action === "archive" ? now : null };
  } else throw new AccessError(400, "invalid_input", "Unknown record action.");
  const updated = await getDb().transaction(async (tx) => {
    const [saved] = await tx.update(privateStaffRecords).set(patch).where(and(eq(privateStaffRecords.id, row.id), eq(privateStaffRecords.updatedAt, row.updatedAt))).returning();
    if (!saved) throw new AccessError(409, "conflict", "This record changed since it was opened. Refresh and try again.");
    // Resolving a warning-mirrored record also resolves the member-visible
    // warning it came from, in the same transaction (bidirectional link).
    if (action === "resolve" && row.sourceWarningId) {
      await tx.update(staffRecords)
        .set({ status: "resolved", resolvedAt: now, resolvedBy: auth.actor.id, resolutionNote: patch.resolution ?? null })
        .where(and(eq(staffRecords.id, row.sourceWarningId), eq(staffRecords.status, "open")));
    }
    await governanceAudit(tx, auth, `staff.internal_record_${action === "edit" ? "updated" : action === "resolve" ? "resolved" : action === "archive" ? "archived" : "restored"}`, `${action} restricted staff record`, target);
    return saved;
  });
  return NextResponse.json({ record: project(updated) });
});

export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "delete:staff_records", { mutation: true });
  requirePermission(auth, "view:staff_records");
  const row = await findRow(new URL(request.url).searchParams.get("id"));
  const target = await targetFor(auth, row.staffId);
  await getDb().transaction(async (tx) => {
    // Deleting the restricted mirror intentionally leaves the member-visible
    // warning intact: the member's acknowledgement history is never destroyed
    // by an internal bookkeeping delete.
    const [deleted] = await tx.delete(privateStaffRecords).where(eq(privateStaffRecords.id, row.id)).returning({ id: privateStaffRecords.id });
    if (!deleted) throw new AccessError(404, "not_found", "Record not found.");
    await governanceAudit(tx, auth, "staff.internal_record_deleted", "Deleted a restricted staff record", target, "staff", "warning");
  });
  return NextResponse.json({ ok: true });
});
