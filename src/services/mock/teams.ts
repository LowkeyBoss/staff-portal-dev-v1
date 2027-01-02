import type { Commendation, EvaluationSchedule, StaffWarning, Team } from "@/lib/types";
import { uid } from "@/lib/utils";
import type { TeamService } from "../types";
import { clone, commit, delay, getState, makeWarningMirror, nowIso, pushAudit, pushNotification, staffName } from "./store";
import { assertDemoStrictlyAbove, requireDemoPermission } from "./security";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
const isoDate = (d: Date) => d.toISOString().slice(0, 10);
const plusDays = (days: number) => new Date(Date.now() + days * 86_400_000);

export const mockTeamService: TeamService = {
  async list(includeArchived = false) {
    await delay(0.7);
    return clone(getState().teams.filter((t) => includeArchived || !t.archived));
  },

  async getById(id) {
    await delay(0.4);
    const t = getState().teams.find((x) => x.id === id);
    return t ? clone(t) : null;
  },

  async getForStaff(staffId) {
    await delay(0.4);
    const t = getState().teams.find((x) => !x.archived && (x.memberIds.includes(staffId) || x.mentorId === staffId));
    return t ? clone(t) : null;
  },

  async create(input, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.9);
    const state = getState();
    if (!input.name.trim()) throw new Error("Give the team a name.");
    const slug = slugify(input.slug || input.name);
    if (!slug) throw new Error("Give the team a slug (lowercase letters, numbers, dashes).");
    if (state.teams.some((t) => t.slug === slug)) throw new Error("A team with that slug already exists.");
    const team: Team = {
      id: uid("TM"),
      name: input.name.trim(),
      slug,
      description: input.description?.trim() ?? "",
      color: input.color ?? null,
      mentorId: input.mentorId ?? null,
      memberIds: [],
      createdAt: nowIso(),
      createdBy: actorId,
      archived: false,
      bulletins: [],
    };
    state.teams.push(team);
    if (team.mentorId) pushNotification(team.mentorId, "system", "You now lead a team", `You've been made the lead of ${team.name}.`, "/dashboard/teams");
    pushAudit({ actorId, action: "team.created", targetType: "staff", severity: "notice", summary: `Created team “${team.name}”`, detail: team.mentorId ? `lead: ${staffName(team.mentorId)}` : "no lead assigned" });
    commit();
    return clone(team);
  },

  async update(teamId, patch, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.6);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    if (patch.name !== undefined && !patch.name.trim()) throw new Error("Give the team a name.");
    if (patch.name !== undefined) team.name = patch.name.trim();
    if (patch.description !== undefined) team.description = patch.description.trim();
    if (patch.color !== undefined) team.color = patch.color;
    if (patch.mentorId !== undefined) {
      const wasNotified = team.mentorId;
      team.mentorId = patch.mentorId;
      if (patch.mentorId && patch.mentorId !== wasNotified) {
        pushNotification(patch.mentorId, "system", "You now lead a team", `You've been made the lead of ${team.name}.`, "/dashboard/mentorship");
        pushAudit({ actorId, action: "team.mentors_changed", targetType: "staff", targetId: teamId, severity: "notice", summary: `Set the lead of “${team.name}”`, detail: staffName(patch.mentorId) });
      }
    }
    pushAudit({ actorId, action: "team.updated", targetType: "staff", severity: "info", summary: `Updated team “${team.name}”`, detail: Object.keys(patch).join(", ") });
    commit();
    return clone(team);
  },

  async archive(teamId, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.5);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    team.archived = true;
    pushAudit({ actorId, action: "team.archived", targetType: "staff", severity: "warning", summary: `Archived team “${team.name}”` });
    commit();
  },

  async setMembers(teamId, memberIds, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.6);
    const state = getState();
    const team = state.teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    const added = memberIds.filter((m) => !team.memberIds.includes(m));
    const removed = team.memberIds.filter((m) => !memberIds.includes(m));
    // A member belongs to exactly one team — transfer removes them from the others.
    state.teams.forEach((t) => {
      if (t.id !== teamId) t.memberIds = t.memberIds.filter((m) => !memberIds.includes(m));
    });
    team.memberIds = memberIds;
    added.forEach((m) => {
      pushNotification(m, "system", "Team assignment", `You've been added to ${team.name}.`, "/dashboard/teams");
      void ensureSchedule(m, team.mentorId);
    });
    pushAudit({ actorId, action: "team.members_changed", targetType: "staff", targetId: teamId, severity: "notice", summary: `Updated members of “${team.name}”`, detail: `+${added.length} / -${removed.length}` });
    commit();
    return clone(team);
  },

  async postBulletin(teamId, input, authorId) {
    requireDemoPermission("team:post_bulletin");
    await delay(0.5);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    if (!input.title.trim()) throw new Error("Give the bulletin a title.");
    team.bulletins.unshift({ id: uid("BL"), authorId, title: input.title.trim(), body: input.body.trim(), createdAt: nowIso(), pinned: input.pinned });
    team.bulletins.sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
    pushAudit({ actorId: authorId, action: "team.updated", targetType: "staff", targetId: teamId, severity: "info", summary: `Posted bulletin “${input.title.trim()}” in “${team.name}”` });
    commit();
    return clone(team);
  },

  /* ---- commendations ---- */
  async listCommendations(staffId) {
    await delay(0.4);
    return clone(getState().commendations.filter((c) => !staffId || c.staffId === staffId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async commend(input, actorId) {
    requireDemoPermission("team:commend");
    // Commends are team-scoped: only strictly below you, target + reason recorded.
    assertDemoStrictlyAbove(input.staffId, "giving a commendation");
    if (input.message.trim().length < 4) throw new Error("Write at least a few words of recognition.");
    await delay(0.6);
    const c: Commendation = { id: uid("CM"), staffId: input.staffId, teamId: input.teamId ?? null, message: input.message.trim(), createdAt: nowIso(), createdBy: actorId };
    getState().commendations.unshift(c);
    pushNotification(input.staffId, "system", "You received a commendation", input.message.trim().slice(0, 140), "/dashboard/mentorship");
    pushAudit({ actorId, action: "warning.acknowledged", targetType: "staff", targetId: input.staffId, severity: "info", summary: `Commended ${staffName(input.staffId)}`, detail: input.message.trim().slice(0, 200) });
    commit();
    return clone(c);
  },

  /* ---- rolling evaluation cadences ---- */
  async listSchedules(filter = {}) {
    await delay(0.5);
    let rows = getState().schedules;
    if (filter.staffId) rows = rows.filter((r) => r.staffId === filter.staffId);
    return clone(rows).sort((a, b) => a.nextDueAt.localeCompare(b.nextDueAt));
  },

  async upsertSchedule(input, actorId) {
    requireDemoPermission("team:schedule_evaluation");
    await delay(0.5);
    const state = getState();
    const existing = state.schedules.find((s) => s.staffId === input.staffId);
    const cadenceDays = input.cadenceDays ?? existing?.cadenceDays ?? 90;
    if (cadenceDays < 7 || cadenceDays > 365) throw new Error("Cadence must be between 7 and 365 days.");
    const nextDueAt = input.nextDueAt === undefined || input.nextDueAt === null
      ? (existing?.nextDueAt ?? isoDate(plusDays(cadenceDays)))
      : input.nextDueAt.slice(0, 10);
    if (existing) {
      existing.cadenceDays = cadenceDays;
      existing.nextDueAt = nextDueAt;
      if (input.assigneeId !== undefined) existing.assigneeId = input.assigneeId;
      existing.updatedAt = nowIso();
      pushAudit({ actorId, action: "evaluation.scheduled", targetType: "evaluation", targetId: input.staffId, severity: "info", summary: `Updated evaluation cadence for ${staffName(input.staffId)}`, detail: `every ${cadenceDays}d · next ${nextDueAt}` });
      commit();
      return clone(existing);
    }
    const row: EvaluationSchedule = {
      id: uid("ES"),
      staffId: input.staffId,
      cadenceDays,
      nextDueAt,
      lastCompletedAt: null,
      assigneeId: input.assigneeId ?? null,
      createdAt: nowIso(),
      updatedAt: nowIso(),
    };
    state.schedules.push(row);
    pushAudit({ actorId, action: "evaluation.scheduled", targetType: "evaluation", targetId: input.staffId, severity: "notice", summary: `Scheduled evaluations for ${staffName(input.staffId)}`, detail: `every ${cadenceDays}d · next ${nextDueAt}` });
    commit();
    return clone(row);
  },

  async updateSchedule(id, patch, actorId) {
    requireDemoPermission("team:schedule_evaluation");
    await delay(0.5);
    const row = getState().schedules.find((s) => s.id === id);
    if (!row) throw new Error("Evaluation cadence not found.");
    if (patch.cadenceDays !== undefined) {
      if (patch.cadenceDays < 7 || patch.cadenceDays > 365) throw new Error("Cadence must be between 7 and 365 days.");
      row.cadenceDays = patch.cadenceDays;
    }
    if (patch.nextDueAt !== undefined) row.nextDueAt = patch.nextDueAt.slice(0, 10);
    if (patch.assigneeId !== undefined) row.assigneeId = patch.assigneeId;
    row.updatedAt = nowIso();
    if (patch.nextDueAt !== undefined) {
      pushNotification(row.staffId, "evaluation_reminder", "Evaluation rescheduled", `Your next evaluation is due ${new Date(`${row.nextDueAt}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.`, "/dashboard/evaluations");
    }
    pushAudit({ actorId, action: "evaluation.scheduled", targetType: "evaluation", targetId: row.staffId, severity: "info", summary: `Updated evaluation cadence for ${staffName(row.staffId)}`, detail: Object.keys(patch).join(", ") });
    commit();
    return clone(row);
  },
};

/** Creates a default cadence row for a member who just joined a team. */
async function ensureSchedule(staffId: string, assigneeId: string | null): Promise<void> {
  const state = getState();
  const existing = state.schedules.find((s) => s.staffId === staffId);
  if (existing) {
    if (assigneeId) existing.assigneeId = assigneeId;
    return;
  }
  state.schedules.push({
    id: uid("ES"),
    staffId,
    cadenceDays: 90,
    nextDueAt: isoDate(plusDays(90)),
    lastCompletedAt: null,
    assigneeId,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  });
}

export type { EvaluationSchedule, Team };
