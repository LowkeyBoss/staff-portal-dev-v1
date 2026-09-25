/**
 * Demo training service — the full training system against the mock store:
 * reader progress, team assignments, assignment history and the Training
 * Builder's authoring operations. Every mutation re-checks the same permission
 * and rank rules the production API enforces.
 */
import type {
  AuditAction, StaffMember, TrainingAssignment, TrainingAssignmentEvent, TrainingAssignmentLogRow, TrainingModule,
  TrainingProgressRecord, TrainingProgressSummaryRow, TrainingTrack,
} from "@/lib/types";
import { assignableModules, checkModuleAssignable, estimateModuleMinutes, memberTrainingOverview, visibleTracksFor } from "@/lib/training";
import type { TrainingAssignmentInput, TrainingModuleInput, TrainingTrackInput } from "../types";
import type { MemberTrainingOverview } from "@/lib/training";
import { uid } from "@/lib/utils";
import type { TrainingService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushAudit, pushHistory, pushNotification, staffName } from "./store";
import { assertDemoCeiling, demoActor, requireDemoPermission, requireDemoPermissionAny } from "./security";

function trackById(trackId: string): TrainingTrack | null {
  return getState().trainingTracks.find((track) => track.id === trackId) ?? null;
}

function moduleById(moduleId: string): { track: TrainingTrack; module: TrainingModule } | null {
  for (const track of getState().trainingTracks) {
    const found = track.modules.find((candidate) => candidate.id === moduleId);
    if (found) return { track, module: found };
  }
  return null;
}

function setTracks(tracks: TrainingTrack[]): void {
  getState().trainingTracks = tracks;
}

/** Recompute the member's aggregate training % from the current curriculum. */
export function syncStaffProgress(staffId: string): void {
  const staff = findStaff(staffId);
  if (!staff) return;
  const tracks = visibleTracksFor(getState().trainingTracks, staff);
  const moduleIds = tracks.flatMap((track) => track.modules.map((module) => module.id));
  const done = getState().trainingProgress.filter((record) => record.staffId === staffId && record.status === "completed" && moduleIds.includes(record.moduleId)).length;
  staff.trainingProgress = moduleIds.length ? Math.round((done / moduleIds.length) * 100) : 0;
}

function getOrCreate(staffId: string, moduleId: string): TrainingProgressRecord {
  const state = getState();
  let record = state.trainingProgress.find((candidate) => candidate.staffId === staffId && candidate.moduleId === moduleId);
  if (!record) {
    record = { id: uid("TP"), staffId, moduleId, status: "not_started", score: null, startedAt: null, completedAt: null, assignedBy: null, dueDate: null };
    state.trainingProgress.push(record);
  }
  return record;
}

function pushEvent(assignment: TrainingAssignment, kind: TrainingAssignmentEvent["kind"], detail: string, actorId: string | null): void {
  assignment.events.push({ id: uid("TAE"), kind, at: nowIso(), actorId, detail });
}

function log(actorId: string, action: AuditAction, summary: string, targetId: string, severity: "info" | "notice" | "warning" = "notice"): void {
  pushAudit({ actorId, action, targetType: "training", targetId, severity, summary });
}

function requireActor(): { id: string } {
  return demoActor();
}

/** Self-service reads are open to the member; other members need view:team_training. */
function assertCanReadProgress(staffId: string): void {
  const actor = requireActor();
  if (actor.id === staffId) return;
  requireDemoPermissionAny("view:team_training", "view:team_standings", "view:training_builder");
}

function assignmentRow(assignment: TrainingAssignment): TrainingAssignmentLogRow {
  const track = trackById(assignment.trackId);
  const modules = track ? track.modules.filter((module) => assignment.moduleIds.includes(module.id)).sort((a, b) => a.order - b.order) : [];
  const progress = getState().trainingProgress.filter((record) => record.staffId === assignment.staffId);
  const completedModules = assignment.moduleIds.filter((moduleId) => progress.some((record) => record.moduleId === moduleId && record.status === "completed")).length;
  return {
    assignment,
    staff: findStaff(assignment.staffId) ?? null,
    assignedByStaff: findStaff(assignment.assignedBy) ?? null,
    track,
    modules,
    completedModules,
    progress: assignment.moduleIds.length ? Math.round((completedModules / assignment.moduleIds.length) * 100) : 0,
  };
}

