import {dayKey,utcDay} from "@/lib/dates";
import { and, desc, eq, ilike, isNull, or } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffHistory } from "@/db/schema";
import type { IconName } from "@/config/icons";
import { HISTORY_TYPES, normalizeHistoryInput } from "@/lib/staff-governance";
import type { HistoryEventType } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { loadAccount, newId, requirePermission } from "@/server/staff-service";
import { governanceAudit } from "@/server/governance-audit";

export const dynamic = "force-dynamic";

type Row = typeof staffHistory.$inferSelect;
function project(row: Row) {
  return {
    id: row.id, staffId: row.staffId, actorId: row.actorId,
    type: (Object.hasOwn(HISTORY_TYPES, row.type) ? row.type : "milestone") as HistoryEventType,
    from: row.fromRank, to: row.toRank, note: row.note, date: row.timeKnown===false?utcDay(row.at):row.at.toISOString(),
    title: row.title, description: row.description, icon: row.icon as IconName | null,
    reference: row.reference, metadata: row.metadata as Record<string, string> | null,
    timeKnown: row.timeKnown, archivedAt: row.archivedAt?.toISOString() ?? null,
    createdAt: row.createdAt?.toISOString() ?? null, updatedAt: row.updatedAt?.toISOString() ?? null,
  };
}
function input(body: Record<string, unknown>) {
  try { return normalizeHistoryInput(body); }
  catch (error) { throw new AccessError(400, "invalid_input", error instanceof Error ? error.message : "Invalid history event."); }
}
async function findRow(id: unknown): Promise<Row> {
  if (typeof id !== "string" || id.length > 128) throw new AccessError(400, "invalid_input", "Provide an event ID.");
  const [row] = await getDb().select().from(staffHistory).where(eq(staffHistory.id, id)).limit(1);
  if (!row) throw new AccessError(404, "not_found", "History event not found.");
  return row;
}

/** Profile timeline and manager read the SAME table, sorted by actual event time.
 * Archive visibility is restricted to managers, never the normal profile call. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:staff_history", { passive: true });
  const params = new URL(request.url).searchParams;
  const includeArchived = params.get("includeArchived") === "1";
  if (includeArchived) requirePermission(auth, "archive:staff_history");
  const staffId = params.get("staffId");
  const type = params.get("type");
  const q = (params.get("q") ?? "").trim().slice(0, 100).replace(/[\\%_]/g, "\\$&");
  const query = getDb().select().from(staffHistory).where(and(
    staffId ? eq(staffHistory.staffId, staffId) : undefined,
    type ? eq(staffHistory.type, type) : undefined,
    includeArchived ? undefined : isNull(staffHistory.archivedAt),
    q ? or(ilike(staffHistory.title, `%${q}%`), ilike(staffHistory.description, `%${q}%`), ilike(staffHistory.note, `%${q}%`)) : undefined,
  )).orderBy(desc(staffHistory.at), desc(staffHistory.id));
  // A selected member's preview must contain their FULL history, independent of
  // the manager's global search limit and search/type filters.
  const rows = staffId ? await query : await query.limit(1000);
  return NextResponse.json({ history: rows.map(project) });
});

export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "create:staff_history", { mutation: true });
  requirePermission(auth, "view:staff_history");
  const value = input(await jsonObject(request));
  const target = await loadAccount(value.staffId);
  const now = new Date();
  const row = await getDb().transaction(async (tx) => {
    const [saved] = await tx.insert(staffHistory).values({
      id: newId(), staffId: value.staffId, actorId: auth.actor.id, type: value.type,
      title: value.title, note: value.description, description: value.description,
      icon: value.icon, reference: value.reference, metadata: value.metadata,
      at: new Date(value.timeKnown?value.date:dayKey(value.date)+"T00:00:00Z"), timeKnown: value.timeKnown, createdAt: now, updatedAt: now,
    }).returning();
    await governanceAudit(tx, auth, "staff.history_created", "Created a staff profile history event", target);
    return saved!;
  });
  return NextResponse.json({ event: project(row) }, { status: 201 });
});

export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:staff_history");
  const body = await jsonObject(request);
  const row = await findRow(body.id);
  let target = await loadAccount(row.staffId);
  const now = new Date();
  let patch: Partial<typeof staffHistory.$inferInsert> = { updatedAt: now };
  const action = body.action;
  if (action === "edit") {
    requirePermission(auth, "edit:staff_history");
    if (row.archivedAt) throw new AccessError(409, "archived", "Restore this event before editing it.");
    const value = input({ ...project(row), ...body });
    if (value.staffId !== row.staffId) target = await loadAccount(value.staffId);
    patch = { ...patch, staffId: value.staffId, type: value.type, title: value.title, description: value.description, note: value.description, icon: value.icon, reference: value.reference, metadata: value.metadata, at: new Date(value.timeKnown?value.date:dayKey(value.date)+"T00:00:00Z"), timeKnown: value.timeKnown };
  } else if (action === "archive" || action === "restore") {
    requirePermission(auth, "archive:staff_history");
    if ((action === "archive") === !!row.archivedAt) throw new AccessError(409, "invalid_state", "Event is already in that state.");
    patch.archivedAt = action === "archive" ? now : null;
  } else throw new AccessError(400, "invalid_input", "Unknown history action.");
  const updated = await getDb().transaction(async (tx) => {
    const [saved] = await tx.update(staffHistory).set(patch).where(and(eq(staffHistory.id, row.id), row.updatedAt ? eq(staffHistory.updatedAt, row.updatedAt) : isNull(staffHistory.updatedAt))).returning();
    if (!saved) throw new AccessError(409, "conflict", "This event changed since it was opened. Refresh and try again.");
    await governanceAudit(tx, auth, `staff.history_${action === "edit" ? "updated" : action === "archive" ? "archived" : "restored"}`, `${action} staff profile history event`, target);
    return saved;
  });
  return NextResponse.json({ event: project(updated) });
});

export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "delete:staff_history", { mutation: true });
  requirePermission(auth, "view:staff_history");
  const row = await findRow(new URL(request.url).searchParams.get("id"));
  const target = await loadAccount(row.staffId);
  await getDb().transaction(async (tx) => {
    const [deleted] = await tx.delete(staffHistory).where(eq(staffHistory.id, row.id)).returning({ id: staffHistory.id });
    if (!deleted) throw new AccessError(404, "not_found", "History event not found.");
    await governanceAudit(tx, auth, "staff.history_deleted", "Deleted a staff profile history event", target, "staff", "warning");
  });
  return NextResponse.json({ ok: true });
});
