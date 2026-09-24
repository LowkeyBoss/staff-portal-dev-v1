import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffHistoryEntries } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { audit, loadAccount, newId, requirePermission } from "@/server/staff-service";
import {
  defaultIconForEventType, isStaffHistoryEventType, sortHistoryNewestFirst, type StaffHistoryEntry,
} from "@/lib/staff-history";
import type { IconName } from "@/config/icons";
import { ICONS } from "@/config/icons";

export const dynamic = "force-dynamic";

type Row = typeof staffHistoryEntries.$inferSelect;

function mapEntry(row: Row): StaffHistoryEntry {
  return {
    id: row.id,
    staffId: row.staffId,
    eventType: (isStaffHistoryEventType(row.eventType) ? row.eventType : "other") as StaffHistoryEntry["eventType"],
    title: row.title,
    description: row.description ?? "",
    icon: row.icon && row.icon in ICONS ? (row.icon as IconName) : null,
    occurredAt: row.occurredAt.toISOString(),
    hasTime: row.hasTime ?? false,
    reference: row.reference ?? null,
    metadata: (row.metadata ?? {}) as Record<string, unknown> | null,
    createdBy: row.createdBy ?? null,
    updatedBy: row.updatedBy ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    archivedAt: row.archivedAt?.toISOString() ?? null,
    source: "manual",
  };
}

/**
 * GET /api/staff-history
 *
 * Always newest → oldest, sorted by the stored event moment with deterministic
 * tiebreaks, so the manager and the profile timeline can never disagree.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:staff_history");
  const params = new URL(request.url).searchParams;
  const staffId = params.get("staffId");
  const includeArchived = params.get("includeArchived") === "true";
  const filters = [];
  if (staffId) filters.push(eq(staffHistoryEntries.staffId, staffId.slice(0, 64)));
  if (!includeArchived) filters.push(isNull(staffHistoryEntries.archivedAt));
  const rows = await getDb().select().from(staffHistoryEntries)
    .where(filters.length ? and(...filters) : undefined)
    // Newest → oldest: event moment, then creation, then id for a total order.
    .orderBy(desc(staffHistoryEntries.occurredAt), desc(staffHistoryEntries.createdAt), asc(staffHistoryEntries.id))
    .limit(1000);
  return NextResponse.json({ entries: sortHistoryNewestFirst(rows.map(mapEntry)) });
});

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function readOccurredAt(value: unknown): Date {
  if (typeof value !== "string" || !value) return new Date();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AccessError(400, "invalid_input", "Provide a valid event date.");
  return date;
}
function readIcon(value: unknown): string | null {
  if (value === undefined || value === null || value === "") return null;
  if (typeof value !== "string" || !(value in ICONS)) throw new AccessError(400, "invalid_input", "Choose a valid icon.");
  return value;
}

/** Editing someone else's timeline additionally needs `manage:staff_history`. */
function requireHistoryWrite(auth: { actor: { id: string }; permissions: string[] }, staffId: string, permission: Parameters<typeof requirePermission>[1]): void {
  requirePermission(auth as never, permission);
  if (staffId !== auth.actor.id && !auth.permissions.includes("manage:staff_history")) {
    throw new AccessError(403, "forbidden", "You need the \"Manage history for other staff\" permission to change someone else's history.");
  }
}

