import { assignmentRestriction, permissionGroup, TERMINATION } from "@/lib/server-policy";
import { randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { auditLogs, permissionOverrides, staffAccounts } from "@/db/schema";
import { isPermission, isRole, OWNER_ONLY } from "@/lib/permissions";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";

export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:permissions");
  return NextResponse.json({ overrides: auth.overrides, revision: auth.policyRevision });
});

/** Serialized edits + optimistic revision check + audit in the SAME transaction.
 * Uses the existing table without requiring destructive duplicate cleanup/migration.
 */
async function mutate(request: Request, remove: boolean) {
  await authorize(request, "manage:permissions", { mutation: true });
  const body = await jsonObject(request);
  await getDb().transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(74104, 1)`);
    const auth = await authorize(request, "manage:permissions", { mutation: true, passive: true });
    if (request.headers.get("If-Match") !== auth.policyRevision) throw new AccessError(409, "revision_conflict", "Permissions changed. Reload before editing again.");
    let summary: string;
    let target: string | null = null;
    let detail: string | null = null;
    if (remove) {
      if (body.reset === true && body.confirm === "reset-permissions") {
        await tx.delete(permissionOverrides);
        summary = "Reset permission overrides to rank defaults";
      } else {
        if (typeof body.id !== "string" || body.id.length > 128) throw new AccessError(400, "invalid_input", "Provide an override ID.");
        const existing = auth.overrides.find((o) => o.id === body.id);
        if (!existing) throw new AccessError(404, "not_found", "Override not found.");
        await tx.delete(permissionOverrides).where(and(eq(permissionOverrides.scope, existing.scope), eq(permissionOverrides.target, existing.target), inArray(permissionOverrides.permission, permissionGroup(existing.permission))));
        target = existing.target;
        summary = `Removed ${existing.scope} override for ${existing.permission}`;
      }
    } else {
      const { scope, target: targetId, permission, effect, note } = body;
      if ((scope !== "rank" && scope !== "user") || typeof targetId !== "string" || !targetId || targetId.length > 128 || !isPermission(permission) || (effect !== "allow" && effect !== "deny") || (note !== undefined && note !== null && (typeof note !== "string" || note.length > 1000))) throw new AccessError(400, "invalid_input", "Invalid permission override.");
      if (OWNER_ONLY.includes(permission)) throw new AccessError(400, "owner_only", "Owner-only authority cannot be delegated or revoked.");
      let rank;
      if (scope === "rank") {
        if (!isRole(targetId) || targetId === "owner") throw new AccessError(400, "invalid_input", "Choose a non-Owner rank.");
        rank = targetId;
      } else {
        const [account] = await tx.select({ rank: staffAccounts.rank, status: staffAccounts.status, pending: staffAccounts.mustChangePassword }).from(staffAccounts).where(eq(staffAccounts.id, targetId));
        if (!account) throw new AccessError(404, "not_found", "Account not found.");
        rank = account.rank;
        if (effect === "allow" && (account.status !== "active" || account.pending)) throw new AccessError(403,"forbidden","Choose an active member who has completed first login.");
        if (account.rank === "owner") throw new AccessError(400, "owner_only", "Owner authority cannot be overridden.");
      }
      if (!isRole(rank)) throw new AccessError(400, "invalid_input", "Unknown rank.");
      const reason = assignmentRestriction(rank, scope, permission, effect);
      if (reason) throw new AccessError(403, "forbidden", reason);
      if (scope === 'rank' && permission === TERMINATION) await tx.delete(permissionOverrides).where(and(eq(permissionOverrides.scope, 'user'), eq(permissionOverrides.permission, TERMINATION)));
      await tx.delete(permissionOverrides).where(and(eq(permissionOverrides.scope, scope), eq(permissionOverrides.target, targetId), inArray(permissionOverrides.permission, permissionGroup(permission))));
      await tx.insert(permissionOverrides).values({ id: randomUUID(), scope, target: targetId, permission, effect, permissionGrantedAt: effect === "allow" ? new Date() : null, note: typeof note === "string" ? note.trim() || null : null, updatedBy: auth.actor.id, updatedAt: new Date() });
      target = targetId;
      detail = typeof note === "string" ? note : null;
      summary = `${effect === "allow" ? "Granted" : "Denied"} ${permission} for ${scope} ${targetId}`;
    }
    await tx.insert(auditLogs).values({ id: randomUUID(), actorId: auth.actor.id, actorName: auth.actor.displayName, action: "permission.override_changed", targetType: "permission", targetId: target, severity: "critical", summary, detail });
  });
  const auth = await authorize(request, "manage:permissions", { passive: true });
  return NextResponse.json({ overrides: auth.overrides, revision: auth.policyRevision });
}
export const PUT = protectedEndpoint((request) => mutate(request, false));
export const DELETE = protectedEndpoint((request) => mutate(request, true));
