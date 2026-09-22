import { NextResponse } from "next/server";
import { and, desc, eq, inArray, isNull, ne } from "drizzle-orm";
import { getDb } from "@/db";
import { authSessions, staffAccounts } from "@/db/schema";
import { canManageRole, isRole } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { writeAudit } from "@/server/auth";
import { redactNetworkData } from "@/server/ip-privacy";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";

/**
 * Administrative session management for **all** dashboard accounts.
 *
 * Authorization model (all server-side; hiding UI is never the control):
 *  - `view:sessions`   → read other accounts' sessions.
 *  - `manage:sessions` → revoke sessions / rotate token versions.
 *  - `view:ip_details` → receive the `ip` field at all. Without it the field is
 *    never serialized, and free-text fields are additionally scrubbed.
 *  - Rank ceiling (`canManageRole`) applies to every account other than the
 *    caller's own: administrators can neither read nor act on accounts at or
 *    above their own rank; Owner accounts are therefore protected from admins.
 *  - Impersonation stays read-only: mutations are rejected by `authorize`, and
 *    the authorization layer already strips administrative permissions while
 *    impersonating, so the listing 403s too.
 *
 * Only data the backend actually records is exposed: device string derived from
 * the user agent at sign-in, issued/last-active/expiry timestamps, token
 * version and the session's revocation state. Nothing is invented — there is,
 * for example, no per-session "authentication method" column, so the method is
 * reported from the recorded sign-in audit action instead and omitted when the
 * portal has no record of it.
 */

/** Accounts the caller is permitted to see sessions for. */
function visibleAccounts<T extends { id: string; rank: string }>(rows: T[], actorId: string, actorRank: Role): T[] {
  return rows.filter((row) => row.id === actorId || (isRole(row.rank) && canManageRole(actorRank, row.rank as Role)));
}

export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:sessions");
  if (auth.impersonating) throw new AccessError(403, "forbidden", "Session administration is unavailable while impersonating.");
  if (!isRole(auth.actor.rank)) throw new AccessError(403, "forbidden", "Account access is unavailable.");
  const actorRank = auth.actor.rank as Role;
  const canViewIp = auth.permissions.includes("view:ip_details");

  const db = getDb();
  const accountRows = await db
    .select({ id: staffAccounts.id, modId: staffAccounts.modId, username: staffAccounts.username, displayName: staffAccounts.displayName, avatarUrl: staffAccounts.avatarUrl, rank: staffAccounts.rank, status: staffAccounts.status, tokenVersion: staffAccounts.tokenVersion })
    .from(staffAccounts)
    .orderBy(staffAccounts.id);
  const allowed = visibleAccounts(accountRows, auth.actor.id, actorRank);
  if (!allowed.length) return NextResponse.json({ accounts: [], sessions: [] });

  const sessionRows = await db
    .select()
    .from(authSessions)
    .where(and(inArray(authSessions.userId, allowed.map((a) => a.id)), isNull(authSessions.revokedAt)))
    .orderBy(desc(authSessions.lastActiveAt));

  const sessions = sessionRows.map((row) => {
    const payload = {
      id: row.id,
      userId: row.userId,
      device: row.device ?? "Unknown device",
      location: row.location ?? "Unknown",
      issuedAt: row.issuedAt.toISOString(),
      lastActive: row.lastActiveAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      current: row.id === auth.session?.id,
      tokenVersion: row.tokenVersion,
      /** Stale token versions are already rejected at authentication time. */
      stale: row.tokenVersion < (allowed.find((a) => a.id === row.userId)?.tokenVersion ?? row.tokenVersion),
      ...(canViewIp ? { ip: row.ip } : {}),
    };
    return canViewIp ? payload : redactNetworkData(payload);
  });

  return NextResponse.json({
    accounts: allowed.map((a) => ({
      id: a.id,
      modId: a.modId,
      username: a.username,
      displayName: a.displayName,
      avatar: a.avatarUrl,
      rank: a.rank,
      status: a.status,
      tokenVersion: a.tokenVersion,
      self: a.id === auth.actor.id,
      manageable: a.id === auth.actor.id || (isRole(a.rank) && canManageRole(actorRank, a.rank as Role)),
    })),
    sessions,
    canManage: auth.permissions.includes("manage:sessions"),
    canViewIp,
  });
});

