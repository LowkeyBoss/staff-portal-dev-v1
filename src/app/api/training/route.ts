import { and, eq, inArray } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffAccounts, trainingProgress } from "@/db/schema";
import { ALL_MODULES } from "@/data/training";
import type { TrainingStatus } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, audit, newId, requireAnyPermission, requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

const STATUSES: TrainingStatus[] = ["not_started", "in_progress", "completed"];

function mapRow(row: typeof trainingProgress.$inferSelect) {
  return {
    id: row.id, staffId: row.staffId, moduleId: row.moduleId, status: row.status as TrainingStatus,
    score: row.score === null ? null : Number(row.score), assignedBy: row.assignedBy ?? null,
    startedAt: row.startedAt?.toISOString() ?? null, completedAt: row.completedAt?.toISOString() ?? null,
    dueDate: row.dueAt ? row.dueAt.toISOString().slice(0, 10) : null,
  };
}

/** GET /api/training — module progress for yourself, or anyone with view:team_standings. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:training");
  const staffId = new URL(request.url).searchParams.get("staffId");
  if (staffId && staffId !== auth.actor.id && !auth.permissions.includes("view:team_standings")) {
    throw new AccessError(403, "forbidden", "You can only view your own training progress.");
  }
  const rows = await getDb().select().from(trainingProgress)
    .where(staffId ? eq(trainingProgress.staffId, staffId.slice(0, 64)) : inArray(trainingProgress.staffId, [auth.actor.id]))
    .limit(1000);
  return NextResponse.json({ progress: rows.map(mapRow) });
});

/**
 * POST /api/training — start | complete (self) | assign (manage:training).
 * Module ids must exist in the published curriculum; scores are 0-100.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:training");
  const body = await jsonObject(request);
  const action = body.action;
  const moduleId = typeof body.moduleId === "string" ? body.moduleId : "";
  const curriculumModule = ALL_MODULES.find((m) => m.id === moduleId);
  if (!curriculumModule) throw new AccessError(400, "invalid_input", "Unknown training module.");

  if (action === "start" || action === "complete") {
    const staffId = auth.actor.id;
    const now = new Date();
    const [existing] = await getDb().select().from(trainingProgress).where(and(eq(trainingProgress.staffId, staffId), eq(trainingProgress.moduleId, moduleId))).limit(1);
    let score: number | null = null;
    if (action === "complete") {
      if (body.score === null || body.score === undefined) {
        score = null;
      } else if (typeof body.score === "number" && Number.isFinite(body.score)) {
        score = Math.min(100, Math.max(0, Math.round(body.score)));
      } else {
        throw new AccessError(400, "invalid_input", "Score must be a number between 0 and 100.");
      }
    }
    const values = {
      status: (action === "complete" ? "completed" : "in_progress") as string,
      startedAt: existing?.startedAt ?? now,
      completedAt: action === "complete" ? now : null,
      score: action === "complete" ? (score === null ? null : String(score)) : existing?.score ?? null,
    };
    if (existing) {
      await getDb().update(trainingProgress).set(values).where(eq(trainingProgress.id, existing.id));
    } else {
      await getDb().insert(trainingProgress).values({ id: newId(), staffId, moduleId, ...values });
    }
    await audit(auth, `training.${action === "complete" ? "completed" : "started"}`, `${action === "complete" ? "Completed" : "Started"} training module ${curriculumModule!.title}`, { id: staffId, displayName: "self" });
    const [row] = await getDb().select().from(trainingProgress).where(and(eq(trainingProgress.staffId, staffId), eq(trainingProgress.moduleId, moduleId))).limit(1);
    return NextResponse.json({ progress: row ? mapRow(row) : null });
  }

  if (action === "assign") {
    // Deliverable-7 alignment: team:assign_training (team-level grant) may also
    // assign curriculum, with the same rank ceiling as manage:training.
    requireAnyPermission(auth, "manage:training", "team:assign_training");
    const staffId = typeof body.staffId === "string" ? body.staffId : "";
    const [target] = staffId ? await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1) : [];
    if (!target) throw new AccessError(404, "not_found", "Staff member not found.");
    assertCeiling(auth, target, "assign training to");
    let dueAt: Date | null = null;
    if (body.dueDate !== undefined && body.dueDate !== null) {
      if (typeof body.dueDate !== "string") throw new AccessError(400, "invalid_input", "Invalid due date.");
      dueAt = new Date(body.dueDate);
      if (Number.isNaN(dueAt.getTime())) throw new AccessError(400, "invalid_input", "Invalid due date.");
    }
    const [existing] = await getDb().select().from(trainingProgress).where(and(eq(trainingProgress.staffId, target.id), eq(trainingProgress.moduleId, moduleId))).limit(1);
    if (existing) {
      // Reassignment resets a completed module (documented behavior).
      await getDb().update(trainingProgress).set({ status: "in_progress", completedAt: null, score: null, assignedBy: auth.actor.id, dueAt }).where(eq(trainingProgress.id, existing.id));
    } else {
      await getDb().insert(trainingProgress).values({ id: newId(), staffId: target.id, moduleId, status: "in_progress", assignedBy: auth.actor.id, dueAt, startedAt: new Date() });
    }
    await audit(auth, "training.assigned", `Assigned training module ${curriculumModule!.title} to ${target.displayName}`, { id: target.id, displayName: target.displayName });
    const [row] = await getDb().select().from(trainingProgress).where(and(eq(trainingProgress.staffId, target.id), eq(trainingProgress.moduleId, moduleId))).limit(1);
    return NextResponse.json({ progress: row ? mapRow(row) : null });
  }

  throw new AccessError(400, "invalid_input", "Unknown training action.");
});
