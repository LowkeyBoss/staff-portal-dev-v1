import { desc } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLogs } from "@/db/schema";
import { AccessError, authorize, protectedEndpoint } from "@/server/authorization";
import { redactNetworkData } from "@/server/ip-privacy";

export const dynamic = "force-dynamic";
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:audit");
  const url = new URL(request.url);
  const limit = Number(url.searchParams.get("limit") ?? 800);
  if (!Number.isInteger(limit) || limit < 1 || limit > 800) throw new AccessError(400, "invalid_input", "Limit must be between 1 and 800.");
  const canViewIp = auth.permissions.includes("view:ip_details");
  // Explicit projection: never serialize a DB row with arbitrary new fields.
  const rows = await getDb().select({ id: auditLogs.id, at: auditLogs.at, actorId: auditLogs.actorId, actorName: auditLogs.actorName, impersonating: auditLogs.impersonating, action: auditLogs.action, targetType: auditLogs.targetType, targetId: auditLogs.targetId, targetName: auditLogs.targetName, severity: auditLogs.severity, summary: auditLogs.summary, detail: auditLogs.detail, ...(canViewIp ? { ip: auditLogs.ip } : {}) }).from(auditLogs).orderBy(desc(auditLogs.at), desc(auditLogs.id)).limit(limit);
  const entries = rows.map((row) => ({ ...row, at: row.at.toISOString(), severity: ["info", "notice", "warning", "critical"].includes(row.severity) ? row.severity : "info" }));
  return NextResponse.json({ entries: canViewIp ? entries : redactNetworkData(entries), window: { limit, description: "Most recent events; not an all-time archive." } });
});
