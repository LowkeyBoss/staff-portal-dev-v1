import type { TrainingProgressRecord } from "@/lib/types";
import { roleRank } from "@/lib/permissions";
import { uid } from "@/lib/utils";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import type { TrainingService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushNotification, staffName } from "./store";
import { assertDemoCeiling, requireDemoPermissionAny } from "./security";

/** Recompute the staff member's aggregate training % across tracks up to their role. */
function syncStaffProgress(staffId: string): void {
  const staff = findStaff(staffId);
  if (!staff) return;
  const relevant = TRAINING_TRACKS.filter((t) => roleRank(t.role) <= roleRank(staff.role));
  const moduleIds = relevant.flatMap((t) => t.modules.map((m) => m.id));
  const done = getState().trainingProgress.filter((r) => r.staffId === staffId && r.status === "completed" && moduleIds.includes(r.moduleId)).length;
  staff.trainingProgress = moduleIds.length ? Math.round((done / moduleIds.length) * 100) : 0;
}

function getOrCreate(staffId: string, moduleId: string): TrainingProgressRecord {
  const state = getState();
  let rec = state.trainingProgress.find((r) => r.staffId === staffId && r.moduleId === moduleId);
  if (!rec) {
    rec = { id: uid("TP"), staffId, moduleId, status: "not_started", score: null, startedAt: null, completedAt: null, assignedBy: null, dueDate: null };
    state.trainingProgress.push(rec);
  }
  return rec;
}

export const mockTrainingService: TrainingService = {
  async getTracks() {
    await delay();
    return clone(TRAINING_TRACKS);
  },
  async getModule(moduleId) {
    await delay(0.6);
    const trainingModule = ALL_MODULES.find((m) => m.id === moduleId);
    if (!trainingModule) return null;
    const track = TRAINING_TRACKS.find((t) => t.id === trainingModule.trackId)!;
    return clone({ module: trainingModule, track });
  },
  async getProgress(staffId) {
    await delay(0.6);
    return clone(getState().trainingProgress.filter((r) => r.staffId === staffId));
  },
  async startModule(staffId, moduleId) {
    await delay(0.3);
    const rec = getOrCreate(staffId, moduleId);
    if (rec.status === "not_started") {
      rec.status = "in_progress";
      rec.startedAt = nowIso();
      commit();
    }
    return clone(rec);
  },
  async completeModule(staffId, moduleId, score) {
    await delay(0.8);
    const rec = getOrCreate(staffId, moduleId);
    const trainingModule = ALL_MODULES.find((m) => m.id === moduleId);
    const track = TRAINING_TRACKS.find((t) => t.id === trainingModule?.trackId);
    rec.status = "completed";
    rec.score = score;
    rec.startedAt ??= nowIso();
    rec.completedAt = nowIso();
    syncStaffProgress(staffId);
    if (trainingModule && track) pushActivity(staffId, "training", `${staffName(staffId)} completed ${track.title} · ${trainingModule.title}`, "/dashboard/training");
    commit();
    return clone(rec);
  },
  async assign(staffId, moduleId, dueDate, assignedBy) {
    // Same any-of + ceiling as the production training API.
    requireDemoPermissionAny("manage:training", "team:assign_training");
    assertDemoCeiling(staffId, "assign training to");
    await delay();
    const rec = getOrCreate(staffId, moduleId);
    const trainingModule = ALL_MODULES.find((m) => m.id === moduleId);
    rec.assignedBy = assignedBy;
    rec.dueDate = dueDate;
    if (rec.status === "completed") {
      rec.status = "in_progress";
      rec.completedAt = null;
      rec.score = null;
    }
    pushNotification(staffId, "training", "Training assigned", `${staffName(assignedBy)} assigned you “${trainingModule?.title ?? "a module"}”.`, `/dashboard/training/${moduleId}`);
    syncStaffProgress(staffId);
    commit();
    return clone(rec);
  },
};
