import { NextResponse } from "next/server";
import { and, desc, eq, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { authSessions, staffAccounts } from "@/db/schema";
import { requirePasswordChanged, readImpersonationTarget, readTokenCookie, resolveSession, writeAudit } from "@/server/auth";
import { canManageRole } from "@/lib/permissions";
import type { Role } from "@/lib/types";

export const dynamic = "force-dynamic";

/** GET /api/auth/sessions — list the caller's active sessions (read-only; allowed while impersonating). */
export async function GET(request: Request) {
  const resolved = await resolveSession(readTokenCookie(request.headers.get("cookie")));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });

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
 * Mutation: rejected while impersonating (read-only mode).
 */
export async function POST(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  if (readImpersonationTarget(cookieHeader, resolved.account.id)) {
    return NextResponse.json({ code: "impersonation_read_only", error: "Session changes are blocked in read-only impersonation." }, { status: 403 });
  }
  const readyGuard = requirePasswordChanged(resolved.account);
  if (!readyGuard.ok) return NextResponse.json({ code: readyGuard.code, error: readyGuard.message }, { status: 403 });

  const body = (await request.json().catch(() => ({}))) as { sessionId?: string; others?: boolean };

  if (body.others) {
    await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, resolved.account.id), isNull(authSessions.revokedAt), ne(authSessions.id, resolved.session?.id ?? "")));
    await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.session_revoked", severity: "warning", summary: "Signed out all other sessions" });
    return NextResponse.json({ ok: true });
  }
  if (!body.sessionId || typeof body.sessionId !== "string" || body.sessionId.length > 64) {
    return NextResponse.json({ error: "Provide a sessionId." }, { status: 400 });
  }
  if (body.sessionId === resolved.session?.id) return NextResponse.json({ error: "You can't revoke the session you're currently using." }, { status: 400 });

  // Scope the revocation to the caller's own sessions — the session id alone is never trusted.
  await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.id, body.sessionId), eq(authSessions.userId, resolved.account.id), isNull(authSessions.revokedAt)));
  await writeAudit({ actorId: resolved.account.id, actorName: resolved.account.displayName, action: "auth.session_revoked", severity: "warning", summary: `Revoked session ${body.sessionId}`, targetType: "session", targetId: body.sessionId });
  return NextResponse.json({ ok: true });
}

/**
 * PATCH /api/auth/sessions — owner/admin account controls (status + token rotation).
 *
 * Server-authoritative rules (Phase 2):
 *  - actor identity and rank come from the validated DB-backed session, never the client;
 *  - only admin/owner ranks may administer accounts;
 *  - the target is loaded from the database; unknown targets 404;
 *  - admins may only act on ranks below admin, owners on everyone (canManageRole);
 *  - nobody can disable/terminate themselves;
 *  - rejected outright while impersonating (read-only).
 */
export async function PATCH(request: Request) {
  const cookieHeader = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookieHeader));
  if (!resolved.ok || !resolved.account) return NextResponse.json({ code: resolved.code ?? "invalid_credentials", error: resolved.message ?? "Sign-in required." }, { status: 401 });
  if (readImpersonationTarget(cookieHeader, resolved.account.id)) {
    return NextResponse.json({ code: "impersonation_read_only", error: "Account administration is blocked in read-only impersonation." }, { status: 403 });
  }
  const readyGuard = requirePasswordChanged(resolved.account);
  if (!readyGuard.ok) return NextResponse.json({ code: readyGuard.code, error: readyGuard.message }, { status: 403 });

  const actor = resolved.account;
  const actorRank = actor.rank as Role;
  if (actorRank !== "admin" && actorRank !== "owner") {
    return NextResponse.json({ code: "forbidden", error: "Administrator access required." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { staffId?: string; status?: "active" | "disabled" | "terminated"; reason?: string; rotateToken?: boolean };
  if (!body.staffId || typeof body.staffId !== "string") return NextResponse.json({ error: "Provide a staffId." }, { status: 400 });
  if (body.status && !["active", "disabled", "terminated"].includes(body.status)) {
    return NextResponse.json({ error: "Invalid account status." }, { status: 400 });
  }
  const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";

  const [target] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, body.staffId)).limit(1);
  if (!target) return NextResponse.json({ error: "Staff member not found." }, { status: 404 });

  // Rank ceiling: administrators cannot act at or above their own rank.
  if (!canManageRole(actorRank, target.rank as Role)) {
    await writeAudit({ actorId: actor.id, actorName: actor.displayName, action: "auth.admin_denied", severity: "warning", summary: `Denied account administration for ${target.displayName} — above actor's rank`, targetType: "staff", targetId: target.id, targetName: target.displayName });
    return NextResponse.json({ code: "forbidden", error: "You can't administer an account at or above your own rank." }, { status: 403 });
  }
  if (body.staffId === actor.id && body.status && body.status !== "active") {
    return NextResponse.json({ error: "You can't disable or terminate your own account." }, { status: 400 });
  }

  const patch: Partial<typeof staffAccounts.$inferInsert> = { updatedAt: new Date() };
  if (body.status) {
    patch.status = body.status;
    patch.statusReason = reason || null;
    patch.statusSince = new Date().toISOString();
  }
  if (body.rotateToken || (body.status && body.status !== "active")) {
    patch.tokenVersion = target.tokenVersion + 1;
  }
  await getDb().update(staffAccounts).set(patch).where(eq(staffAccounts.id, body.staffId));
  if (patch.tokenVersion) {
    await getDb().update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, body.staffId), isNull(authSessions.revokedAt)));
  }
  await writeAudit({
    actorId: actor.id,
    actorName: actor.displayName,
    action: patch.tokenVersion && !body.status ? "auth.token_rotated" : "staff.status_changed",
    severity: body.status === "terminated" ? "critical" : "warning",
    summary: `${body.status ? `Account ${body.status}` : "Token version rotated"} for ${target.displayName}`,
    detail: reason || null,
    targetType: "staff",
    targetId: target.id,
    targetName: target.displayName,
  });
  return NextResponse.json({ ok: true, tokenVersion: patch.tokenVersion ?? target.tokenVersion });
}
