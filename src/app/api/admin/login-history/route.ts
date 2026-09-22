import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs, staffAccounts } from "@/db/schema";
import { canManageRole, isRole } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { redactNetworkData } from "@/server/ip-privacy";
import { AccessError, authorize, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";

/**
 * Login History — a dedicated security tool, not another view of the Audit Log.
 *
 * It answers one question: "what sign-in activity has this account had?" The
 * records come from the authentication events the portal genuinely writes
 * (`auth.login`, `auth.login_failed`, `auth.logout`, `auth.session_revoked`,
 * `auth.token_rotated`, `auth.password_changed`, `auth.impersonate`), scoped to
 * a single account and paginated server-side so a large history stays cheap.
 * Nothing is synthesized: fields the backend does not record are simply absent.
 *
 * Authorization:
 *  - requires `view:login_history` (Owner by default; grantable through the
 *    Global Permissions Manager like every other permission);
 *  - the rank ceiling still applies per account, so an authorized admin cannot
 *    read the history of an account at or above their own rank;
 *  - `ip` is only ever serialized for holders of `view:ip_details`; otherwise
 *    the column is not selected at all and free text is scrubbed as well;
 *  - blocked entirely during impersonation.
 */

/** Authentication actions that constitute login history. */
const LOGIN_ACTIONS = [
  "auth.login",
  "auth.login_failed",
  "auth.logout",
  "auth.session_revoked",
  "auth.token_rotated",
  "auth.password_changed",
  "auth.impersonate",
] as const;

const MAX_PAGE = 100;

export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:login_history");
  if (auth.impersonating) throw new AccessError(403, "forbidden", "Login history is unavailable while impersonating.");
  if (!isRole(auth.actor.rank)) throw new AccessError(403, "forbidden", "Account access is unavailable.");
  const actorRank = auth.actor.rank as Role;
  const canViewIp = auth.permissions.includes("view:ip_details");
  const db = getDb();
  const url = new URL(request.url);
  const staffId = url.searchParams.get("staffId");

  const accountRows = await db
    .select({ id: staffAccounts.id, modId: staffAccounts.modId, username: staffAccounts.username, displayName: staffAccounts.displayName, avatarUrl: staffAccounts.avatarUrl, rank: staffAccounts.rank, status: staffAccounts.status })
    .from(staffAccounts)
    .orderBy(staffAccounts.id);
  const allowed = accountRows.filter((a) => a.id === auth.actor.id || (isRole(a.rank) && canManageRole(actorRank, a.rank as Role)));

  /* ---- Account index: who has recorded login activity, and how much. ---- */
  if (!staffId) {
    if (!allowed.length) return NextResponse.json({ accounts: [] });
    const counts = await db
      .select({ actorId: auditLogs.actorId, total: count(), lastAt: sql<string>`max(${auditLogs.at})` })
      .from(auditLogs)
      .where(and(inArray(auditLogs.actorId, allowed.map((a) => a.id)), inArray(auditLogs.action, [...LOGIN_ACTIONS])))
      .groupBy(auditLogs.actorId);
    const byId = new Map(counts.map((c) => [c.actorId, c]));
    return NextResponse.json({
      accounts: allowed.map((a) => {
        const stat = byId.get(a.id);
        return {
          id: a.id,
          modId: a.modId,
          username: a.username,
          displayName: a.displayName,
          avatar: a.avatarUrl,
          rank: a.rank,
          status: a.status,
          records: Number(stat?.total ?? 0),
          lastAt: stat?.lastAt ? new Date(stat.lastAt).toISOString() : null,
        };
      }),
      canViewIp,
    });
  }

  /* ---- One account's full history, paginated. ---- */
  const account = allowed.find((a) => a.id === staffId);
  if (!account) {
    // Do not distinguish "no such account" from "not permitted".
    throw new AccessError(404, "not_found", "No login history is available for that account.");
  }
  const limit = Math.min(MAX_PAGE, Math.max(1, Number(url.searchParams.get("limit") ?? 25)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
  if (!Number.isInteger(limit) || !Number.isInteger(offset) || offset > 100_000) throw new AccessError(400, "invalid_input", "Invalid pagination.");
  const outcome = url.searchParams.get("outcome");
  if (outcome && !["success", "failure", "all"].includes(outcome)) throw new AccessError(400, "invalid_input", "Invalid outcome filter.");
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const order = url.searchParams.get("order") === "asc" ? "asc" : "desc";

  const actions =
    outcome === "success" ? ["auth.login"] : outcome === "failure" ? ["auth.login_failed"] : [...LOGIN_ACTIONS];
  const filters = [eq(auditLogs.actorId, account.id), inArray(auditLogs.action, actions)];
  if (query) {
    const needle = `%${query.toLowerCase()}%`;
    filters.push(or(like(sql`lower(${auditLogs.summary})`, needle), like(sql`lower(coalesce(${auditLogs.detail}, ''))`, needle), like(sql`lower(${auditLogs.action})`, needle))!);
  }
  const where = and(...filters);

  const [[totals], rows] = await Promise.all([
    db.select({ total: count() }).from(auditLogs).where(where),
    db
      .select({
        id: auditLogs.id,
        at: auditLogs.at,
        action: auditLogs.action,
        severity: auditLogs.severity,
        summary: auditLogs.summary,
        detail: auditLogs.detail,
        targetType: auditLogs.targetType,
        targetId: auditLogs.targetId,
        ...(canViewIp ? { ip: auditLogs.ip } : {}),
      })
      .from(auditLogs)
      .where(where)
      .orderBy(order === "asc" ? auditLogs.at : desc(auditLogs.at), desc(auditLogs.id))
      .limit(limit)
      .offset(offset),
  ]);

  const records = rows.map((row) => ({
    ...row,
    at: row.at.toISOString(),
    success: row.action !== "auth.login_failed",
    /** The only authentication method the portal records is which sign-in route
     * produced the event, taken verbatim from the recorded summary. */
    method: /discord/i.test(row.summary) ? "Discord OAuth" : /username and password/i.test(row.summary) ? "Password" : null,
    /** Session id when the event was written against a session row. */
    sessionId: row.targetType === "session" ? row.targetId : null,
  }));

  return NextResponse.json({
    account: { id: account.id, modId: account.modId, username: account.username, displayName: account.displayName, avatar: account.avatarUrl, rank: account.rank, status: account.status },
    records: canViewIp ? records : redactNetworkData(records),
    total: Number(totals?.total ?? 0),
    limit,
    offset,
    canViewIp,
  });
});
