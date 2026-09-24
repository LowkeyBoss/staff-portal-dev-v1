import { and, desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { notifications } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/** Personal notification feed; the account id always comes from the session. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:notifications");
  const rows = await getDb().select().from(notifications)
    .where(eq(notifications.userId, auth.subject.id))
    .orderBy(desc(notifications.createdAt))
    .limit(100);
  return NextResponse.json({ notifications: rows.map((row) => ({
    id: row.id,
    userId: row.userId,
    type: row.type,
    title: row.title,
    body: row.body,
    href: row.href,
    read: row.read,
    createdAt: row.createdAt.toISOString(),
  })) });
});

/** Mark only the caller's notification(s) read; impersonation is read-only. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:notifications");
  const body = await jsonObject(request);
  const db = getDb();
  if (body.action === "read-all") {
    await db.update(notifications).set({ read: true }).where(eq(notifications.userId, auth.actor.id));
    return NextResponse.json({ ok: true });
  }
  if (body.action === "read" && typeof body.id === "string" && body.id.length <= 80) {
    const [updated] = await db.update(notifications).set({ read: true })
      .where(and(eq(notifications.id, body.id), eq(notifications.userId, auth.actor.id))).returning({ id: notifications.id });
    if (!updated) throw new AccessError(404, "not_found", "Notification not found.");
    return NextResponse.json({ ok: true });
  }
  throw new AccessError(400, "invalid_input", "Choose a notification to mark as read.");
});
