import type { Commendation, EvaluationSchedule, Quarter, StaffWarning, Team, TeamStats } from "@/lib/types";
import { average, round1, uid } from "@/lib/utils";
import type { TeamService } from "../types";
import { clone, commit, delay, findStaff, getState, makeWarningMirror, nowIso, pushAudit, pushNotification, quarterEnd, quarterOf, quarterStart, staffName } from "./store";
import { assertDemoStrictlyAbove, requireDemoPermission } from "./security";

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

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
    const t = getState().teams.find((x) => !x.archived && (x.memberIds.includes(staffId) || x.mentorIds.includes(staffId)));
    return t ? clone(t) : null;
  },

  async create(input, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.9);
    const state = getState();
    if (!input.name.trim()) throw new Error("Give the team a name.");
    if (state.teams.some((t) => t.slug === slugify(input.name))) throw new Error("A team with that name already exists.");
    const team: Team = {
      id: uid("TM"),
      name: input.name.trim(),
      slug: slugify(input.name),
      description: input.description?.trim() ?? "",
      focus: input.focus ?? "training",
      avatar: input.avatar ?? null,
      banner: input.banner ?? null,
      bannerPosition: input.bannerPosition ?? 50,
      color: input.color ?? "#a78bfa",
      mentorIds: input.mentorIds ?? [],
      memberIds: input.memberIds ?? [],
      createdAt: nowIso(),
      createdBy: actorId,
      archived: false,
      bulletins: [],
    };
    state.teams.push(team);
    (team.mentorIds ?? []).forEach((m) => pushNotification(m, "system", "You now lead a team", `You've been made a mentor of ${team.name}.`, "/dashboard/teams"));
    team.memberIds.forEach((m) => pushNotification(m, "system", "You joined a team", `You're now part of ${team.name}.`, "/dashboard/teams"));
    // Evaluation ownership follows the team's lead mentor, not a stored pairing.
    team.memberIds.forEach((m) => void ensureSchedules(m, team.mentorIds[0] ?? null));
    pushAudit({ actorId, action: "team.created", targetType: "staff", severity: "notice", summary: `Created team “${team.name}”`, detail: `${team.mentorIds.length} mentor(s), ${team.memberIds.length} member(s)` });
    commit();
    return clone(team);
  },

  async update(teamId, patch, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.6);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    Object.assign(team, patch);
    if (patch.name) team.slug = slugify(patch.name);
    pushAudit({ actorId, action: "team.updated", targetType: "staff", severity: "info", summary: `Updated team “${team.name}”`, detail: Object.keys(patch).join(", ") });
    commit();
    return clone(team);
  },

  async setArchived(teamId, archived, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.5);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    team.archived = archived;
    pushAudit({ actorId, action: "team.archived", targetType: "staff", severity: "warning", summary: `${archived ? "Archived" : "Restored"} team “${team.name}”` });
    commit();
    return clone(team);
  },

  async remove(teamId, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.6);
    const state = getState();
    const team = state.teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    state.teams = state.teams.filter((t) => t.id !== teamId);
    pushAudit({ actorId, action: "team.deleted", targetType: "staff", severity: "critical", summary: `Deleted team “${team.name}”` });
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
      void ensureSchedules(m, team.mentorIds[0] ?? null);
    });
    pushAudit({ actorId, action: "team.members_changed", targetType: "staff", targetId: teamId, severity: "notice", summary: `Updated members of “${team.name}”`, detail: `+${added.length} / -${removed.length}` });
    commit();
    return clone(team);
  },

  async setMentors(teamId, mentorIds, actorId) {
    requireDemoPermission("manage:teams");
    await delay(0.6);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    const added = mentorIds.filter((m) => !team.mentorIds.includes(m));
    team.mentorIds = mentorIds;
    // Existing evaluation slots follow the new lead mentor so a missed-quarter
    // warning is filed against the person now responsible for it.
    team.memberIds.forEach((m) => void ensureSchedules(m, mentorIds[0] ?? null));
    added.forEach((m) => pushNotification(m, "system", "You're now a mentor", `You lead ${team.name}. The Mentorship page is now available to you.`, "/dashboard/mentorship"));
    pushAudit({ actorId, action: "team.mentors_changed", targetType: "staff", targetId: teamId, severity: "notice", summary: `Set mentors for “${team.name}”`, detail: mentorIds.map(staffName).join(", ") });
    commit();
    return clone(team);
  },

  async postBulletin(teamId, body, authorId) {
    requireDemoPermission("team:post_bulletin");
    await delay(0.5);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    team.bulletins.unshift({ id: uid("BL"), authorId, body: body.trim(), createdAt: nowIso(), pinned: false });
    commit();
    return clone(team);
  },

  async removeBulletin(teamId, bulletinId) {
    requireDemoPermission("team:post_bulletin");
    await delay(0.3);
    const team = getState().teams.find((t) => t.id === teamId);
    if (!team) throw new Error("Team not found.");
    team.bulletins = team.bulletins.filter((b) => b.id !== bulletinId);
    commit();
    return clone(team);
  },

  async getStats() {
    await delay(0.8);
    const { teams, staff, trainingProgress } = getState();
    return teams
      .filter((t) => !t.archived)
      .map((t): TeamStats => {
        const members = staff.filter((s) => t.memberIds.includes(s.id));
        const reports = members.reduce((n, m) => n + m.statistics.reportsHandled, 0);
        const tickets = members.reduce((n, m) => n + m.statistics.ticketsHandled, 0);
        const moderations = members.reduce((n, m) => n + m.statistics.moderations, 0);
        const avgStanding = round1(average(members.map((m) => m.standingScore ?? 0)));
        const training = Math.round(average(members.map((m) => m.trainingProgress)) || 0);
        const activity = Math.round(average(members.map((m) => m.statistics.activityScore)) || 0);
        return {
          teamId: t.id,
          reports,
          tickets,
          moderations,
          avgStanding,
          trainingCompletion: training,
          activity,
          points: Math.round(reports * 2 + tickets * 1.5 + moderations + avgStanding * 40 + training * 3 + activity * 2),
        };
      })
      .sort((a, b) => b.points - a.points);
  },

  /* ---- commendations ---- */
  async listCommendations(staffId) {
    await delay(0.4);
    return clone(getState().commendations.filter((c) => !staffId || c.staffId === staffId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async commend(input, actorId) {
    requireDemoPermission("team:commend");
    // Commends are team-scoped: only strictly below you, target + reason recorded.
    assertDemoStrictlyAbove(input.staffId, `commending ${input.title}`);
    await delay(0.6);
    const c: Commendation = { id: uid("CM"), ...input, issuedBy: actorId, createdAt: nowIso() };
    getState().commendations.unshift(c);
    pushNotification(input.staffId, "system", "You received a commendation", input.title, "/dashboard/mentorship");
    pushAudit({ actorId, action: "warning.acknowledged", targetType: "staff", targetId: input.staffId, severity: "info", summary: `Commended ${staffName(input.staffId)}: ${input.title}` });
    commit();
    return clone(c);
  },

  /* ---- quarterly evaluation schedules ---- */
  async listSchedules(filter = {}) {
    await delay(0.5);
    let rows = getState().schedules;
    if (filter.staffId) rows = rows.filter((r) => r.staffId === filter.staffId);
    if (filter.mentorId) {
      // Query filter, not stored relationship: "the slots I own as a team mentor".
      const mine = new Set(getState().teams.filter((t) => t.mentorIds.includes(filter.mentorId!)).flatMap((t) => t.memberIds));
      rows = rows.filter((r) => r.mentorId === filter.mentorId || mine.has(r.staffId));
    }
    if (filter.publishedOnly) rows = rows.filter((r) => r.published);
    return clone(rows).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
  },

  async publishSchedule(id, actorId) {
    requireDemoPermission("team:publish_evaluation");
    await delay(0.5);
    const row = getState().schedules.find((s) => s.id === id);
    if (!row) throw new Error("Scheduled evaluation not found.");
    row.published = true;
    pushNotification(row.staffId, "evaluation_reminder", "Evaluation scheduled", `Your Q${row.quarter} ${row.year} evaluation is booked with ${staffName(actorId)}.`, "/dashboard/evaluations");
    pushAudit({ actorId, action: "evaluation.scheduled", targetType: "evaluation", targetId: row.staffId, severity: "notice", summary: `Published Q${row.quarter} evaluation for ${staffName(row.staffId)}` });
    commit();
    return clone(row);
  },

  /** The date may only move inside its own quarter window. */
  async rescheduleSchedule(id, date, actorId) {
    requireDemoPermission("team:schedule_evaluation");
    await delay(0.5);
    const row = getState().schedules.find((s) => s.id === id);
    if (!row) throw new Error("Scheduled evaluation not found.");
    const target = new Date(date);
    const start = quarterStart(row.year, row.quarter);
    const end = quarterEnd(row.year, row.quarter);
    if (target < start || target > end) {
      throw new Error(`Q${row.quarter} evaluations must be scheduled between ${start.toLocaleDateString("en-US", { month: "short", day: "numeric" })} and ${end.toLocaleDateString("en-US", { month: "short", day: "numeric" })}.`);
    }
    row.scheduledFor = target.toISOString();
    if (row.published) pushNotification(row.staffId, "evaluation_reminder", "Evaluation moved", `Your Q${row.quarter} evaluation is now ${target.toLocaleDateString("en-US", { month: "long", day: "numeric" })}.`, "/dashboard/evaluations");
    pushAudit({ actorId, action: "evaluation.scheduled", targetType: "evaluation", targetId: row.staffId, severity: "info", summary: `Rescheduled Q${row.quarter} evaluation for ${staffName(row.staffId)}` });
    commit();
    return clone(row);
  },

  /**
   * Flags quarters that closed without a completed evaluation and records a documented
   * warning against the mentor responsible.
   */
  async sweepMissed(actorId) {
    // Sweep creates documented warnings — management permission plus the same
    // restricted-record mirror the Team Manager warning flow files.
    requireDemoPermission("manage:evaluations");
    await delay(0.6);
    const state = getState();
    const now = new Date();
    const nowQ = quarterOf(now);
    let flagged = 0;
    state.schedules.forEach((row) => {
      if (row.completed || row.missed) return;
      const closed = row.year < now.getFullYear() || row.quarter < nowQ;
      if (!closed) return;
      row.missed = true;
      flagged += 1;
      if (row.mentorId) {
        const warning: StaffWarning = {
          id: uid("WN"),
          staffId: row.mentorId,
          issuedBy: actorId ?? "SYSTEM",
          severity: "documented",
          reason: `Q${row.quarter} ${row.year} evaluation for ${staffName(row.staffId)} was not completed before the quarter closed.`,
          expectations: "Complete every scheduled evaluation for your team inside its quarter window.",
          createdAt: nowIso(),
          acknowledgedAt: null,
          reviewDate: null,
        };
        const mirror = makeWarningMirror(warning);
        warning.recordId = mirror.id;
        state.privateRecords.push(mirror);
        state.warnings.unshift(warning);
        pushNotification(row.mentorId, "warning", "Missed evaluation recorded", `Q${row.quarter} evaluation for ${staffName(row.staffId)} was not completed in time.`, "/dashboard/mentorship");
        pushAudit({ actorId: actorId ?? null, action: "warning.issued", targetType: "warning", targetId: row.mentorId, severity: "warning", summary: `System warning: missed Q${row.quarter} evaluation for ${staffName(row.staffId)}` });
      }
    });
    if (flagged) commit();
    return flagged;
  },
};

/** Creates the remaining quarterly slots for a member who just joined a team. */
async function ensureSchedules(staffId: string, mentorId: string | null): Promise<void> {
  const state = getState();
  const year = new Date().getFullYear();
  const startQ = quarterOf(new Date());
  for (let q = startQ; q <= 4; q++) {
    const id = `ES-${staffId}-${year}Q${q}`;
    const existing = state.schedules.find((s) => s.id === id);
    if (existing) {
      existing.mentorId = mentorId;
      continue;
    }
    const start = quarterStart(year, q);
    state.schedules.push({
      id,
      staffId,
      mentorId,
      year,
      quarter: q as Quarter,
      scheduledFor: new Date(start.getFullYear(), start.getMonth() + 1, 15, 17, 0, 0, 0).toISOString(),
      published: false,
      completed: false,
      evaluationId: null,
      missed: false,
      createdAt: nowIso(),
    });
  }
}

export type { EvaluationSchedule, Team, TeamStats };
