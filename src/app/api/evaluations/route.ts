import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { evaluationTemplates, evaluations, staffAccounts } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { assertCeiling, audit, DEFAULT_CRITERIA, newId, overallFromCriterionScores, requirePermission } from "@/server/staff-service";

export const dynamic = "force-dynamic";

function mapEvaluation(row: typeof evaluations.$inferSelect, criteria: Array<{ key: string; label: string; max: number }>) {
  const scores = (row.scores ?? {}) as Record<string, number>;
  return {
    id: row.id,
    staffId: row.staffId,
    evaluatorId: row.evaluatorId ?? "",
    evaluationDate: (row.completedAt ?? row.createdAt).toISOString(),
    period: row.period,
    status: row.status as "scheduled" | "completed" | "cancelled",
    // Standing is deliberately NOT derived from the score: the two systems are independent.
    standing: null,
    scores,
    overallScore: row.overallScore === null ? 0 : Number(row.overallScore),
    strengths: (row.strengths ?? []) as string[],
    improvements: (row.improvements ?? []) as string[],
    notes: row.feedback ?? "",
    acknowledged: !!row.acknowledgedAt,
    acknowledgedAt: row.acknowledgedAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    nextEvaluationDate: row.dueAt ? row.dueAt.toISOString().slice(0, 10) : "",
    criteria,
  };
}

/** GET /api/evaluations — evaluations for a member, or every evaluation with view:team_evaluations. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:evaluations");
  const staffId = new URL(request.url).searchParams.get("staffId");
  const db = getDb();
  if (staffId && staffId !== auth.actor.id && !auth.permissions.includes("view:team_evaluations")) {
    throw new AccessError(403, "forbidden", "You can only view your own evaluations.");
  }
  const rows = await db.select().from(evaluations)
    .where(staffId ? eq(evaluations.staffId, staffId.slice(0, 64)) : undefined)
    .orderBy(desc(evaluations.createdAt)).limit(500);
  const templates = await db.select().from(evaluationTemplates);
  const byTemplate = new Map(templates.map((t) => [t.id, (t.criteria ?? DEFAULT_CRITERIA) as Array<{ key: string; label: string; max: number }>]));
  return NextResponse.json({ evaluations: rows.map((row) => mapEvaluation(row, (row.templateId ? byTemplate.get(row.templateId) : undefined) ?? [...DEFAULT_CRITERIA])) });
});

/**
 * POST /api/evaluations — template | assign | complete | acknowledge | cancel.
 * Hard rule: completing an evaluation writes scores and feedback only. It never
 * changes standing; standing changes happen solely through /api/staff/administration.
 */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  const body = await jsonObject(request);
  const action = body.action;

  if (action === "template") {
    requirePermission(auth, "manage:evaluations");
    const title = typeof body.title === "string" ? body.title.trim().slice(0, 120) : "";
    if (!title) throw new AccessError(400, "invalid_input", "Provide a template title.");
    const criteria = normalizeCriteria(body.criteria);
    const [row] = await getDb().insert(evaluationTemplates).values({ id: newId(), title, description: typeof body.description === "string" ? body.description.trim().slice(0, 500) : "", criteria, createdBy: auth.actor.id }).returning();
    await audit(auth, "evaluation.template_created", `Created evaluation template "${title}"`, null, null);
    return NextResponse.json({ template: row });
  }

  if (action === "assign") {
    requirePermission(auth, "manage:evaluations");
    const staffId = typeof body.staffId === "string" ? body.staffId : "";
    const evaluatorId = typeof body.evaluatorId === "string" && body.evaluatorId ? body.evaluatorId : auth.actor.id;
    const period = typeof body.period === "string" ? body.period.trim().slice(0, 120) : "";
    if (!staffId || !period) throw new AccessError(400, "invalid_input", "Provide a staff member and a review period.");
    const [target] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1);
    if (!target) throw new AccessError(404, "not_found", "Staff member not found.");
    assertCeiling(auth, target, "schedule an evaluation for");
    const dueAt = typeof body.dueAt === "string" && !Number.isNaN(new Date(body.dueAt).getTime()) ? new Date(body.dueAt) : null;
    const templateId = typeof body.templateId === "string" ? body.templateId : null;
    const [row] = await getDb().insert(evaluations).values({ id: newId(), staffId, evaluatorId, templateId, period, status: "scheduled", dueAt, scheduledFor: new Date(), createdBy: auth.actor.id }).returning();
    await audit(auth, "evaluation.scheduled", `Scheduled ${period} evaluation for ${target.displayName}`, { id: target.id, displayName: target.displayName });
    return NextResponse.json({ evaluation: mapEvaluation(row, [...DEFAULT_CRITERIA]) });
  }

  if (action === "complete") {
    const evaluationId = typeof body.evaluationId === "string" ? body.evaluationId : "";
    const [row] = evaluationId ? await getDb().select().from(evaluations).where(eq(evaluations.id, evaluationId)).limit(1) : [];
    if (!row) throw new AccessError(404, "not_found", "Evaluation not found.");
    if (row.status !== "scheduled") throw new AccessError(400, "invalid_input", "Only scheduled evaluations can be completed.");
    const isReviewer = row.evaluatorId === auth.actor.id;
    if (!isReviewer) {
      requirePermission(auth, "manage:evaluations");
      const [target] = await getDb().select().from(staffAccounts).where(eq(staffAccounts.id, row.staffId)).limit(1);
      if (target) assertCeiling(auth, target, "complete an evaluation for");
    }
    const criteria = row.templateId
      ? ((await getDb().select().from(evaluationTemplates).where(eq(evaluationTemplates.id, row.templateId)).limit(1))[0]?.criteria ?? DEFAULT_CRITERIA) as Array<{ key: string; label: string; max: number }>
      : [...DEFAULT_CRITERIA];
    const rawScores = (body.scores ?? {}) as Record<string, unknown>;
    const scores: Record<string, number> = {};
    for (const criterion of criteria) {
      const value = rawScores[criterion.key];
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > criterion.max) {
        throw new AccessError(400, "invalid_input", `Score for ${criterion.label} must be between 0 and ${criterion.max}.`);
      }
      scores[criterion.key] = value;
    }
    const overallScore = overallFromCriterionScores(scores, criteria);
    const feedback = typeof body.feedback === "string" ? body.feedback.trim().slice(0, 4000) : "";
    const strengths = stringList(body.strengths, 8, 200);
    const improvements = stringList(body.improvements, 8, 200);
    const [updated] = await getDb().update(evaluations).set({ status: "completed", completedAt: new Date(), scores, overallScore: String(overallScore), feedback, strengths, improvements }).where(eq(evaluations.id, row.id)).returning();
    await audit(auth, "evaluation.completed", `Completed ${row.period} evaluation for staff ${row.staffId} (overall ${overallScore}/10)`, { id: row.staffId, displayName: `staff ${row.staffId}` });
    return NextResponse.json({ evaluation: mapEvaluation(updated!, criteria), standingUnchanged: true });
  }

  if (action === "acknowledge") {
    const evaluationId = typeof body.evaluationId === "string" ? body.evaluationId : "";
    const [row] = evaluationId ? await getDb().select().from(evaluations).where(eq(evaluations.id, evaluationId)).limit(1) : [];
    if (!row) throw new AccessError(404, "not_found", "Evaluation not found.");
    if (row.staffId !== auth.actor.id) requirePermission(auth, "manage:evaluations");
    if (row.status !== "completed" || row.acknowledgedAt) throw new AccessError(400, "invalid_input", "Only completed, unacknowledged evaluations can be acknowledged.");
    const [updated] = await getDb().update(evaluations).set({ acknowledgedAt: new Date() }).where(eq(evaluations.id, row.id)).returning();
    await audit(auth, "evaluation.acknowledged", `Acknowledged evaluation ${row.period}`, { id: row.staffId, displayName: `staff ${row.staffId}` });
    return NextResponse.json({ evaluation: mapEvaluation(updated!, [...DEFAULT_CRITERIA]) });
  }

  if (action === "cancel") {
    requirePermission(auth, "manage:evaluations");
    const evaluationId = typeof body.evaluationId === "string" ? body.evaluationId : "";
    const [row] = evaluationId ? await getDb().select().from(evaluations).where(eq(evaluations.id, evaluationId)).limit(1) : [];
    if (!row) throw new AccessError(404, "not_found", "Evaluation not found.");
    if (row.status !== "scheduled") throw new AccessError(400, "invalid_input", "Only scheduled evaluations can be cancelled.");
    await getDb().update(evaluations).set({ status: "cancelled" }).where(eq(evaluations.id, row.id));
    await audit(auth, "evaluation.cancelled", `Cancelled ${row.period} evaluation for staff ${row.staffId}`, { id: row.staffId, displayName: `staff ${row.staffId}` });
    return NextResponse.json({ ok: true });
  }

  throw new AccessError(400, "invalid_input", "Unknown evaluation action.");
});

