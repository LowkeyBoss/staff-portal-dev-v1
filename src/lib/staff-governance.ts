import { ICONS, type IconName } from "@/config/icons";
import type { HistoryEvent, HistoryEventType } from "./types";

export const STAFF_RECORD_TYPES = {
  // Disciplinary actions
  verbal_warning: "Verbal warning",
  formal_warning: "Formal warning",
  written_warning: "Written warning",
  final_warning: "Final warning",
  other_warning: "Other warning",
  // Tasks & assignments
  task_assigned: "Task assigned",
  task_completed: "Task completed",
  // Missed / overdue tasks
  missed_task: "Missed task",
  overdue_task: "Overdue task",
  // Performance
  performance_concern: "Performance concern",
  performance_improvement: "Performance improvement plan",
  // Conduct
  conduct_concern: "Conduct concern",
  // Policy
  policy_concern: "Policy concern",
  // Attendance / activity
  attendance_concern: "Attendance concern",
  activity_concern: "Activity concern",
  // Administrative actions
  probation: "Probation",
  suspension: "Suspension",
  demotion_restriction: "Demotion / restriction",
  administrative_action: "Other administrative action",
  // Recognition
  recognition: "Recognition / commendation",
  // Other internal records
  other_record: "Other internal record",
} as const;
export type InternalRecordType = keyof typeof STAFF_RECORD_TYPES;

/** Category → record types. Every type belongs to exactly one category; the
 * category drives filtering, grouping and the record's leading icon. */
export type InternalRecordCategory =
  | "disciplinary" | "tasks" | "missed_tasks" | "performance" | "conduct"
  | "policy" | "attendance" | "administrative" | "recognition" | "other";
export interface RecordCategoryMeta { label: string; icon: IconName; types: InternalRecordType[] }
export const RECORD_CATEGORIES: Record<InternalRecordCategory, RecordCategoryMeta> = {
  disciplinary: { label: "Disciplinary actions", icon: "procedureWarning", types: ["verbal_warning", "formal_warning", "written_warning", "final_warning", "other_warning"] },
  tasks: { label: "Tasks / assignments", icon: "eventEvaluation", types: ["task_assigned", "task_completed"] },
  missed_tasks: { label: "Missed / overdue tasks", icon: "statusPending", types: ["missed_task", "overdue_task"] },
  performance: { label: "Performance", icon: "historyStanding", types: ["performance_concern", "performance_improvement"] },
  conduct: { label: "Conduct", icon: "procedureEvidence", types: ["conduct_concern"] },
  policy: { label: "Policy", icon: "categoryPolicies", types: ["policy_concern"] },
  attendance: { label: "Attendance / activity", icon: "statusOnLeave", types: ["attendance_concern", "activity_concern"] },
  administrative: { label: "Administrative actions", icon: "procedureBan", types: ["probation", "suspension", "demotion_restriction", "administrative_action"] },
  recognition: { label: "Recognition", icon: "historyMilestone", types: ["recognition"] },
  other: { label: "Other internal records", icon: "inbox", types: ["other_record"] },
};

const CATEGORY_BY_TYPE = Object.entries(RECORD_CATEGORIES).flatMap(([category, meta]) =>
  meta.types.map((type) => [type, category] as const),
) as ReadonlyArray<readonly [InternalRecordType, InternalRecordCategory]>;

export function recordCategoryOf(type: InternalRecordType): InternalRecordCategory {
  return CATEGORY_BY_TYPE.find(([key]) => key === type)?.[1] ?? "other";
}

export const RECORD_SEVERITIES = ["low", "moderate", "high", "critical"] as const;
export type InternalRecordSeverity = typeof RECORD_SEVERITIES[number];
export type InternalRecordStatus = "open" | "resolved" | "archived";

/** Human labels + accessible tones for every severity. Stored values stay the
 * canonical slugs; UI must render these labels (never the raw slug). */
export const RECORD_SEVERITY_META: Record<InternalRecordSeverity, { label: string; tone: "info" | "warning" | "danger"; description: string }> = {
  low: { label: "Low", tone: "info", description: "Minor issue, recorded for awareness." },
  moderate: { label: "Medium", tone: "warning", description: "Meaningful concern with expectations to meet." },
  high: { label: "High", tone: "danger", description: "Serious issue with close follow-up." },
  critical: { label: "Critical", tone: "danger", description: "Severe issue; immediate action may be required." },
};

