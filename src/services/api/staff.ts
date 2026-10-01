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
import { ApiError, apiRequestOk, requireApiEntity, requireApiEntityArray, requireApiObject } from "./client";

/**
 * Production adapters for staff workflows on the separately deployed API.
 * Unauthenticated GET probes confirmed that several paths are protected, but did
 * not verify their authenticated DTOs or write contracts; keep those limitations
 * explicit and never replace a failed read with fixture rows or zero metrics.
 */
export const apiStaffService: StaffService = {
  async list(filters?: StaffFilters) {
    const staff = requireApiEntityArray<StaffMember>(await governanceRequest<unknown>("/staff"), "staff", "Staff service");
    const q = filters?.query?.toLowerCase();
    return staff.filter((member) =>
      (!filters?.includeTerminated ? member.account.status !== "terminated" : true) &&
      (!filters?.role || filters.role === "all" || member.role === filters.role) &&
      (!filters?.status || filters.status === "all" || member.status === filters.status) &&
      (!q || `${member.displayName} ${member.username} ${member.modId}`.toLowerCase().includes(q)));
  },
  async getById(id) {
    // Do not treat a 404 from this unverified candidate path as proof that a
    // staff record is absent; it may instead mean that the route is unsupported.
    return requireApiEntity<StaffMember>(await governanceRequest<unknown>(`/staff/${encodeURIComponent(id)}`), "staff", "Staff service");
  },
  async getHistory(staffId) {
    return requireApiEntityArray<HistoryEvent>(await governanceRequest<unknown>(`/staff/history${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ""}`), "history", "Staff-history service");
  },
  async getActivity(): Promise<ActivityItem[]> {
    throw new ApiError(501, "The production activity-feed contract has not been verified. No synthetic activity is shown.", "not_implemented");
  },
  async getTeamAnalytics(): Promise<TeamAnalytics> {
    throw new ApiError(501, "The production team-analytics response contract has not been verified. No synthetic metrics are shown.", "not_implemented");
  },
  async changeRole(staffId, role, _actorId, note) {
    return requireApiEntity<StaffMember>(await governanceRequest<unknown>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "role", staffId, role, note }) }), "staff", "Staff-administration service");
  },
  async changeStanding(staffId, standing, _score, _actorId, note) {
    // The score argument is a legacy of the old coupled model; standing decisions
    // are qualitative now and the reason is mandatory.
    return requireApiEntity<StaffMember>(await governanceRequest<unknown>("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "standing", staffId, standing, score: null, reason: note, notes: "" }) }), "staff", "Staff-administration service");
  },
  async setStatus(staffId, status, _actorId, note) {
    await apiRequestOk("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "leave", staffId, status, note }) });
    return requireApiEntity<StaffMember>(await governanceRequest<unknown>(`/staff/${encodeURIComponent(staffId)}`), "staff", "Staff service");
  },
  async remove(staffId, _actorId, note) {
    await apiRequestOk("/staff/administration", { method: "PATCH", body: JSON.stringify({ action: "remove", staffId, note }) });
  },
  async add(input: NewStaffInput) {
    const result = requireApiObject(await governanceRequest<unknown>("/staff", { method: "POST", body: JSON.stringify(input) }), "Staff-creation service");
    if (typeof result.staff !== "string" || !result.staff || typeof result.modId !== "string" || !result.modId || typeof result.tempPassword !== "string" || !result.tempPassword) {
      throw new ApiError(502, "The staff-creation service did not return the created identity and one-time credential.", "invalid_response");
    }
    const staff = requireApiEntity<StaffMember>(await governanceRequest<unknown>(`/staff/${encodeURIComponent(result.staff)}`), "staff", "Staff service");
    // The one-time password rides along for the creating admin to hand over securely.
    (staff as StaffMember & { tempPassword?: string }).tempPassword = result.tempPassword;
    return staff;
  },
};

export const apiEvaluationService: EvaluationService = {
  async listForStaff(staffId) {
    return requireApiEntityArray<Evaluation>(await governanceRequest<unknown>(`/evaluations?staffId=${encodeURIComponent(staffId)}`), "evaluations", "Evaluation service");
  },
  async listAll() {
    return requireApiEntityArray<Evaluation>(await governanceRequest<unknown>("/evaluations"), "evaluations", "Evaluation service");
  },
  async getById(id) {
    const all = await apiEvaluationService.listAll();
    return all.find((e) => e.id === id) ?? null;
  },
  async acknowledge(id) {
    return requireApiEntity<Evaluation>(await governanceRequest<unknown>("/evaluations", { method: "POST", body: JSON.stringify({ action: "acknowledge", evaluationId: id }) }), "evaluation", "Evaluation service");
  },
  async schedule(input) {
    return requireApiEntity<Evaluation>(await governanceRequest<unknown>("/evaluations", { method: "POST", body: JSON.stringify({ action: "assign", staffId: input.staffId, evaluatorId: input.evaluatorId, period: input.period, dueAt: input.date ? new Date(input.date).toISOString() : null }) }), "evaluation", "Evaluation service");
  },
  // Scores are sent, but the external backend's contract and standing behavior are unverified.
  async complete(id, input: { scores: EvaluationScores; strengths: string[]; improvements: string[]; notes: string }) {
    return requireApiEntity<Evaluation>(await governanceRequest<unknown>("/evaluations", { method: "POST", body: JSON.stringify({ action: "complete", evaluationId: id, scores: input.scores, strengths: input.strengths, improvements: input.improvements, feedback: input.notes }) }), "evaluation", "Evaluation service");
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
    return requireApiEntityArray<StaffRecord>(await governanceRequest<unknown>(`/records${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ""}`), "records", "Staff-record service");
  },
  async create(input: { staffId: string; kind: StaffRecordKind; severity?: WarningSeverity | null; title: string; body: string; reviewAt?: string | null }) {
    const record = requireApiEntity<{ id: string }>(await governanceRequest<unknown>("/records", { method: "POST", body: JSON.stringify(input) }), "record", "Staff-record service");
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
    return requireApiEntityArray<DevelopmentLogEntry>(await governanceRequest<unknown>("/changelogs"), "entries", "Changelog service");
  },
  async create(input: DevelopmentLogInput) {
    return requireApiEntity<DevelopmentLogEntry>(await governanceRequest<unknown>("/changelogs", { method: "POST", body: JSON.stringify(input) }), "entry", "Changelog service");
  },
  async update(id: string, patch: Parameters<ChangelogService["update"]>[1]) {
    return requireApiEntity<DevelopmentLogEntry>(await governanceRequest<unknown>("/changelogs", { method: "PATCH", body: JSON.stringify({ id, ...patch }) }), "entry", "Changelog service");
  },
  async remove(id: string) {
    await apiRequestOk(`/changelogs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
