/**
 * Candidate training adapter. The external API's authenticated routes, DTOs,
 * write semantics, and server authorization are not yet verified. Runtime
 * envelope checks prevent missing responses from becoming false successes.
 */
import type {
  TrainingAssignment, TrainingAssignmentLogRow, TrainingModule, TrainingProgressRecord, TrainingProgressSummaryRow, TrainingTrack,
} from "@/lib/types";
import type { MemberTrainingOverview } from "@/lib/training";
import type {
  TrainingAssignmentInput, TrainingModuleInput, TrainingService, TrainingTrackInput,
} from "../types";
import { ApiError, apiRequestOk, requireApiArray, requireApiEntity, requireApiEntityArray, requireApiObject } from "./client";
import { governanceRequest } from "./permissions";

const SERVICE = "Training service";

function nestedModuleResult(payload: unknown): { module: { module: TrainingModule; track: TrainingTrack } | null }["module"] {
  const data = requireApiObject(payload, SERVICE);
  if (data.module === null) return null;
  const result = requireApiObject(data.module, SERVICE);
  const moduleValue = requireApiObject(result.module, SERVICE);
  const trackValue = requireApiObject(result.track, SERVICE);
  if (typeof moduleValue.id !== "string" || !moduleValue.id || typeof trackValue.id !== "string" || !trackValue.id) {
    throw new ApiError(502, "The training service returned an incomplete module result.", "invalid_response");
  }
  return { module: moduleValue as unknown as TrainingModule, track: trackValue as unknown as TrainingTrack };
}

function parseOverview(payload: unknown): MemberTrainingOverview {
  const data = requireApiObject(payload, SERVICE);
  if (!Array.isArray(data.completed) || !Array.isArray(data.required) || !Array.isArray(data.assigned)
    || !Array.isArray(data.locked) || typeof data.progress !== "number" || !Number.isFinite(data.progress)) {
    throw new ApiError(502, "The training service returned an invalid member overview.", "invalid_response");
  }
  return data as unknown as MemberTrainingOverview;
}

export const apiTrainingService: TrainingService = {
  async getTracks() {
    return requireApiEntityArray<TrainingTrack>(await governanceRequest<unknown>("/training/catalog?view=member"), "tracks", SERVICE);
  },

  async getModule(moduleId: string) {
    return nestedModuleResult(await governanceRequest<unknown>(`/training/catalog?moduleId=${encodeURIComponent(moduleId)}`));
  },

  async getProgress(staffId: string) {
    return requireApiEntityArray<TrainingProgressRecord>(await governanceRequest<unknown>(`/training?staffId=${encodeURIComponent(staffId)}`), "progress", SERVICE);
  },

  async startModule(_staffId: string, moduleId: string) {
    return requireApiEntity<TrainingProgressRecord>(await governanceRequest<unknown>("/training", { method: "POST", body: JSON.stringify({ action: "start", moduleId }) }), "progress", SERVICE);
  },

  async completeModule(_staffId: string, moduleId: string, score: number | null) {
    return requireApiEntity<TrainingProgressRecord>(await governanceRequest<unknown>("/training", { method: "POST", body: JSON.stringify({ action: "complete", moduleId, score }) }), "progress", SERVICE);
  },

  async assign(input: TrainingAssignmentInput) {
    return requireApiEntityArray<TrainingAssignment>(await governanceRequest<unknown>("/training/assignments", { method: "POST", body: JSON.stringify({ action: "assign", ...input }) }), "assignments", SERVICE);
  },

  async unassign(assignmentId: string, reason: string) {
    await apiRequestOk("/training/assignments", { method: "POST", body: JSON.stringify({ action: "unassign", assignmentId, reason }) });
  },

  async listAssignments(filter) {
    const params = new URLSearchParams();
    if (filter?.staffId) params.set("staffId", filter.staffId);
    if (filter?.status) params.set("status", filter.status);
    if (filter?.trackId) params.set("trackId", filter.trackId);
    return requireApiEntityArray<TrainingAssignment>(await governanceRequest<unknown>(`/training/assignments${params.size ? `?${params}` : ""}`), "assignments", SERVICE);
  },

  async listAssignmentLog(filter) {
    const params = new URLSearchParams();
    if (filter?.staffId) params.set("staffId", filter.staffId);
    if (filter?.status) params.set("status", filter.status);
    return requireApiArray<TrainingAssignmentLogRow>(await governanceRequest<unknown>(`/training/assignments?view=log${params.size ? `&${params}` : ""}`), "log", SERVICE);
  },

  async listCompletions(filter) {
    return requireApiArray<TrainingProgressSummaryRow>(await governanceRequest<unknown>(`/training/assignments?view=completions${filter?.staffId ? `&staffId=${encodeURIComponent(filter.staffId)}` : ""}`), "completions", SERVICE);
  },

  async memberOverview(staffId: string) {
    const payload = requireApiObject(await governanceRequest<unknown>(`/training/assignments?view=member&staffId=${encodeURIComponent(staffId)}`), SERVICE);
    return parseOverview(payload.overview);
  },

  async listCatalog() {
    return requireApiEntityArray<TrainingTrack>(await governanceRequest<unknown>("/training/catalog?view=builder"), "tracks", SERVICE);
  },

  async saveTrack(input: TrainingTrackInput) {
    return requireApiEntity<TrainingTrack>(await governanceRequest<unknown>("/training/catalog", { method: "POST", body: JSON.stringify({ entity: "track", ...input }) }), "track", SERVICE);
  },

  async saveModule(input: TrainingModuleInput) {
    return requireApiEntity<TrainingModule>(await governanceRequest<unknown>("/training/catalog", { method: "POST", body: JSON.stringify({ entity: "module", ...input }) }), "module", SERVICE);
  },

  async setTrackStatus(trackId: string, status) {
    return requireApiEntity<TrainingTrack>(await governanceRequest<unknown>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "track", id: trackId, status }) }), "track", SERVICE);
  },

  async setModuleStatus(moduleId: string, status) {
    return requireApiEntity<TrainingModule>(await governanceRequest<unknown>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "module", id: moduleId, status }) }), "module", SERVICE);
  },

  async reorderTracks(ids: string[]) {
    return requireApiEntityArray<TrainingTrack>(await governanceRequest<unknown>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "track-order", ids }) }), "tracks", SERVICE);
  },

  async reorderModules(trackId: string, ids: string[]) {
    return requireApiEntityArray<TrainingModule>(await governanceRequest<unknown>("/training/catalog", { method: "PATCH", body: JSON.stringify({ entity: "module-order", trackId, ids }) }), "modules", SERVICE);
  },

  async deleteTrack(trackId: string) {
    await apiRequestOk("/training/catalog", { method: "DELETE", body: JSON.stringify({ entity: "track", id: trackId }) });
  },
};