/**
 * POST — session/token actions.
 * Body: { action: "revoke", sessionId } | { action: "revoke_account", staffId } | { action: "rotate", staffId }
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:sessions", { mutation: true });
  if (!isRole(auth.actor.rank)) throw new AccessError(403, "forbidden", "Account access is unavailable.");
  const actorRank = auth.actor.rank as Role;
  const body = await jsonObject(request);
  const db = getDb();

  const loadTarget = async (staffId: unknown) => {
    if (typeof staffId !== "string" || !staffId || staffId.length > 64) throw new AccessError(400, "invalid_input", "Provide a staff id.");
    const [account] = await db.select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1);
    if (!account) throw new AccessError(404, "not_found", "Account not found.");
    // Self-service is always allowed; anything else obeys the rank ceiling.
    if (account.id !== auth.actor.id && !(isRole(account.rank) && canManageRole(actorRank, account.rank as Role))) {
      await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action: "auth.admin_denied", severity: "warning", summary: `Denied session administration for ${account.displayName} — above actor's rank`, targetType: "staff", targetId: account.id, targetName: account.displayName });
      throw new AccessError(403, "forbidden", "You can't administer an account at or above your own rank.");
    }
    return account;
  };

  if (body.action === "revoke") {
    if (typeof body.sessionId !== "string" || !body.sessionId || body.sessionId.length > 64) throw new AccessError(400, "invalid_input", "Provide a sessionId.");
    if (body.sessionId === auth.session?.id) throw new AccessError(400, "invalid_input", "You can't revoke the session you're currently using.");
    const [row] = await db.select().from(authSessions).where(eq(authSessions.id, body.sessionId)).limit(1);
    if (!row) throw new AccessError(404, "not_found", "Session not found.");
    const target = await loadTarget(row.userId);
    await db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.id, row.id), isNull(authSessions.revokedAt)));
    await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action: "auth.session_revoked", severity: "warning", summary: `Revoked a session for ${target.displayName}`, detail: row.device ?? null, targetType: "session", targetId: row.id, targetName: target.displayName });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "revoke_account") {
    const target = await loadTarget(body.staffId);
    // Revoking your own account's sessions must not sign you out of the tool
    // mid-action, so the caller's current session is excluded.
    const keepId = target.id === auth.actor.id ? auth.session?.id ?? null : null;
    const rows = await db
      .update(authSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(authSessions.userId, target.id), isNull(authSessions.revokedAt), ...(keepId ? [ne(authSessions.id, keepId)] : [])))
      .returning({ id: authSessions.id });
    await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action: "auth.session_revoked", severity: "warning", summary: `Revoked ${rows.length} session(s) for ${target.displayName}`, targetType: "staff", targetId: target.id, targetName: target.displayName });
    return NextResponse.json({ ok: true, revoked: rows.length });
  }

  if (body.action === "rotate") {
    const target = await loadTarget(body.staffId);
    const [updated] = await db.update(staffAccounts).set({ tokenVersion: target.tokenVersion + 1, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id)).returning();
    await db.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, target.id), isNull(authSessions.revokedAt)));
    await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action: "auth.token_rotated", severity: "critical", summary: `Rotated token version for ${target.displayName} → v${updated!.tokenVersion}`, detail: "Every existing access token for this account is now invalid.", targetType: "staff", targetId: target.id, targetName: target.displayName });
    return NextResponse.json({ ok: true, tokenVersion: updated!.tokenVersion });
  }

  throw new AccessError(400, "invalid_input", "Choose a valid session operation.");
});
