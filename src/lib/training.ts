/**
 * Training system policy — shared by the demo services, the API routes, the
 * trainee-facing training centre, the mentorship console and the Training
 * Builder. Everything here is pure so the same rules can be exercised directly
 * from tests and from both service layers.
 *
 * Two independent rules must never be confused:
 *  - Who may RECEIVE content: rank progression. A member can be assigned their
 *    own rank and lower only — never a higher rank, and never anything the
 *    actor cannot administer (`assertCeiling` in the service layers).
 *  - Who may AUTHOR content: the Training Builder permissions.
 */
import type {
  QuizQuestion, Role, StaffMember, TrainingAssignment, TrainingContentStatus, TrainingModule, TrainingModuleType,
  TrainingProgressRecord, TrainingRequirement, TrainingTrack,
} from "./types";
import { readingMinutes } from "./documents";
import { ROLE_META, roleRank } from "./permissions";
import { shiftHue } from "./color";

/* ------------------------------------------------------------------ */
/*  Module types (extensible registry)                                 */
/* ------------------------------------------------------------------ */

export interface TrainingModuleTypeMeta {
  id: TrainingModuleType;
  label: string;
  description: string;
  /** Modules of this type carry quiz questions. */
  quiz: boolean;
  /** Modules of this type are graded against `passingScore`. */
  graded: boolean;
  /** Default completion rule for new modules of this type. */
  completionRule: TrainingModule["completionRule"];
}

export const TRAINING_MODULE_TYPES: readonly TrainingModuleTypeMeta[] = [
  { id: "lesson", label: "Lesson", description: "Guided reading with practical steps.", quiz: false, graded: false, completionRule: "read" },
  { id: "article", label: "Article", description: "Reference material readers work through at their own pace.", quiz: false, graded: false, completionRule: "read" },
  { id: "quiz", label: "Quiz", description: "Short knowledge check with an automatic score.", quiz: true, graded: true, completionRule: "quiz" },
  { id: "assessment", label: "Assessment", description: "Scenario-based assessment that ends a track.", quiz: true, graded: true, completionRule: "quiz" },
];

const MODULE_TYPE_IDS = new Set<string>(TRAINING_MODULE_TYPES.map((type) => type.id));

/** Unknown module types fail closed to `lesson` instead of rendering nothing. */
export function trainingModuleTypeMeta(type: string | null | undefined): TrainingModuleTypeMeta {
  const known = typeof type === "string" && MODULE_TYPE_IDS.has(type) ? (type as TrainingModuleType) : "lesson";
  return TRAINING_MODULE_TYPES.find((entry) => entry.id === known) ?? TRAINING_MODULE_TYPES[0]!;
}

export function isTrainingModuleType(value: unknown): value is TrainingModuleType {
  return typeof value === "string" && MODULE_TYPE_IDS.has(value);
}

export const TRAINING_STATUSES: readonly TrainingContentStatus[] = ["draft", "published", "archived"];

export function isTrainingStatus(value: unknown): value is TrainingContentStatus {
  return typeof value === "string" && (TRAINING_STATUSES as readonly string[]).includes(value);
}

/* ------------------------------------------------------------------ */
/*  Content-derived duration                                           */
/* ------------------------------------------------------------------ */

/**
 * Estimated completion time derived from the module's own content with the
 * portal's shared reading-time model (200 wpm, minimum one minute). Quiz
 * prompts, options and explanations count as reading too, so a knowledge check
 * is never estimated at zero.
 */
export function estimateModuleMinutes(input: { sections?: Array<{ heading?: string; body?: string }>; quiz?: QuizQuestion[]; title?: string; description?: string; instructions?: string }): number {
  const prose = [
    input.title ?? "",
    input.description ?? "",
    input.instructions ?? "",
    ...(input.sections ?? []).flatMap((section) => [section.heading ?? "", section.body ?? ""]),
    ...(input.quiz ?? []).flatMap((question) => [question.prompt ?? "", ...(question.options ?? []), question.explanation ?? ""]),
  ].join("\n");
  return Math.max(1, readingMinutes(prose));
}

/** Recomputes every module's duration after an edit; returns the same object when nothing changed. */
export function withDerivedDurations(modules: TrainingModule[]): TrainingModule[] {
  return modules.map((module) => {
    const durationMinutes = estimateModuleMinutes(module);
    return durationMinutes === module.durationMinutes ? module : { ...module, durationMinutes };
  });
}

/* ------------------------------------------------------------------ */
/*  Eligibility & rank progression                                     */
/* ------------------------------------------------------------------ */

/** `null` means "no rank requirement" (everyone). */
export function requiredRank(track: Pick<TrainingTrack, "requirement">): Role | null {
  return track.requirement?.kind === "rank" ? track.requirement.role : null;
}