function stringList(value: unknown, maxItems: number, maxLength: number): string[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new AccessError(400, "invalid_input", "Expected a list of short strings.");
  return value.slice(0, maxItems).map((item) => (typeof item === "string" ? item.trim().slice(0, maxLength) : "")).filter(Boolean);
}

function normalizeCriteria(value: unknown): Array<{ key: string; label: string; max: number }> {
  if (value === undefined || value === null) return [...DEFAULT_CRITERIA];
  if (!Array.isArray(value) || value.length < 3 || value.length > 12) throw new AccessError(400, "invalid_input", "Templates need between 3 and 12 criteria.");
  const seen = new Set<string>();
  return value.map((item) => {
    if (!item || typeof item !== "object") throw new AccessError(400, "invalid_input", "Invalid criterion.");
    const { key, label, max } = item as Record<string, unknown>;
    if (typeof key !== "string" || !/^[a-z][a-z0-9_]{0,31}$/.test(key) || seen.has(key)) throw new AccessError(400, "invalid_input", "Criterion keys must be unique lowercase identifiers.");
    seen.add(key);
    const labelOk = typeof label === "string" && label.trim().length > 0 && label.trim().length <= 60;
    if (!labelOk || typeof max !== "number" || !Number.isFinite(max) || max < 1 || max > 100) throw new AccessError(400, "invalid_input", "Each criterion needs a label (60 chars) and a max between 1 and 100.");
    return { key, label: label.trim(), max: Math.round(max) };
  });
}
