import { asc, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { calendarEvents } from "@/db/schema";
import { EVENT_TYPE_META } from "@/config/event-meta";
import type { CalendarEventType } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { audit, newId, requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/**
 * Categories are NOT redefined here. The valid set is derived from the existing
 * EVENT_TYPE_META map, so the calendar, its filters, its icons and this API can
 * never disagree about which categories exist.
 */
const EVENT_TYPES = Object.keys(EVENT_TYPE_META) as CalendarEventType[];

function mapEvent(row: typeof calendarEvents.$inferSelect) {
  return {
    id: row.id,
    title: row.title,
    type: row.type as CalendarEventType,
    description: row.description ?? "",
    start: row.startAt.toISOString(),
    end: row.endAt?.toISOString() ?? null,
    allDay: row.allDay,
    location: row.location,
    relatedStaffId: row.relatedStaffId,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

function parseInstant(value: unknown, field: string): Date {
  if (typeof value !== "string" || !value.trim()) throw new AccessError(400, "invalid_input", `${field} is required.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new AccessError(400, "invalid_input", `${field} is not a valid date.`);
  return date;
}

/** Timestamps are stored as absolute instants; each client renders its own timezone. */
function readEventBody(body: Record<string, unknown>, partial: boolean) {
  const patch: Partial<typeof calendarEvents.$inferInsert> = {};
  if (body.title !== undefined || !partial) {
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 160) : "";
    if (!title) throw new AccessError(400, "invalid_input", "Provide an event title.");
    patch.title = title;
  }
  if (body.type !== undefined || !partial) {
    if (typeof body.type !== "string" || !EVENT_TYPES.includes(body.type as CalendarEventType)) {
      throw new AccessError(400, "invalid_input", `Category must be one of: ${EVENT_TYPES.join(", ")}.`);
    }
    patch.type = body.type;
  }
  if (body.description !== undefined) patch.description = typeof body.description === "string" ? body.description.slice(0, 4000) : "";
  if (body.location !== undefined) patch.location = typeof body.location === "string" && body.location.trim() ? body.location.trim().slice(0, 160) : null;
  if (body.allDay !== undefined) patch.allDay = Boolean(body.allDay);
  if (body.start !== undefined || !partial) patch.startAt = parseInstant(body.start, "Start date");
  if (body.end !== undefined) {
    patch.endAt = body.end === null || body.end === "" ? null : parseInstant(body.end, "End time");
  }
  if (body.relatedStaffId !== undefined) {
    patch.relatedStaffId = typeof body.relatedStaffId === "string" && body.relatedStaffId.trim() ? body.relatedStaffId.trim().slice(0, 40) : null;
  }
  const start = patch.startAt;
  const end = patch.endAt;
  if (start && end && end.getTime() < start.getTime()) throw new AccessError(400, "invalid_input", "The end time cannot be before the start time.");
  return patch;
}

/** GET /api/calendar-events — everyone who can see the calendar can read events. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:calendar");
  const url = new URL(request.url);
  const includeArchived = url.searchParams.get("scope") === "manage" && auth.permissions.includes("manage:calendar_events");
  const rows = await getDb().select().from(calendarEvents)
    .where(includeArchived ? undefined : isNull(calendarEvents.archivedAt))
    .orderBy(asc(calendarEvents.startAt))
    .limit(1000);
  return NextResponse.json({ events: rows.map(mapEvent) });
});

/** POST /api/calendar-events — create an event on the existing calendar. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:calendar_events");
  const body = await jsonObject(request);
  const values = readEventBody(body, false);
  const [row] = await getDb().insert(calendarEvents).values({
    id: newId(),
    title: values.title!,
    type: values.type!,
    description: values.description ?? "",
    startAt: values.startAt!,
    endAt: values.endAt ?? null,
    allDay: values.allDay ?? false,
    location: values.location ?? null,
    relatedStaffId: values.relatedStaffId ?? null,
    createdBy: auth.actor.id,
  }).returning();
  await audit(auth, "calendar.event_created", `Created calendar event "${row!.title}"`, { id: row!.id, displayName: row!.title }, JSON.stringify({ type: row!.type }));
  return NextResponse.json({ event: mapEvent(row!) });
});

/** PATCH /api/calendar-events — edit, archive or restore an event. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:calendar_events");
  const body = await jsonObject(request);
  const id = typeof body.id === "string" ? body.id : "";
  const [existing] = id ? await getDb().select().from(calendarEvents).where(eq(calendarEvents.id, id)).limit(1) : [];
  if (!existing) throw new AccessError(404, "not_found", "Event not found.");

  if (body.action === "archive" || body.action === "restore") {
    const archivedAt = body.action === "archive" ? new Date() : null;
    const [row] = await getDb().update(calendarEvents).set({ archivedAt, updatedAt: new Date() }).where(eq(calendarEvents.id, id)).returning();
    await audit(auth, "calendar.event_updated", `${body.action === "archive" ? "Archived" : "Restored"} event "${existing.title}"`, { id, displayName: existing.title }, null, "warning");
    return NextResponse.json({ event: mapEvent(row!) });
  }

  const patch = readEventBody(body, true);
  const [row] = await getDb().update(calendarEvents).set({ ...patch, updatedAt: new Date() }).where(eq(calendarEvents.id, id)).returning();
  await audit(auth, "calendar.event_updated", `Updated calendar event "${row!.title}"`, { id, displayName: row!.title }, null);
  return NextResponse.json({ event: mapEvent(row!) });
});

/** DELETE /api/calendar-events?id=… — permanent removal of a single event. */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "manage:calendar_events");
  const id = new URL(request.url).searchParams.get("id") ?? "";
  const [existing] = id ? await getDb().select().from(calendarEvents).where(eq(calendarEvents.id, id)).limit(1) : [];
  if (!existing) throw new AccessError(404, "not_found", "Event not found.");
  await getDb().delete(calendarEvents).where(eq(calendarEvents.id, id));
  await audit(auth, "calendar.event_deleted", `Deleted calendar event "${existing.title}"`, { id, displayName: existing.title }, null, "warning");
  return NextResponse.json({ ok: true });
});
