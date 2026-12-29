import { and, eq, isNull } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { authSessions, staffAccounts } from "@/db/schema";
import { STANDING_ORDER, assignableRoles, isRole } from "@/lib/permissions";
import type { Role, Standing } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, audit, insertStandingRecord, loadAccount, recordHistory, requirePermission } from "@/server/staff-service";
import { toStaffMember } from "@/server/staff";

export const dynamic = "force-dynamic";

/**
 * PATCH /api/staff/administration — explicit staff administration actions.
 *  - role: manage:staff + assignable rank + ceiling (audited, history written)
 *  - standing: manage:standing + ceiling; the ONLY path that changes standing
 *  - remove: manage:staff + ceiling; terminates the account and closes access
 * Token versions are NOT rotated for role/standing changes: live permission
 * revalidation already applies new policy without forcing sign-out.
 */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const action = body.action;
  if (action === "role") {
    requirePermission(auth, "manage:staff");
    const target = await loadAccount(body.staffId);
    assertCeiling(auth, target, "change the rank of");
    if (typeof body.role !== "string" || !isRole(body.role)) throw new AccessError(400, "invalid_input", "Choose a valid rank.");
    if (!assignableRoles(auth.actor.rank as Role).includes(body.role as Role)) throw new AccessError(400, "invalid_input", "That rank cannot be assigned here.");
    if (body.role === target.rank) throw new AccessError(400, "invalid_input", "The member already holds that rank.");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx.update(staffAccounts).set({ rank: body.role as string, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id)).returning();
      const type = roleIndex(body.role as string) > roleIndex(target.rank) ? "promotion" : "demotion";
      await recordHistory(tx, target.id, type, target.rank, body.role as string, note || `Rank changed to ${String(body.role).replace("_", " ")}.`, auth.actor.id);
      return row!;
    });
    await audit(auth, "staff.role_changed", `Changed ${target.displayName} from ${target.rank.replace("_", " ")} to ${String(body.role).replace("_", " ")}`, target, note || null, "warning");
    return NextResponse.json({ staff: toStaffMember(updated, { sensitive: auth.permissions.includes("view:sensitive_info") }) });
  }

  if (action === "standing") {
    requirePermission(auth, "manage:standing");
    const target = await loadAccount(body.staffId);
    assertCeiling(auth, target, "set the standing of");
    if (typeof body.standing !== "string" || !STANDING_ORDER.includes(body.standing as Standing)) throw new AccessError(400, "invalid_input", "Choose a valid standing.");
    const reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
    if (!reason) throw new AccessError(400, "invalid_input", "A reason is required for a standing decision.");
    const notes = typeof body.notes === "string" ? body.notes.trim().slice(0, 2000) : "";
    const score = body.score === null || body.score === undefined ? null : typeof body.score === "number" && Number.isFinite(body.score) ? Math.min(10, Math.max(0, Math.round(body.score * 10) / 10)) : undefined;
    if (score === undefined) throw new AccessError(400, "invalid_input", "Invalid reference score.");
    let reviewAt: Date | null = null;
    if (body.reviewAt !== undefined && body.reviewAt !== null) {
      if (typeof body.reviewAt !== "string") throw new AccessError(400, "invalid_input", "Invalid review date.");
      reviewAt = new Date(body.reviewAt);
      if (Number.isNaN(reviewAt.getTime())) throw new AccessError(400, "invalid_input", "Invalid review date.");
    }
    const updated = await getDb().transaction(async (tx) => {
      await insertStandingRecord(tx, target.id, body.standing as Standing, reason, notes, auth.actor.id, reviewAt);
      const [row] = await tx.update(staffAccounts).set({ standing: body.standing as string, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id)).returning();
      await recordHistory(tx, target.id, "standing_change", target.standing, body.standing as string, `Standing set to ${String(body.standing).replace("_", " ")}. ${reason}`, auth.actor.id);
      return row!;
    });
    await audit(auth, "staff.standing_changed", `Set standing of ${target.displayName} to ${String(body.standing).replace("_", " ")}`, target, reason, "warning");
    return NextResponse.json({ staff: toStaffMember(updated, { sensitive: auth.permissions.includes("view:sensitive_info") }) });
  }

  if (action === "remove") {
    if(auth.impersonating) throw new AccessError(403,"forbidden","Termination is unavailable during impersonation.");
    requirePermission(auth, "manage:staff_termination");
    requirePermission(auth, "manage:staff");
    const target = await loadAccount(body.staffId);
    if (target.rank === "owner") throw new AccessError(403,"forbidden","The Owner cannot be terminated.");
    assertCeiling(auth, target, "remove");
    if (target.id === auth.actor.id) throw new AccessError(400, "invalid_input", "You can't remove your own account.");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    await getDb().transaction(async (tx) => {
      await tx.update(staffAccounts).set({ status: "terminated", statusReason: note || "Removed from the staff team.", statusSince: new Date().toISOString(), staffUntil: new Date(), tokenVersion: target.tokenVersion + 1, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id));
      await tx.update(authSessions).set({ revokedAt: new Date() }).where(and(eq(authSessions.userId, target.id), isNull(authSessions.revokedAt)));
      await recordHistory(tx, target.id, "removed", target.rank, null, note || "Removed from the staff team.", auth.actor.id);
    });
    await audit(auth, "staff.removed", `Removed ${target.displayName} from the staff team`, target, note || null, "critical");
    return NextResponse.json({ ok: true });
  }

  if (action === "return") {
    // Reactivate a former member under the same permanent identity.
    requirePermission(auth, "manage:staff");
    const target = await loadAccount(body.staffId);
    assertCeiling(auth, target, "reinstate");
    if (target.status !== "terminated") throw new AccessError(400, "invalid_input", "Only terminated accounts can be reinstated.");
    const rank = typeof body.role === "string" && isRole(body.role) && assignableRoles(auth.actor.rank as Role).includes(body.role as Role) ? body.role : target.rank;
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx.update(staffAccounts).set({ status: "active", statusReason: null, statusSince: null, rank, staffUntil: null, tokenVersion: target.tokenVersion + 1, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id)).returning();
      await recordHistory(tx, target.id, "return", target.rank, rank, note || "Reinstated to the staff team.", auth.actor.id);
      return row!;
    });
    await audit(auth, "staff.returned", `Reinstated ${target.displayName}${rank !== target.rank ? ` as ${String(rank).replace("_", " ")}` : ""}`, target, note || null, "warning");
    return NextResponse.json({ staff: toStaffMember(updated, { sensitive: auth.permissions.includes("view:sensitive_info") }) });
  }

  if (action === "leave") {
    // Presence status (away / on_leave / inactive) — manage:staff, within ceiling.
    requirePermission(auth, "manage:staff");
    const target = await loadAccount(body.staffId);
    assertCeiling(auth, target, "update the presence of");
    const status = body.status;
    if (typeof status !== "string" || !["active", "away", "on_leave", "inactive"].includes(status)) throw new AccessError(400, "invalid_input", "Invalid presence status.");
    const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";
    const updated = await getDb().transaction(async (tx) => {
      const [row] = await tx.update(staffAccounts).set({ status, statusReason: note || target.statusReason, updatedAt: new Date() }).where(eq(staffAccounts.id, target.id)).returning();
      await recordHistory(tx, target.id, status === "active" ? "return" : "leave", target.rank, target.rank, note || `Presence status set to ${String(status).replace("_", " ")}.`, auth.actor.id);
      return row!;
    });
    void updated;
    await audit(auth, "staff.status_changed", `Presence status of ${target.displayName} set to ${String(status).replace("_", " ")}`, target, note || null);
    return NextResponse.json({ ok: true });
  }

  throw new AccessError(400, "invalid_input", "Unknown administration action.");
});

function roleIndex(rank: string): number {
  const order: Role[] = ["junior_mod", "moderator", "senior_mod", "admin", "owner"];
  return order.indexOf(rank as Role);
}