export function requirementLabel(track: Pick<TrainingTrack, "requirement">): string {
  const role = requiredRank(track);
  return role ? `${roleLabel(role)} and above` : "Everyone";
}

function roleLabel(role: Role): string {
  // Canonical rank labels come from the rank registry — never re-derive them
  // from the id (the old "Mod" → "Moderator" replace turned "Moderator" into
  // "Moderatorerator").
  return ROLE_META[role]?.label ?? role.replace(/_/g, " ").replace(/\b\w/g, (character) => character.toUpperCase());
}

/** Rank requirement satisfied, ignoring explicit person eligibility. */
export function meetsRankRequirement(track: Pick<TrainingTrack, "requirement">, staffRole: Role | null | undefined): boolean {
  const role = requiredRank(track);
  if (!role) return true;
  if (!staffRole) return false;
  return roleRank(staffRole) >= roleRank(role);
}

/**
 * Whether a member may receive this track. A rank requirement is met at that
 * rank and above; below it, only an explicit per-person eligibility entry
 * (configured in the Training Builder) grants access.
 */
export function isEligibleForTrack(track: Pick<TrainingTrack, "requirement" | "eligibleStaffIds">, staff: Pick<StaffMember, "id" | "role"> | null | undefined): boolean {
  if (!staff) return false;
  if ((track.eligibleStaffIds ?? []).includes(staff.id)) return true;
  return meetsRankRequirement(track, staff.role);
}

/**
 * Rank-progression check used by every assignment path: a member may only be
 * assigned content at their own rank or lower. Explicit eligibility is the one
 * documented, permission-controlled exception and is evaluated by
 * `isEligibleForTrack` instead.
 */
export function isWithinRankProgression(track: Pick<TrainingTrack, "requirement">, staffRole: Role | null | undefined): boolean {
  const role = requiredRank(track);
  if (!role) return true;
  if (!staffRole) return false;
  return roleRank(role) <= roleRank(staffRole);
}

export interface AssignabilityCheck {
  ok: boolean;
  reason: string | null;
}

/**
 * The single assignment rule shared by the UI and the service layers.
 * `explicitEligibility` is `true` for the audited per-person exception.
 */
export function checkModuleAssignable(track: Pick<TrainingTrack, "requirement" | "eligibleStaffIds" | "status">, staff: Pick<StaffMember, "id" | "role"> | null | undefined): AssignabilityCheck {
  if (!staff) return { ok: false, reason: "Staff member not found." };
  if (track.status === "archived") return { ok: false, reason: "This track is archived. Restore it in the Training Builder first." };
  if (isWithinRankProgression(track, staff.role)) return { ok: true, reason: null };
  if ((track.eligibleStaffIds ?? []).includes(staff.id)) return { ok: true, reason: null };
  const role = requiredRank(track)!;
  return { ok: false, reason: `Rank progression: ${roleLabel(role)} training is only available from ${roleLabel(role)} upward. ${roleLabel(staff.role)} members receive their own rank and lower.` };
}

/** Modules of a track a member may receive right now. */
export function assignableModules(track: TrainingTrack, staff: Pick<StaffMember, "id" | "role"> | null | undefined): TrainingModule[] {
  if (!staff) return [];
  if (track.status === "archived") return [];
  const allowed = checkModuleAssignable(track, staff).ok;
  return allowed ? track.modules.filter((module) => module.status !== "archived").sort(byModuleOrder) : [];
}

export function byModuleOrder(a: TrainingModule, b: TrainingModule): number {
  return a.order - b.order || a.title.localeCompare(b.title);
}

export function byTrackOrder(a: TrainingTrack, b: TrainingTrack): number {
  return a.order - b.order || a.title.localeCompare(b.title);
}

/** Accent used by the rank-gradient shells; falls back to the default accent.
 * Returns a true two-stop gradient (accent + hue-shifted companion) so gradients
 * render as animated gradients, not a single static color.
 */
export function trackAccentVars(track: Pick<TrainingTrack, "accent">): Record<string, string> {
  const accent = /^#[0-9a-fA-F]{6}$/.test(track.accent ?? "") ? track.accent! : "#a78bfa";
  return { "--rank": accent, "--rank-2": shiftHue(accent, 28) };
}

export const TRACK_STATUS_META: Record<TrainingContentStatus, { label: string; tone: "success" | "warning" | "neutral"; description: string }> = {
  draft: { label: "Draft", tone: "warning", description: "Only visible in the Training Builder." },
  published: { label: "Published", tone: "success", description: "Visible in the Training Center, Mentorship console and profiles." },
  archived: { label: "Archived", tone: "neutral", description: "Hidden from members; restorable from the Training Builder." },
};

/* ------------------------------------------------------------------ */
/*  Visibility                                                         */
/* ------------------------------------------------------------------ */

