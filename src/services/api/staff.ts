import type {
  ActivityItem, Evaluation, EvaluationScores, HistoryEvent, Mentorship,
  StaffMember, StaffRecord, StaffRecordKind, StaffWarning, Standing, TrainingModule, TrainingProgressRecord,
  TrainingTrack, WarningSeverity,
} from "@/lib/types";
import type { DevelopmentLogEntry, DevelopmentLogInput } from "@/lib/development-log";
import type {
  ChangelogService, EvaluationService, MentorshipService, NewStaffInput, RecordsService, StaffFilters, StaffService,
  TeamAnalytics, TrainingService,
} from "../types";
import { governanceRequest } from "./permissions";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import type { Role } from "@/lib/types";

/**
 * Production adapters for staff data (Phase 4B-4E). Every read and write hits a
 * permission-guarded /api/* route backed by PostgreSQL. There is intentionally no
 * local cache: unmigrated features surface as empty states, never fake data.
 */
export const apiStaffService: StaffService = {
  async list(filters?: StaffFilters) {
    const { staff } = await governanceRequest<{ staff: StaffMember[] }>("/staff");
    const q = filters?.query?.toLowerCase();
    return staff.filter((member) =>
      (!filters?.includeTerminated ? member.account.status !== "terminated" : true) &&
      (!filters?.role || filters.role === "all" || member.role === filters.role) &&
      (!filters?.status || filters.status === "all" || member.status === filters.status) &&
      (!q || `${member.displayName} ${member.username} ${member.modId}`.toLowerCase().includes(q)));
  },
  async getById(id) {
    try {
      const { staff } = await governanceRequest<{ staff: StaffMember }>(`/staff/${encodeURIComponent(id)}`);
      return staff;
    } catch (error) {
      if (error instanceof Error && "status" in error && (error as { status?: number }).status === 404) return null;
      throw error;
    }
  },
  async getHistory(staffId) {
    const { history } = await governanceRequest<{ history: HistoryEvent[] }>(`/staff/history${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ""}`);
    return history;
  },
  // No activity feed exists in production yet: empty by design, not faked.
  async getActivity() { return [] as ActivityItem[]; },
  async getTeamAnalytics(): Promise<TeamAnalytics> {
    const staff = await apiStaffService.list({ includeTerminated: false });
    const totals = { reports: 0, tickets: 0, moderations: 0 };
    return {
      total: staff.length,
      active: staff.filter((s) => s.status === "active").length,
      onLeave: staff.filter((s) => s.status === "on_leave").length,
      needsAttention: staff.filter((s) => ["needs_improvement", "probation", "unsatisfactory"].includes(s.standing ?? "")).length,
      // Averages only over members that actually have a recorded score.
      averageScore: staff.some((s) => s.standingScore !== null)
        ? Math.round((staff.filter((s) => s.standingScore !== null).reduce((sum, s) => sum + (s.standingScore ?? 0), 0) / staff.filter((s) => s.standingScore !== null).length) * 10) / 10
        : 0,
      standingDistribution: (["outstanding", "good", "satisfactory", "needs_improvement", "probation", "unsatisfactory"] as Standing[]).map((standing) => ({ standing, count: staff.filter((s) => s.standing === standing).length })),
      roleDistribution: (["junior_mod", "moderator", "senior_mod", "admin", "owner"] as Role[]).map((role) => ({ role, count: staff.filter((s) => s.role === role).length })),
      weeklyTeamActivity: [0, 0, 0, 0, 0, 0, 0],
      totals,
      topReportHandlers: [],
      // Per-track completion needs per-member module data that is not exposed yet: zero, not invented.
      trainingByTrack: TRAINING_TRACKS.map((track) => ({ trackId: track.id, title: track.title, icon: "graduation", completion: 0 })),
    };
  },
  async changeRole(staffId, role, _actorId, note) {
    const { staff } = await governanceRequest<{ staff: StaffMember }>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "role", staffId, role, note }) });
    return staff;
  },
  async changeStanding(staffId, standing, _score, _actorId, note) {
    // The score argument is a legacy of the old coupled model; standing decisions
    // are qualitative now and the reason is mandatory.
    const { staff } = await governanceRequest<{ staff: StaffMember }>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "standing", staffId, standing, score: null, reason: note || "Manual standing decision.", notes: "" }) });
    return staff;
  },
  async setStatus(staffId, status, _actorId, note) {
    await governanceRequest("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "leave", staffId, status, note }) });
    const { staff } = await governanceRequest<{ staff: StaffMember }>(`/staff/${encodeURIComponent(staffId)}`);
    return staff;
  },
  async remove(staffId, _actorId, note) {
    await governanceRequest("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "remove", staffId, note }) });
  },
  async add(input: NewStaffInput) {
    const result = await governanceRequest<{ staff: string; modId: string; tempPassword: string }>("/staff", { method: "POST", body: JSON.stringify(input) });
    const { staff } = await governanceRequest<{ staff: StaffMember }>(`/staff/${encodeURIComponent(result.staff)}`);
    // The one-time password rides along for the creating admin to hand over securely.
    (staff as StaffMember & { tempPassword?: string }).tempPassword = result.tempPassword;
    return staff;
  },
};

export const apiEvaluationService: EvaluationService = {
  async listForStaff(staffId) {
    const { evaluations } = await governanceRequest<{ evaluations: Evaluation[] }>(`/evaluations?staffId=${encodeURIComponent(staffId)}`);
    return evaluations;
  },
  async listAll() {
    const { evaluations } = await governanceRequest<{ evaluations: Evaluation[] }>("/evaluations");
    return evaluations;
  },
  async getById(id) {
    const all = await apiEvaluationService.listAll();
    return all.find((e) => e.id === id) ?? null;
  },
  async acknowledge(id) {
    const { evaluation } = await governanceRequest<{ evaluation: Evaluation }>("/evaluations", { method: "POST", body: JSON.stringify({ action: "acknowledge", evaluationId: id }) });
    return evaluation;
  },
  async schedule(input) {
    const { evaluation } = await governanceRequest<{ evaluation: Evaluation }>("/evaluations", { method: "POST", body: JSON.stringify({ action: "assign", staffId: input.staffId, evaluatorId: input.evaluatorId, period: input.period, dueAt: input.date ? new Date(input.date).toISOString() : null }) });
    return evaluation;
  },
  // Scores are stored and returned; standing is never written from here.
  async complete(id, input: { scores: EvaluationScores; strengths: string[]; improvements: string[]; notes: string }) {
    const { evaluation } = await governanceRequest<{ evaluation: Evaluation }>("/evaluations", { method: "POST", body: JSON.stringify({ action: "complete", evaluationId: id, scores: input.scores, strengths: input.strengths, improvements: input.improvements, feedback: input.notes }) });
    return evaluation;
  },
};

export const apiTrainingService: TrainingService = {
  getTracks: () => Promise.resolve(TRAINING_TRACKS),
  async getModule(moduleId: string) {
    for (const track of TRAINING_TRACKS) {
      const found: TrainingModule | undefined = track.modules.find((m) => m.id === moduleId);
      if (found) return { module: found, track };
    }
    return null;
  },
  async getProgress(staffId: string) {
    const { progress } = await governanceRequest<{ progress: TrainingProgressRecord[] }>(`/training?staffId=${encodeURIComponent(staffId)}`);
    return progress;
  },
  async startModule(_staffId: string, moduleId: string) {
    const { progress } = await governanceRequest<{ progress: TrainingProgressRecord }>("/training", { method: "POST", body: JSON.stringify({ action: "start", moduleId }) });
    return progress;
  },
  async completeModule(_staffId: string, moduleId: string, score: number | null) {
    const { progress } = await governanceRequest<{ progress: TrainingProgressRecord }>("/training", { method: "POST", body: JSON.stringify({ action: "complete", moduleId, score }) });
    return progress;
  },
  async assign(staffId: string, moduleId: string, dueDate: string) {
    const { progress } = await governanceRequest<{ progress: TrainingProgressRecord }>("/training", { method: "POST", body: JSON.stringify({ action: "assign", staffId, moduleId, dueDate: dueDate || null }) });
    return progress;
  },
};

export const apiMentorshipService: MentorshipService = {
  async listMentorships() {
    const { mentorships } = await governanceRequest<{ mentorships: Mentorship[] }>("/mentorship");
    return mentorships;
  },
  async assignMentor(menteeId: string, mentorId: string, _actorId: string, kind?: "academy" | "mentorship", goals?: string[]) {
    await governanceRequest("/mentorship", { method: "POST", body: JSON.stringify({ action: "assign", menteeId, mentorId, kind: kind ?? "academy", goals: goals ?? [] }) });
    return apiMentorshipService.listMentorships();
  },
  async extendAssignment(mentorshipId: string) {
    const { mentorship } = await governanceRequest<{ mentorship: Mentorship }>("/mentorship", { method: "POST", body: JSON.stringify({ action: "extend", mentorshipId }) });
    return mentorship;
  },
  async graduate(mentorshipId: string) {
    const { mentorship } = await governanceRequest<{ mentorship: Mentorship }>("/mentorship", { method: "POST", body: JSON.stringify({ action: "graduate", mentorshipId }) });
    return mentorship;
  },
  async endAssignment(mentorshipId: string, reason: string) {
    await governanceRequest("/mentorship", { method: "POST", body: JSON.stringify({ action: "end", mentorshipId, reason }) });
  },
  async listWarnings(staffId?: string) {
    const records = await apiRecordsService.list(staffId);
    return records.filter((record) => record.kind === "warning").map((record) => ({
      id: record.id, staffId: record.staffId, issuedBy: record.createdBy, severity: (record.severity ?? "documented") as WarningSeverity,
      reason: record.title, expectations: record.body, createdAt: record.createdAt, acknowledgedAt: record.acknowledgedAt,
      reviewDate: record.reviewAt, recordId: record.recordId ?? null,
    }));
  },
  async issueWarning(input: { staffId: string; severity: WarningSeverity; reason: string; expectations: string; reviewDate: string | null }) {
    const created = await apiRecordsService.create({ staffId: input.staffId, kind: "warning", severity: input.severity, title: input.reason, body: input.expectations, reviewAt: input.reviewDate });
    const warnings = await apiMentorshipService.listWarnings(input.staffId);
    // Find the warning that mirrors the record we just created — never assume
    // list order (createdAt-desc would hand back the OLDEST warning otherwise).
    const issued = warnings.find((w) => w.id === created.id);
    if (!issued) throw new Error("Warning not found after creation.");
    return issued;
  },
  async acknowledgeWarning(id: string, staffId: string) {
    await apiRecordsService.acknowledge(id);
    const warnings = await apiMentorshipService.listWarnings(staffId);
    const updated = warnings.find((w) => w.id === id);
    if (!updated) throw new Error("Warning not found after acknowledgement.");
    return updated;
  },
};

export const apiRecordsService: RecordsService = {
  async list(staffId?: string) {
    const { records } = await governanceRequest<{ records: StaffRecord[] }>(`/records${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ""}`);
    return records;
  },
  async create(input: { staffId: string; kind: StaffRecordKind; severity?: WarningSeverity | null; title: string; body: string; reviewAt?: string | null }) {
    const { record } = await governanceRequest<{ record: { id: string } }>("/records", { method: "POST", body: JSON.stringify(input) });
    const records = await apiRecordsService.list(input.staffId);
    // Locate the exact row the POST created instead of trusting list order.
    return records.find((r) => r.id === record.id) ?? records[0]!;
  },
  async resolve(id: string, resolutionNote: string) {
    await governanceRequest("/records", { method: "PATCH", body: JSON.stringify({ action: "resolve", id, resolutionNote }) });
  },
  async acknowledge(id: string) {
    await governanceRequest("/records", { method: "PATCH", body: JSON.stringify({ action: "acknowledge", id }) });
  },
};

export const apiChangelogService: ChangelogService = {
  async list() {
    const { entries } = await governanceRequest<{ entries: DevelopmentLogEntry[] }>("/changelogs");
    return entries;
  },
  async create(input: DevelopmentLogInput) {
    const { entry } = await governanceRequest<{ entry: DevelopmentLogEntry }>("/changelogs", { method: "POST", body: JSON.stringify(input) });
    return entry;
  },
  async update(id: string, patch: Parameters<ChangelogService["update"]>[1]) {
    const { entry } = await governanceRequest<{ entry: DevelopmentLogEntry }>("/changelogs", { method: "PATCH", body: JSON.stringify({ id, ...patch }) });
    return entry;
  },
  async remove(id: string) {
    await governanceRequest(`/changelogs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
