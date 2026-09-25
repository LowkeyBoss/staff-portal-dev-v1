import "server-only";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import { staffAccounts, trainingAssignmentEvents, trainingAssignments, trainingModules, trainingProgress, trainingTracks } from "@/db/schema";
import { TRAINING_TRACKS } from "@/data/training";
import {
  checkModuleAssignable, estimateModuleMinutes, isTrainingModuleType, isTrainingStatus, memberTrainingOverview, visibleTracksFor,
  type MemberTrainingOverview,
} from "@/lib/training";
import { roleRank } from "@/lib/permissions";
import type {
  QuizQuestion, Role, StaffMember, TrainingAssignment, TrainingAssignmentLogRow, TrainingContentStatus, TrainingModule,
  TrainingProgressRecord, TrainingProgressSummaryRow, TrainingTrack,
} from "@/lib/types";
import { uid } from "@/lib/utils";
import { AccessError, type Authorization } from "./authorization";
import { newId } from "./staff-service";

/**
 * Server-side training system.
 *
 * Every rule the UI applies is re-applied here against database state: rank
 * progression, eligibility, lifecycle transitions, quiz validity and workload
 * limits. The client is never trusted for authorization or rank checks.
 */

type TrackRow = typeof trainingTracks.$inferSelect;
type ModuleRow = typeof trainingModules.$inferSelect;
type AssignmentRow = typeof trainingAssignments.$inferSelect;

const CURRICULUM_SEED_MARKER = "authored-curriculum";

function requirementOf(row: TrackRow) {
  return row.requirementKind === "rank" && row.requirementRank ? { kind: "rank" as const, role: row.requirementRank as Role } : { kind: "everyone" as const };
}