/** Normal members see published tracks they are eligible for. Archived and draft never appear. */
export function visibleTracksFor(tracks: TrainingTrack[], staff: Pick<StaffMember, "id" | "role"> | null | undefined, options: { includeDrafts?: boolean } = {}): TrainingTrack[] {
  if (!staff) return [];
  return tracks
    .filter((track) => (options.includeDrafts ? track.status !== "archived" : track.status === "published"))
    .filter((track) => isEligibleForTrack(track, staff))
    .map((track) => ({ ...track, modules: track.modules.filter((module) => (options.includeDrafts ? module.status !== "archived" : module.status === "published")).sort(byModuleOrder) }))
    .filter((track) => track.modules.length > 0)
    .sort(byTrackOrder);
}

/** Archived content stays visible in the management tool only. */
export function builderTracks(tracks: TrainingTrack[]): TrainingTrack[] {
  return [...tracks].sort((a, b) => a.status.localeCompare(b.status) || byTrackOrder(a, b));
}

/* ------------------------------------------------------------------ */
/*  Member progress                                                    */
/* ------------------------------------------------------------------ */

export interface MemberTrainingOverview {
  /** Modules the member has finished. */
  completed: Array<{ track: TrainingTrack; module: TrainingModule; record: TrainingProgressRecord }>;
  /** Modules at the member's rank or below that are not finished. */
  required: Array<{ track: TrainingTrack; module: TrainingModule; record: TrainingProgressRecord | null; assigned: boolean }>;
  /** Active assignments. */
  assigned: Array<{ track: TrainingTrack; module: TrainingModule; record: TrainingProgressRecord | null; assignment: TrainingAssignment }>;
  /** Everything the member could not currently receive (rank lock), for transparency. */
  locked: Array<{ track: TrainingTrack; module: TrainingModule }>;
  progress: number;
}

/**
 * Everything the console needs about one member: what is finished, what is
 * outstanding at their rank, what is currently assigned and what is still
 * locked by rank progression.
 */
export function memberTrainingOverview(input: {
  staff: Pick<StaffMember, "id" | "role"> | null | undefined;
  tracks: TrainingTrack[];
  progress: TrainingProgressRecord[];
  assignments: TrainingAssignment[];
}): MemberTrainingOverview {
  const { staff, tracks, progress, assignments } = input;
  const recordFor = (moduleId: string) => progress.find((record) => record.moduleId === moduleId) ?? null;
  const activeAssignments = assignments.filter((assignment) => assignment.status === "active");
  const assignedModuleIds = new Set(activeAssignments.flatMap((assignment) => assignment.moduleIds));
  const completed: MemberTrainingOverview["completed"] = [];
  const required: MemberTrainingOverview["required"] = [];
  const assigned: MemberTrainingOverview["assigned"] = [];
  const locked: MemberTrainingOverview["locked"] = [];
  let available = 0;

  for (const track of tracks) {
    if (track.status === "archived") continue;
    const withinProgression = isWithinRankProgression(track, staff?.role);
    const eligible = isEligibleForTrack(track, staff);
    for (const lesson of [...track.modules].sort(byModuleOrder)) {
      if (lesson.status === "archived") continue;
      const record = recordFor(lesson.id);
      if (record?.status === "completed") {
        completed.push({ track, module: lesson, record });
        available += 1;
        continue;
      }
      if (!withinProgression) {
        locked.push({ track, module: lesson });
        continue;
      }
      available += 1;
      if (!eligible) {
        locked.push({ track, module: lesson });
        continue;
      }
      if (assignedModuleIds.has(lesson.id)) {
        const assignment = activeAssignments.find((candidate) => candidate.moduleIds.includes(lesson.id))!;
        assigned.push({ track, module: lesson, record, assignment });
      } else {
        required.push({ track, module: lesson, record, assigned: false });
      }
    }
  }

  const completedCount = completed.length;
  return {
    completed,
    required,
    assigned,
    locked,
    progress: available ? Math.round((completedCount / available) * 100) : 0,
  };
}

/* ------------------------------------------------------------------ */
/*  Assignment log helpers                                             */
/* ------------------------------------------------------------------ */

export function assignmentProgress(assignment: TrainingAssignment, progress: TrainingProgressRecord[]): number {
  if (assignment.moduleIds.length === 0) return 0;
  const done = assignment.moduleIds.filter((moduleId) => progress.some((record) => record.moduleId === moduleId && record.status === "completed")).length;
  return Math.round((done / assignment.moduleIds.length) * 100);
}

export const ASSIGNMENT_STATUS_LABEL: Record<TrainingAssignment["status"], string> = {
  active: "Assigned",
  completed: "Completed",
  unassigned: "Unassigned",
};

/** Rank-aware module selection used by the assignment modals. */
export function moduleSelectionFor(track: TrainingTrack, staff: Pick<StaffMember, "id" | "role"> | null | undefined): TrainingModule[] {
  return assignableModules(track, staff);
}