export const mockTrainingService: TrainingService = {
  /* ---------------- reader ---------------- */

  async getTracks() {
    await delay();
    requireDemoPermission("view:training");
    return clone(getState().trainingTracks.filter((track) => track.status === "published").sort((a, b) => a.order - b.order));
  },

  async getModule(moduleId) {
    await delay(0.6);
    requireDemoPermission("view:training");
    const found = moduleById(moduleId);
    if (!found) return null;
    if (found.track.status !== "published" || found.module.status !== "published") {
      // Drafts and archived content are the builder's business only.
      requireDemoPermission("view:training_builder");
    }
    return clone(found);
  },

  async getProgress(staffId) {
    await delay(0.6);
    assertCanReadProgress(staffId);
    return clone(getState().trainingProgress.filter((record) => record.staffId === staffId));
  },

  async startModule(staffId, moduleId) {
    await delay(0.3);
    const actor = requireActor();
    requireDemoPermission("view:training");
    if (actor.id !== staffId) throw new Error("You can only start modules for yourself.");
    const found = moduleById(moduleId);
    if (!found) throw new Error("Unknown training module.");
    if (found.track.status !== "published") throw new Error("That track is not published yet.");
    const record = getOrCreate(staffId, moduleId);
    if (record.status === "not_started") {
      record.status = "in_progress";
      record.startedAt = nowIso();
      commit();
    }
    return clone(record);
  },

  async completeModule(staffId, moduleId, score) {
    await delay(0.8);
    const actor = requireActor();
    requireDemoPermission("view:training");
    if (actor.id !== staffId) throw new Error("You can only complete modules for yourself.");
    const found = moduleById(moduleId);
    if (!found) throw new Error("Unknown training module.");
    // Parity with the server route: unpublished or archived content cannot be
    // completed even if a stale link is still open.
    if (found.track.status !== "published" || found.module.status !== "published") {
      throw new Error("That training is not published.");
    }
    if (score !== null && (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100)) {
      throw new Error("Score must be between 0 and 100.");
    }
    const record = getOrCreate(staffId, moduleId);
    record.status = "completed";
    record.score = score === null ? null : Math.round(score);
    record.startedAt ??= nowIso();
    record.completedAt = nowIso();
    syncStaffProgress(staffId);
    // Completing an assigned module advances that assignment's own log.
    for (const assignment of getState().trainingAssignments) {
      if (assignment.staffId !== staffId || assignment.status !== "active" || !assignment.moduleIds.includes(moduleId)) continue;
      pushEvent(assignment, "module_completed", `Completed “${found.module.title}”${record.score === null ? "" : ` with ${record.score}%`}`, staffId);
      if (assignment.moduleIds.every((id) => getState().trainingProgress.some((row) => row.staffId === staffId && row.moduleId === id && row.status === "completed"))) {
        assignment.status = "completed";
        assignment.completedAt = nowIso();
      }
    }
    pushActivity(staffId, "training", `${staffName(staffId)} completed ${found.track.title} · ${found.module.title}`, `/dashboard/training/${moduleId}`);
    commit();
    return clone(record);
  },

  /* ---------------- assignments ---------------- */

  async assign(input: TrainingAssignmentInput) {
    const actor = requireActor();
    requireDemoPermissionAny("assign:training", "team:assign_training", "manage:training");
    assertDemoCeiling(input.staffId, "assign training to");
    await delay();
    const target = findStaff(input.staffId);
    if (!target) throw new Error("Staff member not found.");
    const track = trackById(input.trackId);
    if (!track) throw new Error("Unknown training track.");

    // Rank progression is enforced here, not only in the picker.
    const eligibility = checkModuleAssignable(track, target);
    if (!eligibility.ok) throw new Error(eligibility.reason ?? "This member cannot receive that training.");
    const allowed = new Set(assignableModules(track, target).map((module) => module.id));
    const requested = input.moduleIds.filter((moduleId) => allowed.has(moduleId));
    if (requested.length === 0) throw new Error("Select at least one module this member is eligible for.");
    if (requested.length !== input.moduleIds.length) throw new Error("One or more selected modules are outside this member's rank progression.");

    const dueDate = input.dueDate ? new Date(input.dueDate) : null;
    if (dueDate && Number.isNaN(dueDate.getTime())) throw new Error("Invalid due date.");
    const now = nowIso();
    const existing = getState().trainingAssignments.find((assignment) => assignment.staffId === target.id && assignment.trackId === track.id && assignment.status === "active" && assignment.moduleIds.join("|") === requested.join("|"));
    if (existing) {
      existing.dueDate = dueDate ? dueDate.toISOString() : null;
      existing.note = input.note;
      pushEvent(existing, "assigned", `Re-assigned with an updated deadline (${staffName(actor.id)})`, actor.id);
    } else {
      getState().trainingAssignments.unshift({
        id: uid("TA"), staffId: target.id, trackId: track.id, moduleIds: requested,
        assignedBy: actor.id, assignedAt: now, dueDate: dueDate ? dueDate.toISOString() : null, note: input.note,
        status: "active", completedAt: null, unassignedBy: null, unassignedAt: null, unassignReason: null,
        events: [{ id: uid("TAE"), kind: "assigned", at: now, actorId: actor.id, detail: `Assigned ${requested.length} module${requested.length === 1 ? "" : "s"} from “${track.title}”` }],
      });
    }

    for (const moduleId of requested) {
      const record = getOrCreate(target.id, moduleId);
      record.assignedBy = actor.id;
      record.dueDate = dueDate ? dueDate.toISOString() : null;
      // Reassignment restarts a finished module, matching the production API.
      if (record.status === "completed") {
        record.status = "in_progress";
        record.completedAt = null;
        record.score = null;
      }
    }
    pushNotification(target.id, "training", "Training assigned", `${staffName(actor.id)} assigned you ${requested.length} module${requested.length === 1 ? "" : "s"} from “${track.title}”.`, `/dashboard/training`);
    pushHistory({
      staffId: target.id, actorId: actor.id, type: "training", from: null, to: null,
      title: `Training assigned: ${track.title}`,
      note: `${requested.length} module(s) assigned by ${staffName(actor.id)}${dueDate ? `, due ${dueDate.toISOString().slice(0, 10)}` : ""}.`,
    });
    log(actor.id, "training.assigned", `Assigned ${track.title} to ${target.displayName}`, target.id);
    syncStaffProgress(target.id);
    commit();
    return clone(getState().trainingAssignments.filter((assignment) => assignment.staffId === target.id));
  },

  async unassign(assignmentId: string, reason: string) {
    const actor = requireActor();
    requireDemoPermissionAny("unassign:training", "manage:training");
    await delay();
    const assignment = getState().trainingAssignments.find((candidate) => candidate.id === assignmentId);
    if (!assignment) throw new Error("Assignment not found.");
    assertDemoCeiling(assignment.staffId, "unassign training from");
    if (assignment.status !== "active") throw new Error("That assignment is no longer active.");
    const trimmed = reason.trim();
    if (trimmed.length < 4) throw new Error("Give a short reason for removing this assignment.");
    assignment.status = "unassigned";
    assignment.unassignedBy = actor.id;
    assignment.unassignedAt = nowIso();
    assignment.unassignReason = trimmed;
    pushEvent(assignment, "unassigned", `Removed by ${staffName(actor.id)}: ${trimmed}`, actor.id);
    // Unstarted modules simply stop being assigned; completed work is history and stays.
    for (const moduleId of assignment.moduleIds) {
      const record = getState().trainingProgress.find((row) => row.staffId === assignment.staffId && row.moduleId === moduleId);
      if (record && record.status === "not_started" && !record.completedAt) {
        getState().trainingProgress = getState().trainingProgress.filter((row) => row !== record);
      } else if (record && record.status === "in_progress" && record.assignedBy === actor.id) {
        record.assignedBy = null;
        record.dueDate = null;
      }
    }
    const track = trackById(assignment.trackId);
    pushNotification(assignment.staffId, "training", "Training assignment removed", `${staffName(actor.id)} removed the assignment${track ? ` from “${track.title}”` : ""}.`, "/dashboard/training");
    pushHistory({
      staffId: assignment.staffId, actorId: actor.id, type: "training", from: null, to: null,
      title: `Training assignment removed${track ? `: ${track.title}` : ""}`, note: trimmed,
    });
    log(actor.id, "training.unassigned", `Removed a training assignment from ${staffName(assignment.staffId)}`, assignment.staffId, "warning");
    syncStaffProgress(assignment.staffId);
    commit();
  },

  async listAssignments(filter) {
    await delay();
    const actor = requireActor();
    const scoped = filter?.staffId ? filter.staffId : null;
    if (scoped && scoped !== actor.id) requireDemoPermissionAny("view:team_training", "view:training_builder", "assign:training", "manage:training");
    else if (!scoped) requireDemoPermissionAny("view:team_training", "view:training_builder", "assign:training", "manage:training");
    const rows = getState().trainingAssignments
      .filter((assignment) => (filter?.staffId ? assignment.staffId === filter.staffId : true))
      .filter((assignment) => (filter?.status ? assignment.status === filter.status : true))
      .filter((assignment) => (filter?.trackId ? assignment.trackId === filter.trackId : true));
    return clone(rows);
  },

  async listAssignmentLog(filter) {
    await delay();
    requireDemoPermissionAny("view:team_training", "view:training_builder", "assign:training", "manage:training");
    const rows = getState().trainingAssignments
      .filter((assignment) => (filter?.staffId ? assignment.staffId === filter.staffId : true))
      .filter((assignment) => (filter?.status ? assignment.status === filter.status : true))
      .map(assignmentRow);
    return clone(rows.sort((a, b) => b.assignment.assignedAt.localeCompare(a.assignment.assignedAt)));
  },

  async listCompletions(filter) {
    await delay();
    const actor = requireActor();
    if (filter?.staffId && filter.staffId !== actor.id) requireDemoPermissionAny("view:team_training", "view:training_builder", "view:team_standings");
    if (!filter?.staffId) requireDemoPermissionAny("view:team_training", "view:training_builder", "view:team_standings");
    const rows: TrainingProgressSummaryRow[] = [];
    for (const record of getState().trainingProgress) {
      if (record.status !== "completed") continue;
      if (filter?.staffId && record.staffId !== filter.staffId) continue;
      const found = moduleById(record.moduleId);
      if (!found) continue;
      rows.push({
        staffId: record.staffId,
        staff: findStaff(record.staffId) ?? null,
        track: { id: found.track.id, title: found.track.title, accent: found.track.accent, icon: found.track.icon },
        module: { id: found.module.id, title: found.module.title, type: found.module.type },
        status: record.status,
        score: record.score,
        completedAt: record.completedAt,
        assignedBy: record.assignedBy,
      });
    }
    return clone(rows.sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? "")));
  },

  async memberOverview(staffId): Promise<MemberTrainingOverview> {
    await delay();
    assertCanReadProgress(staffId);
    const staff = findStaff(staffId);
    if (!staff) throw new Error("Staff member not found.");
    const overview = memberTrainingOverview({
      staff,
      tracks: getState().trainingTracks,
      progress: getState().trainingProgress.filter((record) => record.staffId === staffId),
      assignments: getState().trainingAssignments.filter((assignment) => assignment.staffId === staffId),
    });
    return clone(overview);
  },

  /* ---------------- builder (Training Builder tool) ---------------- */

  async listCatalog() {
    await delay();
    requireDemoPermission("view:training_builder");
    return clone([...getState().trainingTracks].sort((a, b) => a.status.localeCompare(b.status) || a.order - b.order));
  },

  async saveTrack(input: TrainingTrackInput) {
    const actor = requireActor();
    requireDemoPermission(input.id ? "edit:training_tracks" : "create:training_tracks");
    await delay();
    if (input.status !== undefined) requireDemoPermission("publish:training_tracks");
    if (input.archived !== undefined) requireDemoPermission("archive:training_tracks");
    const state = getState();
    const title = input.title.trim();
    if (title.length < 4) throw new Error("Give the track a title of at least 4 characters.");
    const order = input.order ?? (state.trainingTracks.reduce((max, track) => Math.max(max, track.order), 0) + 1);
    if (input.id) {
      const existing = state.trainingTracks.find((track) => track.id === input.id);
      if (!existing) throw new Error("Track not found.");
      existing.title = title;
      existing.description = input.description?.trim() ?? existing.description;
      existing.icon = input.icon ?? existing.icon;
      existing.accent = input.accent ?? existing.accent;
      existing.requirement = input.requirement ?? existing.requirement;
      existing.eligibleStaffIds = input.eligibleStaffIds ?? existing.eligibleStaffIds;
      existing.order = order;
      existing.metadata = { ...existing.metadata, ...(input.metadata ?? {}) };
      existing.updatedAt = nowIso();
      existing.updatedBy = actor.id;
      buildTrackStatus(existing, input, actor.id, "track");
      log(actor.id, "training.track_updated", `Updated training track ${existing.title}`, actor.id);
      commit();
      return clone(existing);
    }
    const created: TrainingTrack = {
      id: input.id ?? `track-${uid("TR").toLowerCase()}`,
      title,
      description: input.description?.trim() ?? "",
      icon: input.icon ?? "rankJunior",
      accent: input.accent ?? "#a78bfa",
      requirement: input.requirement ?? { kind: "everyone" },
      eligibleStaffIds: input.eligibleStaffIds ?? [],
      status: input.status ?? "draft",
      order,
      metadata: input.metadata ?? {},
      createdAt: nowIso(), createdBy: actor.id, updatedAt: nowIso(), updatedBy: actor.id, archivedAt: null,
      modules: [],
    };
    state.trainingTracks.push(created);
    log(actor.id, "training.track_created", `Created training track ${created.title}`, actor.id);
    commit();
    return clone(created);
  },

  async saveModule(input: TrainingModuleInput) {
    const actor = requireActor();
    requireDemoPermission(input.id ? "edit:training_modules" : "create:training_modules");
    await delay();
    const state = getState();
    const track = state.trainingTracks.find((candidate) => candidate.id === input.trackId);
    if (!track) throw new Error("Track not found.");
    const title = input.title.trim();
    if (title.length < 4) throw new Error("Give the module a title of at least 4 characters.");
    const existing = input.id ? track.modules.find((module) => module.id === input.id) : undefined;
    if (input.id && !existing) throw new Error("Module not found.");
    if (input.status !== undefined || input.publish === true) requireDemoPermission("publish:training_modules");
    if (input.archived !== undefined) requireDemoPermission("archive:training_modules");

    const sections = (input.sections ?? existing?.sections ?? []).map((section, index) => ({
      id: section.id ?? `${input.id ?? `mod-${uid("MD").toLowerCase()}`}-s${index + 1}`,
      heading: section.heading ?? "",
      body: section.body ?? "",
    }));
    const quiz = input.quiz ?? existing?.quiz ?? [];
    const draft: TrainingModule = {
      id: input.id ?? `mod-${uid("MD").toLowerCase()}`,
      trackId: track.id,
      order: input.order ?? (track.modules.reduce((max, module) => Math.max(max, module.order), 0) + 1),
      title,
      description: input.description?.trim() ?? existing?.description ?? "",
      instructions: input.instructions?.trim() ?? existing?.instructions ?? "",
      type: input.type ?? existing?.type ?? "lesson",
      durationMinutes: 1,
      sections,
      quiz,
      passingScore: Math.min(100, Math.max(0, input.passingScore ?? existing?.passingScore ?? 70)),
      completionRule: input.completionRule ?? existing?.completionRule ?? "read",
      status: input.status ?? existing?.status ?? "draft",
      metadata: { ...(existing?.metadata ?? {}), ...(input.metadata ?? {}) },
      createdAt: existing?.createdAt ?? nowIso(),
      createdBy: existing?.createdBy ?? actor.id,
      updatedAt: nowIso(),
      updatedBy: actor.id,
      archivedAt: existing?.archivedAt ?? null,
    };
    // Duration always comes from the authored content.
    draft.durationMinutes = estimateModuleMinutes(draft);
    if (draft.type === "quiz" || draft.type === "assessment") {
      if (quiz.length === 0) throw new Error("Quizzes and assessments need at least one question.");
      for (const question of quiz) {
        if (question.options.length < 2) throw new Error("Every question needs at least two options.");
        if (question.answerIndex < 0 || question.answerIndex >= question.options.length) throw new Error("Every question needs a correct answer inside its options.");
      }
    }
    if (input.status === "published" || input.publish === true) draft.status = "published";
    if (input.archived === true) { draft.status = "archived"; draft.archivedAt = nowIso(); }
    if (input.archived === false && draft.status === "archived") { draft.status = "draft"; draft.archivedAt = null; }

    if (existing) Object.assign(existing, draft);
    else track.modules.push(draft);
    track.updatedAt = nowIso();
    track.updatedBy = actor.id;
    log(actor.id, existing ? "training.module_updated" : "training.module_created", `${existing ? "Updated" : "Created"} module ${draft.title}`, actor.id);
    commit();
    return clone(draft);
  },

  async setTrackStatus(trackId, status) {
    const actor = requireActor();
    requireDemoPermission(status === "archived" ? "archive:training_tracks" : "publish:training_tracks");
    await delay();
    const track = trackById(trackId);
    if (!track) throw new Error("Track not found.");
    if (status === "published" && track.modules.filter((module) => module.status === "published").length === 0) {
      throw new Error("Publish at least one module before publishing the track.");
    }
    track.status = status;
    track.archivedAt = status === "archived" ? nowIso() : null;
    track.updatedAt = nowIso();
    track.updatedBy = actor.id;
    log(actor.id, trackStatusAction(status), `${status === "archived" ? "Archived" : status === "published" ? "Published" : "Returned to draft"} track ${track.title}`, actor.id);
    commit();
    return clone(track);
  },

  async setModuleStatus(moduleId, status) {
    const actor = requireActor();
    requireDemoPermission(status === "archived" ? "archive:training_modules" : "publish:training_modules");
    await delay();
    const found = moduleById(moduleId);
    if (!found) throw new Error("Module not found.");
    found.module.status = status;
    found.module.archivedAt = status === "archived" ? nowIso() : null;
    found.module.updatedAt = nowIso();
    found.module.updatedBy = actor.id;
    found.track.updatedAt = nowIso();
    log(actor.id, moduleStatusAction(status), `${status === "archived" ? "Archived" : status === "published" ? "Published" : "Returned to draft"} module ${found.module.title}`, actor.id);
    commit();
    return clone(found.module);
  },

  async reorderTracks(ids) {
    const actor = requireActor();
    requireDemoPermission("edit:training_tracks");
    await delay();
    const state = getState();
    ids.forEach((id, index) => {
      const track = state.trainingTracks.find((candidate) => candidate.id === id);
      if (track) { track.order = index + 1; track.updatedAt = nowIso(); track.updatedBy = actor.id; }
    });
    commit();
    return clone([...state.trainingTracks].sort((a, b) => a.order - b.order));
  },

  async reorderModules(trackId, ids) {
    const actor = requireActor();
    requireDemoPermission("edit:training_modules");
    await delay();
    const track = trackById(trackId);
    if (!track) throw new Error("Track not found.");
    ids.forEach((id, index) => {
      const lesson = track.modules.find((candidate) => candidate.id === id);
      if (lesson) { lesson.order = index + 1; lesson.updatedAt = nowIso(); lesson.updatedBy = actor.id; }
    });
    track.updatedAt = nowIso();
    commit();
    return clone(track.modules.sort((a, b) => a.order - b.order));
  },

  async deleteTrack(trackId) {
    const actor = requireActor();
    requireDemoPermission("archive:training_tracks");
    await delay();
    const track = trackById(trackId);
    if (!track) throw new Error("Track not found.");
    const activeAssignments = getState().trainingAssignments.filter((assignment) => assignment.trackId === trackId && assignment.status === "active");
    if (activeAssignments.length > 0) throw new Error(`${activeAssignments.length} member(s) still have an active assignment from this track. Archive it instead, or remove those assignments first.`);
    getState().trainingTracks = getState().trainingTracks.filter((candidate) => candidate.id !== trackId);
    log(actor.id, "training.track_deleted", `Deleted training track ${track.title}`, actor.id, "warning");
    commit();
  },
};

function trackStatusAction(status: TrainingTrack["status"]): AuditAction {
  if (status === "published") return "training.track_published";
  if (status === "archived") return "training.track_archived";
  return "training.track_unpublished";
}

function moduleStatusAction(status: TrainingModule["status"]): AuditAction {
  if (status === "published") return "training.module_published";
  if (status === "archived") return "training.module_archived";
  return "training.module_unpublished";
}

/** Applies lifecycle transitions supplied on a track save. */
function buildTrackStatus(track: TrainingTrack, input: { status?: TrainingTrack["status"]; archived?: boolean }, actorId: string, label: string): void {
  if (input.archived === true) { track.status = "archived"; track.archivedAt = nowIso(); }
  else if (input.archived === false && track.status === "archived") { track.status = "draft"; track.archivedAt = null; }
  else if (input.status) { track.status = input.status; track.archivedAt = input.status === "archived" ? nowIso() : null; }
  track.updatedBy = actorId;
  track.updatedAt = nowIso();
  log(actorId, label === "track" ? "training.track_updated" : "training.module_updated", `Saved ${label} ${track.title}`, actorId);
}
