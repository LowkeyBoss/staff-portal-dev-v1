import type { Evaluation } from "@/lib/types";
import { STANDING_META, standingFromScore } from "@/lib/permissions";
import { uid } from "@/lib/utils";
import { overallFromScores } from "@/data/evaluations";
import type { EvaluationService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushHistory, pushNotification, staffName } from "./store";
import { assertDemoCeiling, demoActor, requireDemoPermission } from "./security";

const byDateDesc = (a: Evaluation, b: Evaluation) => (b.evaluationDate ?? "").localeCompare(a.evaluationDate ?? "");

export const mockEvaluationService: EvaluationService = {
  async listForStaff(staffId) {
    await delay();
    return clone(getState().evaluations.filter((e) => e.staffId === staffId)).sort(byDateDesc);
  },
  async listAll() {
    await delay();
    return clone(getState().evaluations).sort(byDateDesc);
  },
  async getById(id) {
    await delay(0.5);
    const e = getState().evaluations.find((x) => x.id === id);
    return e ? clone(e) : null;
  },
  async acknowledge(id) {
    await delay(0.6);
    const e = getState().evaluations.find((x) => x.id === id);
    if (!e) throw new Error("Evaluation not found.");
    // Own evaluation is self-service; acknowledging someone else's needs
    // manage:evaluations (mirrors production POST /api/evaluations ack).
    if (e.staffId !== demoActor().id) requireDemoPermission("manage:evaluations");
    e.acknowledged = true;
    e.updatedAt = nowIso();
    commit();
    return clone(e);
  },
  async schedule(input) {
    requireDemoPermission("manage:evaluations");
    assertDemoCeiling(input.staffId, "schedule an evaluation for");
    await delay();
    const staff = findStaff(input.staffId);
    if (!staff) throw new Error("Staff member not found.");
    const evaluation: Evaluation = {
      id: uid("EV"),
      staffId: input.staffId,
      evaluatorId: input.evaluatorId,
      evaluationDate: input.date,
      period: input.period,
      status: "scheduled",
      scores: { moderation: 0, communication: 0, teamwork: 0, activity: 0, judgment: 0 },
      overallScore: 0,
      standing: staff.standing ?? "satisfactory",
      strengths: [],
      improvements: [],
      notes: "",
      nextEvaluationDate: new Date(new Date(input.date).getTime() + 90 * 86_400_000).toISOString(),
      acknowledged: false,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    getState().evaluations.unshift(evaluation);
    getState().calendar.push({ id: uid("CE"), title: `Evaluation: ${staff.displayName}`, type: "evaluation", start: input.date, end: null, allDay: false, description: `${input.period} with ${staffName(input.evaluatorId)}.`, location: "DM", relatedStaffId: staff.id });
    pushNotification(staff.id, "evaluation_reminder", "Evaluation scheduled", `${staffName(input.evaluatorId)} scheduled your ${input.period}.`, "/dashboard/evaluations");
    commit();
    return clone(evaluation);
  },
  async complete(id, input) {
    await delay(1.2);
    const e = getState().evaluations.find((x) => x.id === id);
    if (!e) throw new Error("Evaluation not found.");
    // The assigned evaluator may complete their own; anyone else needs
    // manage:evaluations plus the rank ceiling (production complete rule).
    if (e.evaluatorId !== demoActor().id) {
      requireDemoPermission("manage:evaluations");
      assertDemoCeiling(e.staffId, "complete an evaluation for");
    }
    const staff = findStaff(e.staffId);
    if (!staff) throw new Error("Staff member not found.");
    const overall = overallFromScores(input.scores);
    const standing = standingFromScore(overall);
    Object.assign(e, { ...input, overallScore: overall, standing, status: "completed" as const, evaluationDate: nowIso(), acknowledged: false, updatedAt: nowIso(), nextEvaluationDate: new Date(Date.now() + 90 * 86_400_000).toISOString() });
    const previousStanding = staff.standing;
    staff.standing = standing;
    staff.standingScore = overall;
    staff.standingHistory = [...staff.standingHistory, { date: nowIso(), score: overall }];
    staff.updatedAt = nowIso();
    if (previousStanding !== standing) {
      pushHistory({ staffId: staff.id, actorId: e.evaluatorId, type: "standing_change", from: previousStanding, to: standing, note: `Standing updated following ${e.period} (${overall}/10).` });
    }
    pushActivity(staff.id, "evaluation", `${staff.displayName}'s evaluation was completed by ${staffName(e.evaluatorId)}`, "/dashboard/evaluations");
    pushNotification(staff.id, "evaluation", "New evaluation available", `${staffName(e.evaluatorId)} completed your ${e.period}: ${overall} overall (${STANDING_META[standing].label}).`, "/dashboard/evaluations");
    commit();
    return clone(e);
  },
};
