import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, like, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { redactNetworkData } from "@/server/ip-privacy";
import { AccessError, authorize, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";

/**
 * GET /api/auth/login-history — the caller's own login history.
 * Requires view:login_history (Owner by default). Hidden by default in UI, Owner always, others only with permission.
 * Blocked during impersonation (like admin version).
 * Returns paginated records for the authenticated user only.
 */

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
  const canViewIp = auth.permissions.includes("view:ip_details");
  const db = getDb();
  const url = new URL(request.url);
  const limit = Math.min(MAX_PAGE, Math.max(1, Number(url.searchParams.get("limit") ?? 25)));
  const offset = Math.max(0, Number(url.searchParams.get("offset") ?? 0));
  if (!Number.isInteger(limit) || !Number.isInteger(offset) || offset > 100_000) throw new AccessError(400, "invalid_input", "Invalid pagination.");
  const outcome = url.searchParams.get("outcome");
  if (outcome && !["success", "failure", "all"].includes(outcome)) throw new AccessError(400, "invalid_input", "Invalid outcome filter.");
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 80);
  const order = url.searchParams.get("order") === "asc" ? "asc" : "desc";

  const actions =
    outcome === "success" ? ["auth.login"] : outcome === "failure" ? ["auth.login_failed"] : [...LOGIN_ACTIONS];
  const filters = [eq(auditLogs.actorId, auth.actor.id), inArray(auditLogs.action, actions)];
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
    method: /discord/i.test(row.summary) ? "Discord OAuth" : /username and password/i.test(row.summary) ? "Password" : null,
    sessionId: row.targetType === "session" ? row.targetId : null,
  }));

  return NextResponse.json({
    records: canViewIp ? records : redactNetworkData(records),
    total: Number(totals?.total ?? 0),
    limit,
    offset,
    canViewIp,
  });
});