export interface InternalStaffRecord {
  id: string;
  staffId: string;
  type: InternalRecordType;
  title: string;
  severity: InternalRecordSeverity;
  description: string;
  occurredAt: string;
  createdBy: string;
  status: InternalRecordStatus;
  resolution: string | null;
  resolvedBy: string | null;
  resolvedAt: string | null;
  archivedAt: string | null;
  followUpAt: string | null;
  internalNotes: string;
  /** Legacy member-visible warning (StaffWarning.id) this record mirrors when it
   * was created from the Team Manager warning workflow. NULL otherwise. */
  sourceWarningId?: string | null;
  createdAt: string;
  updatedAt: string;
}
export type InternalRecordInput = Pick<InternalStaffRecord, "staffId" | "type" | "title" | "severity" | "description" | "occurredAt" | "followUpAt" | "internalNotes">;

/** Every Team Manager warning is filed twice on purpose: the legacy row powers
 * the member-visible acknowledgement workflow, and a private Staff Record powers
 * the restricted Staff Records tool. These maps are the single source of truth
 * for the mirror, shared by the production API, migration 0006 and the demo store. */
export const WARNING_RECORD_LINK: Record<"verbal" | "documented" | "final", { type: InternalRecordType; severity: InternalRecordSeverity }> = {
  verbal: { type: "verbal_warning", severity: "low" },
  documented: { type: "formal_warning", severity: "moderate" },
  final: { type: "final_warning", severity: "high" },
};

/** Mirror record id for a legacy warning id (idempotent by construction). */
export const warningMirrorId = (warningId: string): string => `pr-warn-${warningId}`;

/** Identical validation for the production API and demo service. The occurrence
 * time is never guessed from insertion order; callers must supply it. */
export function normalizeRecordInput(value: Record<string, unknown>): InternalRecordInput {
  const staffId = requiredText(value.staffId, "Staff member", 64);
  if (!Object.hasOwn(STAFF_RECORD_TYPES, value.type as string)) throw new Error("Choose a valid record type.");
  if (!RECORD_SEVERITIES.includes(value.severity as InternalRecordSeverity)) throw new Error("Choose a valid severity.");
  return {
    staffId,
    type: value.type as InternalRecordType,
    title: requiredText(value.title, "Title", 140),
    severity: value.severity as InternalRecordSeverity,
    description: requiredText(value.description, "Description", 8000),
    occurredAt: requiredDateTime(value.occurredAt, "Date and time").toISOString(),
    followUpAt: optionalDateTime(value.followUpAt, "Follow-up date")?.toISOString() ?? null,
    internalNotes: optionalText(value.internalNotes, "Internal notes", 8000),
  };
}

export function requiredText(value: unknown, label: string, max: number): string {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text || text.length > max) throw new Error(`${label} must be 1–${max} characters.`);
  return text;
}
export function optionalText(value: unknown, label: string, max: number): string {
  if (value == null) return "";
  if (typeof value !== "string" || value.length > max) throw new Error(`${label} must be at most ${max} characters.`);
  return value.trim();
}
export function requiredDateTime(value: unknown, label: string): Date {
  // Explicit timezone required for datetime; date-only means UTC midnight and
  // is accepted for optional follow-ups, never an invented event time.
  if (typeof value !== "string" || value.length > 40 || !/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value) || !/(Z|[+-]\d\d:\d\d)$/.test(value)) throw new Error(`${label} needs a valid time and timezone.`);
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error(`${label} is invalid.`);
  return date;
}
export function optionalDateTime(value: unknown, label: string): Date | null {
  if (value == null || value === "") return null;
  if (typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value)) {
    const date = new Date(`${value}T00:00:00.000Z`);
    if (date.toISOString().slice(0, 10) !== value) throw new Error(`${label} is invalid.`);
    return date;
  }
  return requiredDateTime(value, label);
}

