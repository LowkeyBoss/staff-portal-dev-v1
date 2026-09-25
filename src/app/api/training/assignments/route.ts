import { NextResponse } from "next/server";
import { inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { staffAccounts, standingRecords } from "@/db/schema";
import type { Permission } from "@/lib/permissions";
import type { StaffMember } from "@/lib/types";
import { toStaffMember } from "@/server/staff";
import { AccessError, authorize, jsonObject, protectedEndpoint, type Authorization } from "@/server/authorization";
import { assertCeiling, audit, loadAccount, requireAnyPermission, requirePermission } from "@/server/staff-service";
import { assignmentLog, assignTraining, completions, listAssignments, memberOverview, unassignTraining } from "@/server/training-service";

export const dynamic = "force-dynamic";

const READ_PERMISSIONS: Permission[] = ["view:team_training", "view:training_builder", "assign:training", "manage:training"];

/** Explicit permission plus the non-delegable rank ceiling on every read. */
async function mayReadMember(auth: Authorization, staffId: string): Promise<void> {
  if (staffId === auth.actor.id) return;
  requireAnyPermission(auth, ...READ_PERMISSIONS);
  const target = await loadAccount(staffId);
  assertCeiling(auth, target, "read training for");
}

/** Directory projection so log rows carry real staff, never placeholders. */
async function directoryFor(ids: string[]): Promise<Map<string, StaffMember>> {
  const unique = [...new Set(ids)].filter(Boolean);
  if (unique.length === 0) return new Map();
  const db = getDb();
  const [accounts, standing] = await Promise.all([
    db.select().from(staffAccounts).where(inArray(staffAccounts.id, unique)),
    db.select().from(standingRecords).where(inArray(standingRecords.staffId, unique)),
  ]);
  const map = new Map<string, StaffMember>();
  for (const account of accounts) {
    map.set(account.id, toStaffMember(account, {
      self: false,
      sensitive: false,
      standingHistory: standing.filter((row) => row.staffId === account.id).slice(0, 12).map((row) => ({ date: row.createdAt.toISOString(), score: null })),
    }));
  }
  return map;
}

/**
 * GET /api/training/assignments
 *   default        — assignment rows (view:team_training or assignment grants)
 *   ?view=log      — the same rows hydrated for the team log dashboard
 *   ?view=completions — completed-training history
 *   ?view=member&staffId=… — the per-member overview (completed/required/assigned/locked)
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:training", { passive: true });
  const params = new URL(request.url).searchParams;
  const staffId = params.get("staffId")?.slice(0, 64) ?? null;
  const status = params.get("status");
  const trackId = params.get("trackId")?.slice(0, 64) ?? null;
  const view = params.get("view");

  if (view === "member") {
    if (!staffId) throw new AccessError(400, "invalid_input", "Provide a staff id.");
    await mayReadMember(auth, staffId);
    return NextResponse.json({ overview: await memberOverview(staffId) });
  }
  if (view === "completions") {
    if (staffId) await mayReadMember(auth, staffId);
    else requireAnyPermission(auth, "view:team_training", "view:training_builder", "view:team_standings");
    return NextResponse.json({ completions: await completions(staffId ? { staffId } : {}) });
  }
  if (view === "log") {
    if (staffId) await mayReadMember(auth, staffId);
    else requireAnyPermission(auth, ...READ_PERMISSIONS);
    const rows = await listAssignments({ staffId: staffId ?? undefined, status: status ?? undefined });
    const directory = await directoryFor([...rows.map((row) => row.staffId), ...rows.map((row) => row.assignedBy)]);
    return NextResponse.json({ log: await assignmentLog({ staffId: staffId ?? undefined, status: status ?? undefined }, directory) });
  }

  if (staffId) await mayReadMember(auth, staffId);
  else requireAnyPermission(auth, ...READ_PERMISSIONS);
  return NextResponse.json({ assignments: await listAssignments({ staffId: staffId ?? undefined, status: status ?? undefined, trackId: trackId ?? undefined }) });
});

/**
 * POST /api/training/assignments — assign | unassign.
 *
 * Rank progression is enforced inside the service against database state: a
 * request that skips the UI picker is refused exactly the same way.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const action = body.action;

  if (action === "assign") {
    requireAnyPermission(auth, "assign:training", "manage:training", "team:assign_training");
    const target = await loadAccount(body.staffId);
    assertCeiling(auth, target, "assign training to");
    const moduleIds = Array.isArray(body.moduleIds) ? body.moduleIds.filter((id): id is string => typeof id === "string").slice(0, 100) : [];
    if (typeof body.trackId !== "string") throw new AccessError(400, "invalid_input", "Pick a training track.");
    if (moduleIds.length === 0) throw new AccessError(400, "invalid_input", "Select at least one module to assign.");
    const dueDate = typeof body.dueDate === "string" && body.dueDate ? body.dueDate : null;
    const note = typeof body.note === "string" && body.note.trim() ? body.note.trim().slice(0, 400) : null;
    const assignments = await assignTraining(auth, { staffId: target.id, trackId: body.trackId.slice(0, 64), moduleIds, dueDate, note });
    await audit(auth, "training.assigned", `Assigned ${moduleIds.length} training module(s) to ${target.displayName}`, { id: target.id, displayName: target.displayName });
    return NextResponse.json({ assignments });
  }

  if (action === "unassign") {
    requireAnyPermission(auth, "unassign:training", "manage:training");
    if (typeof body.assignmentId !== "string") throw new AccessError(400, "invalid_input", "Provide an assignment id.");
    const reason = typeof body.reason === "string" ? body.reason : "";
    if (reason.trim().length < 4) throw new AccessError(400, "invalid_input", "Give a short reason for removing this assignment.");
    const assignments = await listAssignments({});
    const assignment = assignments.find((candidate) => candidate.id === body.assignmentId);
    if (!assignment) throw new AccessError(404, "not_found", "Assignment not found.");
    const target = await loadAccount(assignment.staffId);
    assertCeiling(auth, target, "unassign training from");
    await unassignTraining(auth, assignment.id, reason);
    await audit(auth, "training.unassigned", `Removed a training assignment from ${target.displayName}`, { id: target.id, displayName: target.displayName }, reason.trim(), "warning");
    return NextResponse.json({ ok: true });
  }

  throw new AccessError(400, "invalid_input", "Unknown training action.");
});
