import type { IconName } from "@/config/icons";
import type { HistoryEvent, HistoryEventType } from "./types";

export const STAFF_RECORD_TYPES = {
  verbal_warning: "Verbal warning",
  formal_warning: "Formal warning",
  written_warning: "Written warning",
  final_warning: "Final warning",
  other_warning: "Other warning",
  performance_concern: "Performance concern",
  conduct_concern: "Conduct concern",
  policy_concern: "Policy concern",
  probation: "Probation",
  suspension: "Suspension",
  demotion_restriction: "Demotion / restriction",
  administrative_action: "Other administrative action",
} as const;
export type InternalRecordType = keyof typeof STAFF_RECORD_TYPES;
export const RECORD_SEVERITIES = ["low", "moderate", "high", "critical"] as const;
export type InternalRecordSeverity = typeof RECORD_SEVERITIES[number];
export type InternalRecordStatus = "open" | "resolved" | "archived";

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
  createdAt: string;
  updatedAt: string;
}
export type InternalRecordInput = Pick<InternalStaffRecord, "staffId" | "type" | "title" | "severity" | "description" | "occurredAt" | "followUpAt" | "internalNotes">;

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
  // Timeline icons are registry keys, never markup or untrusted image URLs.
  const validIcons = Object.values(HISTORY_TYPES).map((item) => item.icon);
  if (typeof icon !== "string" || !validIcons.includes(icon as IconName)) throw new Error("Choose a valid timeline icon.");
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