/** Editable timeline event kinds, including the original automated kinds. */
export const HISTORY_TYPES: Record<HistoryEventType, { label: string; icon: IconName; hex: string }> = {
  added: { label: "Joined staff team", icon: "historyAdded", hex: "#a78bfa" },
  removed: { label: "Removed from staff", icon: "historyRemoved", hex: "#f87171" },
  promotion: { label: "Promotion", icon: "historyPromotion", hex: "#34d399" },
  demotion: { label: "Demotion", icon: "historyDemotion", hex: "#fbbf24" },
  standing_change: { label: "Standing change", icon: "historyStanding", hex: "#60a5fa" },
  leave: { label: "Left staff / leave", icon: "historyLeave", hex: "#38bdf8" },
  return: { label: "Returned to staff", icon: "historyReturn", hex: "#22d3ee" },
  milestone: { label: "Milestone", icon: "historyMilestone", hex: "#f472b6" },
  joined_server: { label: "Joined server", icon: "historyAdded", hex: "#a78bfa" },
  applied: { label: "Applied for staff", icon: "requestPromotion", hex: "#818cf8" },
  left_server: { label: "Left server", icon: "historyLeave", hex: "#fbbf24" },
  rejoined_server: { label: "Rejoined server", icon: "historyReturn", hex: "#22d3ee" },
  rejoined_staff: { label: "Rejoined staff", icon: "historyAdded", hex: "#34d399" },
  termination: { label: "Termination / removal", icon: "historyRemoved", hex: "#f87171" },
  award: { label: "Award", icon: "historyMilestone", hex: "#fbbf24" },
  mod_of_month: { label: "Mod of the Month", icon: "historyMilestone", hex: "#fbbf24" },
  training: { label: "Training / graduation", icon: "moduleAssessment", hex: "#34d399" },
  recognition: { label: "Recognition", icon: "sparkle", hex: "#f472b6" },
  custom: { label: "Custom event", icon: "historyMilestone", hex: "#a78bfa" },
};

/** Actual event date/time wins. Stable ID tie-breaker, never insertion order. */
export function newestHistoryFirst<T extends Pick<HistoryEvent, "date" | "id">>(events: readonly T[]): T[] {
  return [...events].sort((a, b) => Date.parse(b.date) - Date.parse(a.date) || b.id.localeCompare(a.id));
}

export interface HistoryInput {
  staffId: string;
  type: HistoryEventType;
  title: string;
  description: string;
  icon: IconName;
  date: string;
  timeKnown: boolean;
  reference: string | null;
  metadata: Record<string, string> | null;
}

export function normalizeHistoryInput(value: Record<string, unknown>): HistoryInput {
  const staffId = requiredText(value.staffId, "Staff member", 64);
  if (!Object.hasOwn(HISTORY_TYPES, value.type as string)) throw new Error("Choose a valid history event type.");
  const type = value.type as HistoryEventType;
  const icon = value.icon ?? HISTORY_TYPES[type].icon;
  // Timeline icons are keys of the shared dashboard icon registry — never
  // markup, emoji or untrusted image URLs.
  if (typeof icon !== "string" || !Object.hasOwn(ICONS, icon)) throw new Error("Choose a valid timeline icon.");
  if (typeof value.timeKnown !== "boolean") throw new Error("Specify whether the event time is known.");
  const date = value.timeKnown ? requiredDateTime(value.date, "Event date").toISOString() : (() => {
    const text = value.date;
    if (typeof text !== "string" || !/^\d{4}-\d\d-\d\d$/.test(text)) throw new Error("Provide the known event date without guessing a time.");
    const d = optionalDateTime(text, "Event date")!;
    return d.toISOString();
  })();
  const reference = value.reference ? optionalText(value.reference, "Reference", 500) : null;
  let metadata: Record<string, string> | null = null;
  if (value.metadata != null) {
    if (typeof value.metadata !== "object" || Array.isArray(value.metadata)) throw new Error("Metadata must be an object.");
    const pairs = Object.entries(value.metadata);
    if (pairs.length > 10 || pairs.some(([key, entry]) => key.length > 60 || typeof entry !== "string" || entry.length > 500)) throw new Error("Metadata has too many or invalid fields.");
    metadata = Object.fromEntries(pairs) as Record<string, string>;
  }
  return {
    staffId, type, icon: icon as IconName, date, timeKnown: value.timeKnown,
    title: requiredText(value.title, "Title", 140),
    description: optionalText(value.description, "Description", 4000),
    reference, metadata,
  };
}
