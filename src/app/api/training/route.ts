import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffAccounts, trainingProgress } from "@/db/schema";
import type { TrainingStatus } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, audit, requireAnyPermission, requirePermission } from "@/server/staff-service";
import { recordModuleProgress } from "@/server/training-service";

export const dynamic = "force-dynamic";

/**
 * Per-module progress: reading your own training, and starting/completing it.
 *
 * This route is the *member* surface. Assigning and unassigning live in
 * `/api/training/assignments` (rank progression + ceiling enforced there), and
 * the curriculum it validates against is the database catalog — the old
 * hard-coded module list is gone, so a module that was archived, unpublished or
 * deleted cannot be started or completed through this endpoint.
 *
 * `training_progress` stays the storage of record for per-module state, which is
 * what the member Training pages, the Teams board and the staff profile read.
 */

const READ_PERMISSIONS = ["view:team_training", "view:team_standings", "view:training_builder", "assign:training", "manage:training"] as const;

function mapRow(row: typeof trainingProgress.$inferSelect) {
  return {
    id: row.id, staffId: row.staffId, moduleId: row.moduleId, status: row.status as TrainingStatus,
    score: row.score === null ? null : Number(row.score), assignedBy: row.assignedBy ?? null,
    startedAt: row.startedAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null,
    dueDate: row.dueAt ? row.dueAt.toISOString().slice(0, 10) : null,
  };
}

/** GET /api/training — module progress for yourself, or for someone you outrank. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:training", { passive: true });
  const staffId = new URL(request.url).searchParams.get("staffId")?.slice(0, 64) ?? null;

  if (staffId && staffId !== auth.actor.id) {
    requireAnyPermission(auth, ...READ_PERMISSIONS);
    const [account] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1);
    if (!account) throw new AccessError(404, "not_found", "Staff member not found.");
    assertCeiling(auth, account, "read training for");
  }

  const rows = await getDb().select().from(trainingProgress)
    .where(inArray(trainingProgress.staffId, staffId ? [staffId] : [auth.actor.id]))
    .limit(1000);
  return NextResponse.json({ progress: rows.map(mapRow) });
});

/**
 * POST /api/training — `start` or `complete` a module for yourself.
 *
 * Validation (module exists, is published, and the member is allowed to take it)
 * happens in the service against catalog state, so a hand-crafted request is
 * refused exactly like the UI path.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:training");
  const body = await jsonObject(request);
  const action = body.action;
  if (action !== "start" && action !== "complete") {
    throw new AccessError(400, "invalid_input", "Unknown training action.");
  }
  const moduleId = typeof body.moduleId === "string" ? body.moduleId.slice(0, 64) : "";
  if (!moduleId) throw new AccessError(400, "invalid_input", "Provide a training module.");

  let score: number | null = null;
  if (action === "complete" && body.score !== null && body.score !== undefined) {
    if (typeof body.score !== "number" || !Number.isFinite(body.score)) {
      throw new AccessError(400, "invalid_input", "Score must be a number between 0 and 100.");
    }
    score = Math.min(100, Math.max(0, Math.round(body.score)));
  }

  // Self-service only: the member id is never taken from the request body, so
  // this endpoint cannot be used to write someone else's progress.
  const progress = await recordModuleProgress(auth, {
    staffId: auth.actor.id,
    moduleId,
    status: action === "complete" ? "completed" : "in_progress",
    score,
  });
  await audit(
    auth,
    action === "complete" ? "training.completed" : "training.started",
    `${action === "complete" ? "Completed" : "Started"} training module ${progress.moduleTitle}`,
    { id: auth.actor.id, displayName: auth.actor.displayName },
  );

  const [row] = await getDb().select().from(trainingProgress)
    .where(and(eq(trainingProgress.staffId, auth.actor.id), eq(trainingProgress.moduleId, moduleId))).limit(1);
  return NextResponse.json({ progress: row ? mapRow(row) : null });
});