/** POST /api/staff-history — add an event to a member's timeline. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const target = await loadAccount(body.staffId);
  requireHistoryWrite(auth, target.id, "create:staff_history");
  const eventType = isStaffHistoryEventType(body.eventType) ? body.eventType : "other";
  const title = text(body.title, 140);
  if (!title) throw new AccessError(400, "invalid_input", "Give the event a short title.");
  const [row] = await getDb().insert(staffHistoryEntries).values({
    id: newId(),
    staffId: target.id,
    eventType,
    title,
    description: text(body.description, 2000),
    icon: readIcon(body.icon) ?? defaultIconForEventType(eventType),
    occurredAt: readOccurredAt(body.occurredAt),
    hasTime: body.hasTime === true,
    reference: text(body.reference, 160) || null,
    metadata: body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {},
    createdBy: auth.actor.id,
  }).returning();
  await audit(auth, "staff.history_created", `Added a history event for ${target.displayName}: ${title}`, { id: target.id, displayName: target.displayName }, null);
  return NextResponse.json({ entry: mapEntry(row!) });
});

/** PATCH /api/staff-history — edit, archive or restore an event. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const id = typeof body.id === "string" ? body.id : "";
  const [entry] = id ? await getDb().select().from(staffHistoryEntries).where(eq(staffHistoryEntries.id, id)).limit(1) : [];
  if (!entry) throw new AccessError(404, "not_found", "History event not found.");
  const target = await loadAccount(entry.staffId);

  if (body.action === "archive" || body.action === "unarchive") {
    requireHistoryWrite(auth, target.id, "edit:staff_history");
    const archived = body.action === "archive";
    const [row] = await getDb().update(staffHistoryEntries).set({
      archivedAt: archived ? new Date() : null,
      updatedAt: new Date(),
      updatedBy: auth.actor.id,
    }).where(eq(staffHistoryEntries.id, entry.id)).returning();
    await audit(auth, archived ? "staff.history_archived" : "staff.history_restored", `${archived ? "Archived" : "Restored"} history event "${entry.title}"`, { id: target.id, displayName: target.displayName }, null, "notice");
    return NextResponse.json({ entry: mapEntry(row!) });
  }

  requireHistoryWrite(auth, target.id, "edit:staff_history");
  const patch: Partial<typeof staffHistoryEntries.$inferInsert> = { updatedAt: new Date(), updatedBy: auth.actor.id };
  if (body.eventType !== undefined) {
    const eventType = isStaffHistoryEventType(body.eventType) ? body.eventType : "other";
    patch.eventType = eventType;
    // Changing the type re-seeds the default icon unless an icon is supplied.
    if (body.icon === undefined && !entry.icon) patch.icon = defaultIconForEventType(eventType);
  }
  if (body.icon !== undefined) patch.icon = readIcon(body.icon) ?? defaultIconForEventType(patch.eventType ?? entry.eventType);
  if (body.title !== undefined) {
    const title = text(body.title, 140);
    if (!title) throw new AccessError(400, "invalid_input", "Title cannot be empty.");
    patch.title = title;
  }
  if (body.description !== undefined) patch.description = text(body.description, 2000);
  if (body.occurredAt !== undefined) patch.occurredAt = readOccurredAt(body.occurredAt);
  if (body.hasTime !== undefined) patch.hasTime = body.hasTime === true;
  if (body.reference !== undefined) patch.reference = text(body.reference, 160) || null;
  if (body.metadata !== undefined) patch.metadata = body.metadata && typeof body.metadata === "object" && !Array.isArray(body.metadata) ? body.metadata : {};
  const [row] = await getDb().update(staffHistoryEntries).set(patch).where(eq(staffHistoryEntries.id, entry.id)).returning();
  await audit(auth, "staff.history_updated", `Updated history event "${entry.title}"`, { id: target.id, displayName: target.displayName }, null, "notice");
  return NextResponse.json({ entry: mapEntry(row!) });
});

/** DELETE /api/staff-history — permanent removal (elevated permission). */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const [entry] = id ? await getDb().select().from(staffHistoryEntries).where(eq(staffHistoryEntries.id, id)).limit(1) : [];
  if (!entry) throw new AccessError(404, "not_found", "History event not found.");
  const target = await loadAccount(entry.staffId);
  requireHistoryWrite(auth, target.id, "delete:staff_history");
  await getDb().delete(staffHistoryEntries).where(eq(staffHistoryEntries.id, entry.id));
  await audit(auth, "staff.history_deleted", `Deleted history event "${entry.title}"`, { id: target.id, displayName: target.displayName }, null, "warning");
  return NextResponse.json({ ok: true });
});
