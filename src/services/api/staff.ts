import type {
  ActivityItem, Evaluation, EvaluationScores, HistoryEvent,
  StaffMember, StaffRecord, StaffRecordKind, StaffWarning, Standing, WarningSeverity,
} from "@/lib/types";
import type { DevelopmentLogEntry, DevelopmentLogInput } from "@/lib/development-log";
import type {
  ChangelogService, EvaluationService, MentorshipService, NewStaffInput, RecordsService, StaffFilters, StaffService,
  TeamAnalytics,
} from "../types";
import { governanceRequest } from "./permissions";
import { ApiError, apiRequestOk } from "./client";

/**
 * Production adapters for staff workflows on the separately deployed API.
 * Unauthenticated GET probes confirmed that several paths are protected, but did
 * not verify their authenticated DTOs or write contracts; keep those limitations
 * explicit and never replace a failed read with fixture rows or zero metrics.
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
  async getActivity(): Promise<ActivityItem[]> {
    throw new ApiError(501, "The production activity-feed contract has not been verified. No synthetic activity is shown.", "not_implemented");
  },
  async getTeamAnalytics(): Promise<TeamAnalytics> {
    throw new ApiError(501, "The production team-analytics response contract has not been verified. No synthetic metrics are shown.", "not_implemented");
  },
  async changeRole(staffId, role, _actorId, note) {
    const { staff } = await governanceRequest<{ staff: StaffMember }>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "role", staffId, role, note }) });
    return staff;
  },
  async changeStanding(staffId, standing, _score, _actorId, note) {
    // The score argument is a legacy of the old coupled model; standing decisions
    // are qualitative now and the reason is mandatory.
    const { staff } = await governanceRequest<{ staff: StaffMember }>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "standing", staffId, standing, score: null, reason: note, notes: "" }) });
    return staff;
  },
  async setStatus(staffId, status, _actorId, note) {
    await apiRequestOk("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "leave", staffId, status, note }) });
    const { staff } = await governanceRequest<{ staff: StaffMember }>(`/staff/${encodeURIComponent(staffId)}`);
    return staff;
  },
  async remove(staffId, _actorId, note) {
    await apiRequestOk("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "remove", staffId, note }) });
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

export const apiMentorshipService: MentorshipService = {
  async listWarnings(staffId?: string) {
    const records = await apiRecordsService.list(staffId);
    return records.filter((record) => record.kind === "warning").map((record) => {
      if (record.severity !== "verbal" && record.severity !== "documented" && record.severity !== "final") {
        throw new ApiError(502, "The backend returned a warning without a valid severity.", "invalid_response");
      }
      return {
        id: record.id, staffId: record.staffId, issuedBy: record.createdBy, severity: record.severity,
        reason: record.title, expectations: record.body, createdAt: record.createdAt, acknowledgedAt: record.acknowledgedAt,
        reviewDate: record.reviewAt, recordId: record.recordId ?? null,
      };
    });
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
    const createdRecord = records.find((r) => r.id === record.id);
    if (!createdRecord) throw new ApiError(502, "The record was created but could not be reloaded; refresh before continuing.", "invalid_response");
    return createdRecord;
  },
  async resolve(id: string, resolutionNote: string) {
    await apiRequestOk("/records", { method: "PATCH", body: JSON.stringify({ action: "resolve", id, resolutionNote }) });
  },
  async acknowledge(id: string) {
    await apiRequestOk("/records", { method: "PATCH", body: JSON.stringify({ action: "acknowledge", id }) });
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
    await apiRequestOk(`/changelogs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
