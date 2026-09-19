import { NextResponse } from "next/server";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { authSessions, staffAccounts } from "@/db/schema";
import { readTokenCookie, resolveSession, writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

/** GET /api/auth/sessions — list the caller's active sessions. */
export async function GET(request: Request) {
  const resolved = await resolveSession(readTokenCookie(request.headers.get("cookie")));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ error: resolved.message ?? "Sign-in required." }, { status: 401 });

  const rows = await getDb()
    .select()
    .from(authSessions)
    .where(and(eq(authSessions.userId, resolved.account.id), isNull(authSessions.revokedAt)))
    .orderBy(desc(authSessions.lastActiveAt));

  return NextResponse.json({
    sessions: rows.map((r) => ({
      id: r.id,
      device: r.device ?? "Unknown device",
      location: r.location ?? "Unknown",
      issuedAt: r.issuedAt.toISOString(),
      lastActive: r.lastActiveAt.toISOString(),
      expiresAt: r.expiresAt.toISOString(),
      current: r.id === resolved.session?.id,
      tokenVersion: r.tokenVersion,
    })),
  });
}

/**
 * POST /api/auth/sessions — revoke a session.
 * Body: { sessionId } or { others: true }
 * Revoking forces that device to re-authenticate on its next request.
 */
export async function POST(request: Request) {
  const resolved = await resolveSession(readTokenCookie(request.headers.get("cookie")));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ error: resolved.message ?? "Sign-in required." }, { status: 401 });
  const body = (await request.json().catch(() => ({}))) as { sessionId?: string; others?: boolean };

  if (body.others) {
    await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, resolved.account.id), isNull(authSessions.revokedAt), ne(authSessions.id, resolved.session?.id ?? "")));
    await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.session_revoked", severity: "warning", summary: "Signed out all other sessions" });
    return NextResponse.json({ ok: true });
  }
  if (!body.sessionId) return NextResponse.json({ error: "Provide a sessionId." }, { status: 400 });
  if (body.sessionId === resolved.session?.id) return NextResponse.json({ error: "You can't revoke the session you're currently using." }, { status: 400 });

  await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.id, body.sessionId), eq(authSessions.userId, resolved.account.id)));
  await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.session_revoked", severity: "warning", summary: `Revoked session ${body.sessionId}`, targetType: "session", targetId: body.sessionId });
  return NextResponse.json({ ok: true });
}

/** PATCH /api/auth/sessions — owner/admin account controls (status + token rotation). */
export async function PATCH(request: Request) {
  const resolved = await resolveSession(readTokenCookie(request.headers.get("cookie")));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ error: resolved.message ?? "Sign-in required." }, { status: 401 });
  if (!["admin", "owner"].includes(resolved.account.rank)) return NextResponse.json({ error: "Administrator access required." }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { staffId?: string; status?: "active" | "disabled" | "terminated"; reason?: string; rotateToken?: boolean };
  if (!body.staffId) return NextResponse.json({ error: "Provide a staffId." }, { status: 400 });
  if (body.staffId === resolved.account.id && body.status && body.status !== "active") {
    return NextResponse.json({ error: "You can't disable or terminate your own account." }, { status: 400 });
  }

  const patch: Partial<typeof staffAccounts.$inferInsert> = { updatedAt: new Date() };
  if (body.status) {
    patch.status = body.status;
    patch.statusReason = body.reason ?? null;
    patch.statusSince = new Date().toISOString();
  }
  if (body.rotateToken || (body.status && body.status !== "active")) {
    const [target] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, body.staffId)).limit(1);
    if (target) patch.tokenVersion = target.tokenVersion + 1;
  }
  await getDb().update(staffAccounts).set(patch).where(eq(staffAccounts.id, body.staffId));
  if (patch.tokenVersion) {
    await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, body.staffId), isNull(authSessions.revokedAt)));
  }
  await writeAudit({
    actorId: resolved.account.id,
    actorName: resolved.account.displayName,
    action: patch.tokenVersion ? "auth.token_rotated" : "staff.status_changed",
    severity: body.status === "terminated" ? "critical" : "warning",
    summary: `${body.status ? `Account ${body.status}` : "Token version rotated"} for ${body.staffId}`,
    detail: body.reason ?? null,
    targetType: "staff",
    targetId: body.staffId,
  });
  return NextResponse.json({ ok: true, tokenVersion: patch.tokenVersion ?? null });
}
