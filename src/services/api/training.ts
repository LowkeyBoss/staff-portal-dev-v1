/**
 * Production training adapter.
 *
 * Reads (`/api/training/catalog`) and writes (`/api/training/catalog`,
 * `/api/training/assignments`) are permission-guarded and PostgreSQL-backed; the
 * server re-checks every rank, lifecycle and permission rule, so this client
 * never decides authorization locally. Nothing is cached and no value is
 * invented: a refused or unavailable route surfaces as an error state.
 */
import type {
  TrainingAssignment, TrainingAssignmentLogRow, TrainingModule, TrainingProgressRecord, TrainingProgressSummaryRow, TrainingTrack,
} from "@/lib/types";
import type { MemberTrainingOverview } from "@/lib/training";
import type {
  TrainingAssignmentInput, TrainingModuleInput, TrainingService, TrainingTrackInput,
} from "../types";
import { governanceRequest } from "./permissions";
import { apiRequestOk } from "./client";

export const apiTrainingService: TrainingService = {
  async getTracks() {
    const { tracks } = await governanceRequest<{ tracks: TrainingTrack[] }>("/training/catalog?view=member");
    return tracks;
  },

  async getModule(moduleId: string) {
    const { module } = await governanceRequest<{ module: { module: TrainingModule; track: TrainingTrack } | null }>(`/training/catalog?moduleId=${encodeURIComponent(moduleId)}`);
    return module;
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

  async assign(input: TrainingAssignmentInput) {
    const { assignments } = await governanceRequest<{ assignments: TrainingAssignment[] }>("/training/assignments", { method: "POST", body: JSON.stringify({ action: "assign", ...input }) });
    return assignments;
  },

  async unassign(assignmentId: string, reason: string) {
    await apiRequestOk("/training/assignments", { method: "POST", body: JSON.stringify({ action: "unassign", assignmentId, reason }) });
  },

  async listAssignments(filter) {
    const params = new URLSearchParams();
    if (filter?.staffId) params.set("staffId", filter.staffId);
    if (filter?.status) params.set("status", filter.status);
    if (filter?.trackId) params.set("trackId", filter.trackId);
    const { assignments } = await governanceRequest<{ assignments: TrainingAssignment[] }>(`/training/assignments${params.size ? `?${params}` : ""}`);
    return assignments;
  },

  async listAssignmentLog(filter) {
    const params = new URLSearchParams();
    if (filter?.staffId) params.set("staffId", filter.staffId);
    if (filter?.status) params.set("status", filter.status);
    const { log } = await governanceRequest<{ log: TrainingAssignmentLogRow[] }>(`/training/assignments?view=log${params.size ? `&${params}` : ""}`);
    return log;
  },

  async listCompletions(filter) {
    const { completions } = await governanceRequest<{ completions: TrainingProgressSummaryRow[] }>(`/training/assignments?view=completions${filter?.staffId ? `&staffId=${encodeURIComponent(filter.staffId)}` : ""}`);
    return completions;
  },

  async memberOverview(staffId: string) {
    const { overview } = await governanceRequest<{ overview: MemberTrainingOverview }>(`/training/assignments?view=member&staffId=${encodeURIComponent(staffId)}`);
    return overview;
  },

  async listCatalog() {
    const { tracks } = await governanceRequest<{ tracks: TrainingTrack[] }>("/training/catalog?view=builder");
    return tracks;
  },

  async saveTrack(input: TrainingTrackInput) {
    const { track } = await governanceRequest<{ track: TrainingTrack }>("/training/catalog", { method: "POST", body: JSON.stringify({ entity: "track", ...input }) });
    return track;
  },

  async saveModule(input: TrainingModuleInput) {
    const { module } = await governanceRequest<{ module: TrainingModule }>("/training/catalog", { method: "POST", body: JSON.stringify({ entity: "module", ...input }) });
    return module;
  },

  async setTrackStatus(trackId: string, status) {
    const { track } = await governanceRequest<{ track: TrainingTrack }>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "track", id: trackId, status }) });
    return track;
  },

  async setModuleStatus(moduleId: string, status) {
    const { module } = await governanceRequest<{ module: TrainingModule }>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "module", id: moduleId, status }) });
    return module;
  },

  async reorderTracks(ids: string[]) {
    const { tracks } = await governanceRequest<{ tracks: TrainingTrack[] }>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "track-order", ids }) });
    return tracks;
  },

  async reorderModules(trackId: string, ids: string[]) {
    const { modules } = await governanceRequest<{ modules: TrainingModule[] }>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "module-order", trackId, ids }) });
    return modules;
  },

  async deleteTrack(trackId: string) {
    await apiRequestOk("/training/catalog", { method: "DELETE", body: JSON.stringify({ entity: "track", id: trackId }) });
  },
};