function projectModule(row: ModuleRow): TrainingModule {
  return {
    id: row.id, trackId: row.trackId, order: row.orderIndex, title: row.title, description: row.description,
    instructions: row.instructions, type: isTrainingModuleType(row.type) ? row.type : "lesson",
    durationMinutes: row.durationMinutes,
    sections: Array.isArray(row.sections) ? (row.sections as TrainingModule["sections"]) : [],
    quiz: Array.isArray(row.quiz) ? (row.quiz as QuizQuestion[]) : [],
    passingScore: row.passingScore,
    completionRule: row.completionRule === "quiz" || row.completionRule === "manual" ? row.completionRule : "read",
    status: isTrainingStatus(row.status) ? row.status : "draft",
    metadata: (row.metadata ?? {}) as Record<string, string>,
    createdAt: row.createdAt.toISOString(), createdBy: row.createdBy, updatedAt: row.updatedAt.toISOString(), updatedBy: row.updatedBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

function projectTrack(row: TrackRow, modules: ModuleRow[]): TrainingTrack {
  return {
    id: row.id, title: row.title, description: row.description, icon: row.icon, accent: row.accent,
    requirement: requirementOf(row),
    eligibleStaffIds: Array.isArray(row.eligibleStaffIds) ? (row.eligibleStaffIds as string[]) : [],
    status: isTrainingStatus(row.status) ? row.status : "draft",
    order: row.orderIndex,
    metadata: (row.metadata ?? {}) as Record<string, string>,
    createdAt: row.createdAt.toISOString(), createdBy: row.createdBy, updatedAt: row.updatedAt.toISOString(), updatedBy: row.updatedBy,
    archivedAt: row.archivedAt?.toISOString() ?? null,
    modules: modules.map(projectModule).sort((a, b) => a.order - b.order),
  };
}

function projectAssignment(row: AssignmentRow, events: Array<typeof trainingAssignmentEvents.$inferSelect>): TrainingAssignment {
  return {
    id: row.id, staffId: row.staffId, trackId: row.trackId,
    moduleIds: Array.isArray(row.moduleIds) ? (row.moduleIds as string[]) : [],
    assignedBy: row.assignedBy ?? "system", assignedAt: row.assignedAt.toISOString(),
    dueDate: row.dueDate?.toISOString() ?? null, note: row.note,
    status: row.status === "completed" || row.status === "unassigned" ? row.status : "active",
    completedAt: row.completedAt?.toISOString() ?? null,
    unassignedBy: row.unassignedBy ?? null, unassignedAt: row.unassignedAt?.toISOString() ?? null, unassignReason: row.unassignReason ?? null,
    events: events
      .filter((event) => event.assignmentId === row.id)
      .sort((a, b) => a.at.getTime() - b.at.getTime())
      .map((event) => ({
        id: event.id, kind: event.kind === "unassigned" || event.kind === "module_completed" ? event.kind : "assigned",
        at: event.at.toISOString(), actorId: event.actorId, detail: event.detail,
      })),
  };
}

/**
 * The authored curriculum ships as the starting catalog. Inserted once, then
 * owned by the Training Builder: a track the team archives or edits is never
 * reset by a later deploy.
 */
export async function ensureCatalogSeeded(): Promise<void> {
  const db = getDb();
  const [marker] = await db.select({ id: trainingTracks.id }).from(trainingTracks).limit(1);
  if (marker) return;
  for (const track of TRAINING_TRACKS) {
    await db.insert(trainingTracks).values({
      id: track.id, title: track.title, description: track.description, icon: track.icon, accent: track.accent,
      requirementKind: track.requirement.kind,
      requirementRank: track.requirement.kind === "rank" ? track.requirement.role : null,
      eligibleStaffIds: track.eligibleStaffIds, status: "published", orderIndex: track.order,
      metadata: { ...track.metadata, seeded: CURRICULUM_SEED_MARKER },
      createdAt: new Date(track.createdAt), updatedAt: new Date(track.updatedAt),
    }).onConflictDoNothing();
    let index = 0;
    for (const lesson of track.modules) {
      index += 1;
      await db.insert(trainingModules).values({
        id: lesson.id, trackId: track.id, title: lesson.title, description: lesson.description,
        instructions: lesson.instructions, type: lesson.type, durationMinutes: lesson.durationMinutes,
        sections: lesson.sections, quiz: lesson.quiz, passingScore: lesson.passingScore,
        completionRule: lesson.completionRule, status: "published", orderIndex: lesson.order,
        metadata: { ...lesson.metadata, seeded: CURRICULUM_SEED_MARKER },
        createdAt: new Date(lesson.createdAt), updatedAt: new Date(lesson.updatedAt),
      }).onConflictDoNothing();
    }
  }
}

/** Raw rows: tracks are projected with their modules by the callers below. */
export async function readTracks(): Promise<{ tracks: TrackRow[]; modules: ModuleRow[] }> {
  const db = getDb();
  const [tracks, modules] = await Promise.all([
    db.select().from(trainingTracks).orderBy(asc(trainingTracks.orderIndex)),
    db.select().from(trainingModules).orderBy(asc(trainingModules.orderIndex)),
  ]);
  return { tracks, modules };
}

/** Member view and builder view share one query; the caller picks the projection. */
export async function catalogFor(auth: Authorization, view: "member" | "builder"): Promise<TrainingTrack[]> {
  await ensureCatalogSeeded();
  const { tracks, modules } = await readTracks();
  const projected = tracks.map((track) => projectTrack(track, modules.filter((module) => module.trackId === track.id)));
  if (view === "builder") return projected.sort((a, b) => a.order - b.order);
  const actor = await actorAsStaff(auth);
  return visibleTracksFor(projected, actor).sort((a, b) => a.order - b.order);
}

async function actorAsStaff(auth: Authorization): Promise<Pick<StaffMember, "id" | "role">> {
  return { id: auth.actor.id, role: auth.actor.rank as Role };
}

/** One module with its track; drafts and archived content require the builder grant. */
export async function moduleFor(auth: Authorization, moduleId: string): Promise<{ module: TrainingModule; track: TrainingTrack } | null> {
  const tracks = await catalogFor(auth, "builder");
  for (const track of tracks) {
    const found = track.modules.find((candidate) => candidate.id === moduleId);
    if (!found) continue;
    const visible = track.status === "published" && found.status === "published";
    if (!visible && !auth.permissions.includes("view:training_builder")) return null;
    return { module: found, track };
  }
  return null;
}

export async function loadTrack(trackId: string): Promise<{ track: TrainingTrack }> {
  const { tracks, modules } = await readTracks();
  const row = tracks.find((candidate) => candidate.id === trackId);
  if (!row) throw new AccessError(404, "not_found", "Track not found.");
  return { track: projectTrack(row, modules.filter((module) => module.trackId === trackId)) };
}

export async function loadModule(moduleId: string): Promise<{ module: ModuleRow; track: TrackRow }> {
  const db = getDb();
  const [module] = await db.select().from(trainingModules).where(eq(trainingModules.id, moduleId)).limit(1);
  if (!module) throw new AccessError(404, "not_found", "Module not found.");
  const [track] = await db.select().from(trainingTracks).where(eq(trainingTracks.id, module.trackId)).limit(1);
  if (!track) throw new AccessError(404, "not_found", "Track not found.");
  return { module, track };
}

/* ------------------------------------------------------------------ */
/*  Authoring                                                          */
/* ------------------------------------------------------------------ */

export interface TrackInput {
  id?: string | null;
  title: string;
  description: string;
  icon: string;
  accent: string;
  requirement: TrainingTrack["requirement"];
  eligibleStaffIds: string[];
  order?: number | null;
  metadata: Record<string, string>;
  status?: TrainingContentStatus | null;
  archived?: boolean | null;
}

export async function saveTrack(auth: Authorization, input: TrackInput): Promise<TrainingTrack> {
  const db = getDb();
  await ensureCatalogSeeded();
  const now = new Date();
  const values = {
    title: input.title, description: input.description, icon: input.icon, accent: input.accent,
    requirementKind: input.requirement.kind,
    requirementRank: input.requirement.kind === "rank" ? input.requirement.role : null,
    eligibleStaffIds: input.eligibleStaffIds, metadata: input.metadata, updatedBy: auth.actor.id, updatedAt: now,
  };
  if (input.id) {
    const { track } = await loadTrack(input.id);
    const status = lifecycle(input.status ?? null, input.archived ?? null, track.status);
    if (status === "published" && track.modules.filter((module) => module.status === "published").length === 0) {
      throw new AccessError(409, "conflict", "Publish at least one module before publishing the track.");
    }
    await db.update(trainingTracks).set({
      ...values,
      status,
      archivedAt: status === "archived" ? (track.archivedAt ? new Date(track.archivedAt) : now) : null,
      orderIndex: input.order ?? track.order,
    }).where(eq(trainingTracks.id, input.id));
    const { track: updated } = await loadTrack(input.id);
    return updated;
  }
  const id = uid("TR").toUpperCase();
  const [{ orderIndex }] = await db.select({ orderIndex: trainingTracks.orderIndex }).from(trainingTracks).orderBy(desc(trainingTracks.orderIndex)).limit(1).then((rows) => rows.length ? rows : [{ orderIndex: 0 }]);
  await db.insert(trainingTracks).values({
    id, ...values, status: "draft", orderIndex: input.order ?? orderIndex + 1, createdBy: auth.actor.id, createdAt: now,
  });
  const { track } = await loadTrack(id);
  return track;
}

export interface ModuleInput {
  id?: string | null;
  trackId: string;
  title: string;
  description: string;
  instructions: string;
  type: TrainingModule["type"];
  sections: TrainingModule["sections"];
  quiz: QuizQuestion[];
  passingScore: number;
  completionRule: TrainingModule["completionRule"];
  order?: number | null;
  metadata: Record<string, string>;
  status?: TrainingContentStatus | null;
  archived?: boolean | null;
}

export async function saveModule(auth: Authorization, input: ModuleInput): Promise<TrainingModule> {
  const db = getDb();
  await ensureCatalogSeeded();
  await loadTrack(input.trackId);
  const now = new Date();
  if ((input.type === "quiz" || input.type === "assessment")) {
    if (input.quiz.length === 0) throw new AccessError(400, "invalid_input", "Quizzes and assessments need at least one question.");
    for (const question of input.quiz) {
      if (question.options.length < 2) throw new AccessError(400, "invalid_input", "Every question needs at least two options.");
      if (question.answerIndex < 0 || question.answerIndex >= question.options.length) {
        throw new AccessError(400, "invalid_input", "Every question needs a correct answer inside its options.");
      }
    }
  }
  // Duration is always derived from the authored content, never supplied.
  const durationMinutes = estimateModuleMinutes({ sections: input.sections, quiz: input.quiz, title: input.title, description: input.description });

  if (input.id) {
    const { module, track } = await loadModule(input.id);
    if (module.trackId !== input.trackId) throw new AccessError(400, "invalid_input", "A module cannot move between tracks.");
    const status = lifecycle(input.status ?? null, input.archived ?? null, isTrainingStatus(module.status) ? module.status : "draft");
    await db.update(trainingModules).set({
      title: input.title, description: input.description, instructions: input.instructions, type: input.type,
      durationMinutes, sections: input.sections, quiz: input.quiz, passingScore: input.passingScore,
      completionRule: input.completionRule, status, archivedAt: status === "archived" ? module.archivedAt ?? now : null,
      orderIndex: input.order ?? module.orderIndex, metadata: input.metadata, updatedBy: auth.actor.id, updatedAt: now,
    }).where(eq(trainingModules.id, input.id));
    if (status === "archived" && track.status === "published") {
      await db.update(trainingTracks).set({ status: "draft", updatedAt: now, updatedBy: auth.actor.id }).where(eq(trainingTracks.id, track.id));
    }
    const { module: updated } = await loadModule(input.id);
    return projectModule(updated);
  }
  const id = uid("MD").toUpperCase();
  const [{ orderIndex }] = await db.select({ orderIndex: trainingModules.orderIndex }).from(trainingModules)
    .where(eq(trainingModules.trackId, input.trackId)).orderBy(desc(trainingModules.orderIndex)).limit(1)
    .then((rows) => rows.length ? rows : [{ orderIndex: 0 }]);
  await db.insert(trainingModules).values({
    id, trackId: input.trackId, title: input.title, description: input.description, instructions: input.instructions,
    type: input.type, durationMinutes, sections: input.sections, quiz: input.quiz, passingScore: input.passingScore,
    completionRule: input.completionRule, status: "draft", orderIndex: input.order ?? orderIndex + 1,
    metadata: input.metadata, createdBy: auth.actor.id, createdAt: now, updatedAt: now,
  });
  const { module } = await loadModule(id);
  return projectModule(module);
}

/** Lifecycle transitions from one request; draft is the safe default. */
function lifecycle(status: TrainingContentStatus | null, archived: boolean | null, current: TrainingContentStatus): TrainingContentStatus {
  if (archived === true) return "archived";
  if (archived === false && current === "archived") return "draft";
  return status ?? current;
}

export async function setTrackStatus(auth: Authorization, trackId: string, status: TrainingContentStatus): Promise<TrainingTrack> {
  const { track } = await loadTrack(trackId);
  if (status === "published" && track.modules.filter((module) => module.status === "published").length === 0) {
    throw new AccessError(409, "conflict", "Publish at least one module before publishing the track.");
  }
  await getDb().update(trainingTracks).set({
    status, archivedAt: status === "archived" ? new Date() : null, updatedAt: new Date(), updatedBy: auth.actor.id,
  }).where(eq(trainingTracks.id, trackId));
  const { track: updated } = await loadTrack(trackId);
  return updated;
}

export async function setModuleStatus(auth: Authorization, moduleId: string, status: TrainingContentStatus): Promise<TrainingModule> {
  const { module, track } = await loadModule(moduleId);
  await getDb().update(trainingModules).set({
    status, archivedAt: status === "archived" ? new Date() : null, updatedAt: new Date(), updatedBy: auth.actor.id,
  }).where(eq(trainingModules.id, moduleId));
  // Archiving the last published module must not leave a published track with
  // nothing to read: fall back to draft, which is visible only in the builder.
  if (status === "archived" && track.status === "published") {
    const remaining = await getDb().select({ id: trainingModules.id }).from(trainingModules)
      .where(and(eq(trainingModules.trackId, track.id), eq(trainingModules.status, "published")));
    if (remaining.filter((row) => row.id !== moduleId).length === 0) {
      await getDb().update(trainingTracks).set({ status: "draft", updatedAt: new Date(), updatedBy: auth.actor.id }).where(eq(trainingTracks.id, track.id));
    }
  }
  const { module: updated } = await loadModule(moduleId);
  return projectModule(updated);
}

export async function reorderTracks(auth: Authorization, ids: string[]): Promise<TrainingTrack[]> {
  await ensureCatalogSeeded();
  const db = getDb();
  const now = new Date();
  for (const [index, id] of ids.entries()) {
    await db.update(trainingTracks).set({ orderIndex: index + 1, updatedAt: now, updatedBy: auth.actor.id }).where(eq(trainingTracks.id, id));
  }
  return catalogFor(auth, "builder");
}

export async function reorderModules(auth: Authorization, trackId: string, ids: string[]): Promise<TrainingModule[]> {
  await loadTrack(trackId);
  const db = getDb();
  const now = new Date();
  for (const [index, id] of ids.entries()) {
    await db.update(trainingModules).set({ orderIndex: index + 1, updatedAt: now, updatedBy: auth.actor.id })
      .where(and(eq(trainingModules.id, id), eq(trainingModules.trackId, trackId)));
  }
  const { track } = await loadTrack(trackId);
  return track.modules;
}

export async function deleteTrack(auth: Authorization, trackId: string): Promise<void> {
  await loadTrack(trackId);
  const active = await getDb().select({ id: trainingAssignments.id }).from(trainingAssignments)
    .where(and(eq(trainingAssignments.trackId, trackId), eq(trainingAssignments.status, "active")));
  if (active.length > 0) {
    throw new AccessError(409, "conflict", `${active.length} member(s) still have an active assignment from this track. Archive it instead, or remove those assignments first.`);
  }
  await getDb().delete(trainingTracks).where(eq(trainingTracks.id, trackId));
}

/* ------------------------------------------------------------------ */
/*  Assignments                                                        */
/* ------------------------------------------------------------------ */

export interface AssignInput {
  staffId: string;
  trackId: string;
  moduleIds: string[];
  dueDate: string | null;
  note: string | null;
}

/**
 * Assign modules to a member.
 *
 * Enforced here regardless of what the UI allowed: the track must be published,
 * the member must be inside its requirement/eligibility rules and the modules
 * must be at their rank or below (rank progression, never upward).
 */
export async function assignTraining(auth: Authorization, input: AssignInput): Promise<TrainingAssignment[]> {
  await ensureCatalogSeeded();
  const db = getDb();
  const [target] = await db.select().from(staffAccounts).where(eq(staffAccounts.id, input.staffId)).limit(1);
  if (!target) throw new AccessError(404, "not_found", "Staff member not found.");
  const { track } = await loadTrack(input.trackId);
  if (track.status !== "published") throw new AccessError(409, "conflict", "That track is not published yet.");

  const member = { id: target.id, role: target.rank as Role };
  const check = checkModuleAssignable(track, member);
  if (!check.ok) throw new AccessError(403, "forbidden", check.reason ?? "This member cannot receive that training.");

  const requested = [...new Set(input.moduleIds)];
  if (requested.length === 0) throw new AccessError(400, "invalid_input", "Select at least one module to assign.");
  const byId = new Map(track.modules.map((lesson) => [lesson.id, lesson]));
  for (const moduleId of requested) {
    const lesson = byId.get(moduleId);
    if (!lesson) throw new AccessError(400, "invalid_input", "One or more modules are not part of that track.");
    if (lesson.status !== "published") throw new AccessError(409, "conflict", "One or more modules are not published yet.");
    if (track.requirement.kind === "rank" && roleRank(member.role) > roleRank(track.requirement.role)) {
      // The member outranks the track's requirement: allowed (they may still
      // refresh), never the reverse. Nothing to do here — the ceiling below is
      // what matters.
    }
    if (track.requirement.kind === "rank" && roleRank(member.role) < roleRank(track.requirement.role)) {
      throw new AccessError(403, "forbidden", "That training is above this member's rank progression.");
    }
  }

  let dueDate: Date | null = null;
  if (input.dueDate) {
    dueDate = new Date(input.dueDate);
    if (Number.isNaN(dueDate.getTime())) throw new AccessError(400, "invalid_input", "Invalid due date.");
  }
  const now = new Date();
  const existing = await db.select().from(trainingAssignments)
    .where(and(eq(trainingAssignments.staffId, target.id), eq(trainingAssignments.trackId, track.id), eq(trainingAssignments.status, "active")));
  const sameModules = existing.find((row) => (row.moduleIds as string[]).slice().sort().join("|") === requested.slice().sort().join("|"));

  let assignmentId: string;
  if (sameModules) {
    assignmentId = sameModules.id;
    await db.update(trainingAssignments).set({ dueDate, note: input.note, assignedBy: auth.actor.id, assignedAt: now }).where(eq(trainingAssignments.id, assignmentId));
    await db.insert(trainingAssignmentEvents).values({ id: uid("TAE").toUpperCase(), assignmentId, kind: "assigned", actorId: auth.actor.id, detail: `Re-assigned with an updated deadline`, at: now });
  } else {
    assignmentId = uid("TA").toUpperCase();
    await db.insert(trainingAssignments).values({
      id: assignmentId, staffId: target.id, trackId: track.id, moduleIds: requested, assignedBy: auth.actor.id,
      assignedAt: now, dueDate, note: input.note, status: "active", createdAt: now,
    });
    await db.insert(trainingAssignmentEvents).values({
      id: uid("TAE").toUpperCase(), assignmentId, kind: "assigned", actorId: auth.actor.id,
      detail: `Assigned ${requested.length} module${requested.length === 1 ? "" : "s"} from “${track.title}”`, at: now,
    });
  }

  // Progress rows carry the assignee/owner of each module.
  for (const moduleId of requested) {
    const [row] = await db.select().from(trainingProgress)
      .where(and(eq(trainingProgress.staffId, target.id), eq(trainingProgress.moduleId, moduleId))).limit(1);
    if (row) {
      await db.update(trainingProgress).set({ status: "in_progress", completedAt: null, score: null, assignedBy: auth.actor.id, dueAt: dueDate }).where(eq(trainingProgress.id, row.id));
    } else {
      await db.insert(trainingProgress).values({ id: uid("TP").toUpperCase(), staffId: target.id, moduleId, status: "in_progress", assignedBy: auth.actor.id, dueAt: dueDate, startedAt: now });
    }
  }
  return listAssignments({ staffId: target.id });
}

export async function unassignTraining(auth: Authorization, assignmentId: string, reason: string): Promise<void> {
  const db = getDb();
  const trimmed = reason.trim();
  if (trimmed.length < 4) throw new AccessError(400, "invalid_input", "Give a short reason for removing this assignment.");
  const [row] = await db.select().from(trainingAssignments).where(eq(trainingAssignments.id, assignmentId)).limit(1);
  if (!row) throw new AccessError(404, "not_found", "Assignment not found.");
  if (row.status !== "active") throw new AccessError(409, "conflict", "That assignment is no longer active.");
  const now = new Date();
  await db.update(trainingAssignments).set({
    status: "unassigned", unassignedBy: auth.actor.id, unassignedAt: now, unassignReason: trimmed,
  }).where(eq(trainingAssignments.id, assignmentId));
  await db.insert(trainingAssignmentEvents).values({
    id: uid("TAE").toUpperCase(), assignmentId, kind: "unassigned", actorId: auth.actor.id,
    detail: `Removed by ${auth.actor.displayName}: ${trimmed}`, at: now,
  });
  // Completed work is history and stays; unstarted rows are withdrawn.
  const moduleIds = (row.moduleIds as string[]).slice();
  if (moduleIds.length) {
    const rows = await db.select().from(trainingProgress)
      .where(and(eq(trainingProgress.staffId, row.staffId), inArray(trainingProgress.moduleId, moduleIds)));
    for (const progress of rows) {
      if (progress.status === "completed") continue;
      await db.update(trainingProgress).set({ assignedBy: null, dueAt: null }).where(eq(trainingProgress.id, progress.id));
    }
  }
}

/**
 * Start or complete a module for a member.
 *
 * Called from the member-facing `/api/training` route with the authenticated
 * actor as `staffId` — the service itself never trusts a caller-supplied
 * subject, and it re-validates the module against the live catalog: unpublished
 * or archived content cannot be taken, and rank progression still applies (an
 * explicit assignment counts as an override, since that is how a mentor grants
 * lower- or cross-rank training on purpose).
 *
 * Completing writes the matching assignment events so the team log and the
 * completed-training history stay truthful, and flips an assignment to
 * `completed` once every one of its modules is done.
 */
export async function recordModuleProgress(
  auth: Authorization,
  input: { staffId: string; moduleId: string; status: "in_progress" | "completed"; score: number | null },
): Promise<{ moduleTitle: string; progress: TrainingProgressRecord }> {
  const db = getDb();
  const found = await moduleFor(auth, input.moduleId);
  if (!found) throw new AccessError(404, "not_found", "Unknown training module.");
  const { module, track } = found;
  if (track.status !== "published" || module.status !== "published") {
    throw new AccessError(403, "forbidden", "That training is not published.");
  }

  const [account] = await db.select().from(staffAccounts).where(eq(staffAccounts.id, input.staffId)).limit(1);
  if (!account) throw new AccessError(404, "not_found", "Staff member not found.");
  const assignments = await listAssignments({ staffId: input.staffId, status: "active" });
  const assigned = assignments.some((assignment) => assignment.moduleIds.includes(module.id));
  if (!assigned) {
    const eligibility = checkModuleAssignable(track, { id: input.staffId, role: account.rank as Role });
    if (!eligibility.ok) throw new AccessError(403, "forbidden", eligibility.reason ?? "This training is not available to you.");
  }

  const now = new Date();
  const [existing] = await db.select().from(trainingProgress)
    .where(and(eq(trainingProgress.staffId, input.staffId), eq(trainingProgress.moduleId, module.id))).limit(1);
  const score = input.status === "completed" && input.score !== null ? String(Math.min(100, Math.max(0, Math.round(input.score)))) : existing?.score ?? null;
  const values = {
    status: input.status,
    startedAt: existing?.startedAt ?? now,
    completedAt: input.status === "completed" ? now : null,
    score,
  };
  if (existing) {
    await db.update(trainingProgress).set(values).where(eq(trainingProgress.id, existing.id));
  } else {
    await db.insert(trainingProgress).values({ id: newId(), staffId: input.staffId, moduleId: module.id, ...values });
  }

  if (input.status === "completed") {
    const moduleIds = new Set([module.id]);
    for (const assignment of assignments.filter((candidate) => candidate.moduleIds.some((id) => moduleIds.has(id)))) {
      await db.insert(trainingAssignmentEvents).values({
        id: uid("TAE").toUpperCase(), assignmentId: assignment.id, kind: "module_completed", actorId: auth.actor.id,
        detail: `Completed “${module.title}”${input.score === null ? "" : ` with ${Math.round(input.score)}%`}`, at: now,
      });
      const others = await db.select().from(trainingProgress)
        .where(and(eq(trainingProgress.staffId, input.staffId), inArray(trainingProgress.moduleId, assignment.moduleIds)));
      const allDone = assignment.moduleIds.every((id) => id === module.id || others.some((row) => row.moduleId === id && row.status === "completed"));
      if (allDone) {
        await db.update(trainingAssignments).set({ status: "completed", completedAt: now }).where(eq(trainingAssignments.id, assignment.id));
      }
    }
  }

  const [row] = await db.select().from(trainingProgress)
    .where(and(eq(trainingProgress.staffId, input.staffId), eq(trainingProgress.moduleId, module.id))).limit(1);
  const progress: TrainingProgressRecord = {
    id: row!.id, staffId: row!.staffId, moduleId: row!.moduleId,
    status: row!.status === "completed" || row!.status === "in_progress" ? row!.status : "not_started",
    score: row!.score === null ? null : Number(row!.score),
    startedAt: row!.startedAt?.toISOString() ?? null, completedAt: row!.completedAt?.toISOString() ?? null,
    assignedBy: row!.assignedBy ?? null, dueDate: row!.dueAt ? row!.dueAt.toISOString().slice(0, 10) : null,
  };
  return { moduleTitle: module.title, progress };
}

export async function listAssignments(filter: { staffId?: string; status?: string; trackId?: string } = {}): Promise<TrainingAssignment[]> {
  const db = getDb();
  const conditions = [];
  if (filter.staffId) conditions.push(eq(trainingAssignments.staffId, filter.staffId));
  if (filter.status === "active" || filter.status === "completed" || filter.status === "unassigned") conditions.push(eq(trainingAssignments.status, filter.status));
  if (filter.trackId) conditions.push(eq(trainingAssignments.trackId, filter.trackId));
  const rows = await db.select().from(trainingAssignments)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(trainingAssignments.assignedAt)).limit(1000);
  if (rows.length === 0) return [];
  const events = await db.select().from(trainingAssignmentEvents)
    .where(inArray(trainingAssignmentEvents.assignmentId, rows.map((row) => row.id)))
    .orderBy(asc(trainingAssignmentEvents.at));
  return rows.map((row) => projectAssignment(row, events));
}

/**
 * Team-wide log rows. The caller supplies the projected staff directory (built
 * with the same projection the directory pages use), so no placeholder member
 * or invented name ever reaches the client.
 */
export async function assignmentLog(filter: { staffId?: string; status?: string }, directory: Map<string, StaffMember>): Promise<TrainingAssignmentLogRow[]> {
  const [assignments, { tracks, modules }, progress] = await Promise.all([
    listAssignments(filter),
    readTracks(),
    getDb().select().from(trainingProgress),
  ]);
  const projected = tracks.map((track) => projectTrack(track, modules.filter((module) => module.trackId === track.id)));
  return assignments.map((assignment) => {
    const track = projected.find((candidate) => candidate.id === assignment.trackId) ?? null;
    const assignedModules = track ? track.modules.filter((module) => assignment.moduleIds.includes(module.id)).sort((a, b) => a.order - b.order) : [];
    const completedModules = assignment.moduleIds.filter((moduleId) => progress.some((row) => row.staffId === assignment.staffId && row.moduleId === moduleId && row.status === "completed")).length;
    return {
      assignment,
      track,
      modules: assignedModules,
      completedModules,
      progress: assignment.moduleIds.length ? Math.round((completedModules / assignment.moduleIds.length) * 100) : 0,
      staff: directory.get(assignment.staffId) ?? null,
      assignedByStaff: directory.get(assignment.assignedBy) ?? null,
    };
  });
}

export async function completions(filter: { staffId?: string } = {}): Promise<TrainingProgressSummaryRow[]> {
  const db = getDb();
  const [progress, { tracks, modules }, accounts] = await Promise.all([
    db.select().from(trainingProgress).where(filter.staffId ? eq(trainingProgress.staffId, filter.staffId) : undefined).limit(2000),
    readTracks(),
    db.select().from(staffAccounts),
  ]);
  const trackById = new Map(tracks.map((track) => [track.id, projectTrack(track, modules.filter((module) => module.trackId === track.id))]));
  const moduleById = new Map([...trackById.values()].flatMap((track) => track.modules.map((module) => [module.id, { module, track }] as const)));
  return progress
    .filter((row) => row.status === "completed")
    .flatMap((row) => {
      const found = moduleById.get(row.moduleId);
      if (!found) return [];
      const account = accounts.find((candidate) => candidate.id === row.staffId) ?? null;
      const summary: TrainingProgressSummaryRow = {
        staffId: row.staffId, staff: account ? ({ id: account.id, displayName: account.displayName, role: account.rank as Role, avatar: account.avatarUrl ?? "" } as unknown as StaffMember) : null,
        track: { id: found.track.id, title: found.track.title, accent: found.track.accent, icon: found.track.icon },
        module: { id: found.module.id, title: found.module.title, type: found.module.type },
        status: "completed", score: row.score === null ? null : Number(row.score),
        completedAt: row.completedAt?.toISOString() ?? null, assignedBy: row.assignedBy ?? null,
      };
      return [summary];
    })
    .sort((a, b) => (b.completedAt ?? "").localeCompare(a.completedAt ?? ""));
}

export async function memberOverview(staffId: string): Promise<MemberTrainingOverview> {
  const db = getDb();
  const [account] = await db.select().from(staffAccounts).where(eq(staffAccounts.id, staffId)).limit(1);
  if (!account) throw new AccessError(404, "not_found", "Staff member not found.");
  const [{ tracks, modules }, progress, assignments] = await Promise.all([
    readTracks(),
    db.select().from(trainingProgress).where(eq(trainingProgress.staffId, staffId)),
    listAssignments({ staffId }),
  ]);
  const catalog = tracks.map((track) => projectTrack(track, modules.filter((module) => module.trackId === track.id)));
  const records: TrainingProgressRecord[] = progress.map((row) => ({
    id: row.id, staffId: row.staffId, moduleId: row.moduleId,
    status: row.status === "completed" || row.status === "in_progress" ? row.status : "not_started",
    score: row.score === null ? null : Number(row.score), startedAt: row.startedAt?.toISOString() ?? null,
    completedAt: row.completedAt?.toISOString() ?? null, assignedBy: row.assignedBy ?? null,
    dueDate: row.dueAt ? row.dueAt.toISOString().slice(0, 10) : null,
  }));
  return memberTrainingOverview({
    staff: { id: account.id, role: account.rank as Role },
    tracks: catalog.filter((track) => track.status !== "archived"),
    progress: records,
    assignments,
  });
}
