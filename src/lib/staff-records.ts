/**
 * Staff Records domain model.
 *
 * Staff Records are the formal, sensitive internal record of a staff member's
 * conduct and administrative history: warnings, concerns, corrective actions and
 * administrative decisions. They are deliberately separate from Staff History
 * (`src/lib/staff-history.ts`), which is the visible chronological story shown on
 * a profile, and they are gated by their own permission set.
 *
 * The type catalogue is data, not a union hard-coded into every switch: adding a
 * row to `STAFF_RECORD_TYPES` extends the tool, the API validation and the UI.
 */

import type { IconName } from "@/config/icons";
import type { StaffRecord, StaffRecordKind } from "./types";

/* ------------------------------------------------------------------ */
/*  Record types                                                       */
/* ------------------------------------------------------------------ */

export type StaffRecordType =
  /* Warnings */
  | "verbal_warning"
  | "formal_warning"
  | "written_warning"
  | "final_warning"
  | "other_warning"
  /* Concerns */
  | "performance_concern"
  | "conduct_concern"
  | "policy_violation"
  | "attendance_activity_concern"
  /* Administrative actions */
  | "coaching_corrective_action"
  | "probation"
  | "suspension"
  | "demotion_action"
  | "role_restriction"
  | "other_administrative_action";

export type StaffRecordFamily = "warning" | "concern" | "administrative";

export interface StaffRecordTypeMeta {
  id: StaffRecordType;
  label: string;
  description: string;
  family: StaffRecordFamily;
  /** Legacy coarse `kind` column used by the existing warnings pipeline. */
  kind: StaffRecordKind;
  icon: IconName;
  /** Severity preselected when this type is chosen. */
  defaultSeverity: StaffRecordSeverity;
}

/** Severity scale for staff management, least to most serious. */
export type StaffRecordSeverity = "informational" | "low" | "moderate" | "high" | "critical";

export interface StaffRecordSeverityMeta {
  id: StaffRecordSeverity;
  label: string;
  description: string;
  /** Ordering weight — higher is more serious. */
  weight: number;
  hex: string;
  tone: "neutral" | "info" | "warning" | "danger" | "success";
}

export const STAFF_RECORD_SEVERITIES: readonly StaffRecordSeverity[] = ["informational", "low", "moderate", "high", "critical"];

export const STAFF_RECORD_SEVERITY_META: Record<StaffRecordSeverity, StaffRecordSeverityMeta> = {
  informational: { id: "informational", label: "Informational", description: "Recorded for context. No expectation of corrective action.", weight: 0, hex: "#60a5fa", tone: "info" },
  low: { id: "low", label: "Low", description: "Minor issue, addressed informally.", weight: 1, hex: "#34d399", tone: "success" },
  moderate: { id: "moderate", label: "Moderate", description: "Notable issue requiring documented follow-up.", weight: 2, hex: "#fbbf24", tone: "warning" },
  high: { id: "high", label: "High", description: "Serious concern with formal expectations and a review date.", weight: 3, hex: "#fb923c", tone: "warning" },
  critical: { id: "critical", label: "Critical", description: "Conduct or performance incompatible with continued staff membership.", weight: 4, hex: "#f87171", tone: "danger" },
};

export const STAFF_RECORD_TYPES: readonly StaffRecordTypeMeta[] = [
  { id: "verbal_warning", label: "Verbal Warning", description: "A warning delivered verbally and recorded for the file.", family: "warning", kind: "warning", icon: "recordVerbal", defaultSeverity: "low" },
  { id: "formal_warning", label: "Formal Warning", description: "A documented formal warning placed on the staff member's record.", family: "warning", kind: "warning", icon: "recordFormal", defaultSeverity: "moderate" },
  { id: "written_warning", label: "Written Warning", description: "A written warning with documented expectations and a review date.", family: "warning", kind: "warning", icon: "recordWritten", defaultSeverity: "high" },
  { id: "final_warning", label: "Final Warning", description: "The last warning before removal from the staff team.", family: "warning", kind: "warning", icon: "recordFinal", defaultSeverity: "critical" },
  { id: "other_warning", label: "Other Warning", description: "A warning that does not fit the standard ladder.", family: "warning", kind: "warning", icon: "recordOther", defaultSeverity: "moderate" },
  { id: "performance_concern", label: "Performance Concern", description: "Documented concern about the quality or consistency of someone's work.", family: "concern", kind: "concern", icon: "concernPerformance", defaultSeverity: "moderate" },
  { id: "conduct_concern", label: "Conduct Concern", description: "Documented concern about behaviour toward members or staff.", family: "concern", kind: "concern", icon: "concernConduct", defaultSeverity: "high" },
  { id: "policy_violation", label: "Policy Violation", description: "A breach of a documented staff policy or procedure.", family: "concern", kind: "concern", icon: "concernPolicy", defaultSeverity: "high" },
  { id: "attendance_activity_concern", label: "Attendance / Activity Concern", description: "Absence, availability or activity falling short of expectations.", family: "concern", kind: "concern", icon: "concernAttendance", defaultSeverity: "moderate" },
  { id: "coaching_corrective_action", label: "Coaching / Corrective Action", description: "Structured coaching with agreed corrective steps.", family: "administrative", kind: "note", icon: "actionCoaching", defaultSeverity: "low" },
  { id: "probation", label: "Probation", description: "A formal improvement period with defined goals and a review date.", family: "administrative", kind: "note", icon: "actionProbation", defaultSeverity: "high" },
  { id: "suspension", label: "Suspension", description: "Temporary removal from staff duties.", family: "administrative", kind: "note", icon: "actionSuspension", defaultSeverity: "critical" },
  { id: "demotion_action", label: "Demotion Action", description: "A recorded demotion or reduction in responsibility.", family: "administrative", kind: "note", icon: "actionDemotion", defaultSeverity: "critical" },
  { id: "role_restriction", label: "Role Restriction", description: "Restrictions placed on the duties or areas this member may work in.", family: "administrative", kind: "note", icon: "actionRestriction", defaultSeverity: "moderate" },
  { id: "other_administrative_action", label: "Other Administrative Action", description: "Any other formal administrative decision recorded on file.", family: "administrative", kind: "note", icon: "actionAdministrative", defaultSeverity: "low" },
];

const TYPE_INDEX = new Map(STAFF_RECORD_TYPES.map((t) => [t.id, t]));

export function isStaffRecordType(value: unknown): value is StaffRecordType {
  return typeof value === "string" && TYPE_INDEX.has(value as StaffRecordType);
}
export function isStaffRecordSeverity(value: unknown): value is StaffRecordSeverity {
  return typeof value === "string" && (STAFF_RECORD_SEVERITIES as readonly string[]).includes(value);
}

export function recordTypeMeta(type: string | null | undefined): StaffRecordTypeMeta {
  return TYPE_INDEX.get((type ?? "") as StaffRecordType) ?? TYPE_INDEX.get("other_administrative_action")!;
}

export function severityMeta(severity: string | null | undefined): StaffRecordSeverityMeta {
  return STAFF_RECORD_SEVERITY_META[(severity ?? "") as StaffRecordSeverity] ?? STAFF_RECORD_SEVERITY_META.moderate;
}

/** The legacy warning ladder maps onto the new five-point severity scale. */
export function severityFromLegacyWarning(severity: string | null): StaffRecordSeverity {
  if (severity === "verbal") return "low";
  if (severity === "documented") return "moderate";
  if (severity === "final") return "critical";
  return "moderate";
}

export function severityToLegacyWarning(severity: StaffRecordSeverity): "verbal" | "documented" | "final" {
  if (severity === "low" || severity === "informational") return "verbal";
  if (severity === "critical" || severity === "high") return "final";
  return "documented";
}

/** Legacy rows (warning / concern / note) project onto a specific record type. */
export function recordTypeFromLegacy(kind: StaffRecordKind, severity: string | null): StaffRecordType {
  if (kind === "warning") {
    if (severity === "verbal") return "verbal_warning";
    if (severity === "documented") return "written_warning";
    if (severity === "final") return "final_warning";
    return "formal_warning";
  }
  if (kind === "concern") return "conduct_concern";
  return "other_administrative_action";
}

/* ------------------------------------------------------------------ */
/*  Lifecycle                                                          */
/* ------------------------------------------------------------------ */

export type StaffRecordLifecycle = "open" | "resolved";

export const STAFF_RECORD_STATUS_META: Record<StaffRecordLifecycle, { label: string; tone: "success" | "warning" | "info" | "neutral" }> = {
  open: { label: "Open", tone: "warning" },
  resolved: { label: "Resolved", tone: "success" },
};

export interface StaffRecordAttachment {
  id: string;
  label: string;
  /** Reference: a document id, an audit entry id, a ticket URL… never raw PII. */
  reference: string;
  note?: string | null;
  addedAt: string;
  addedBy?: string | null;
}

/** Free-text reason categories; kept configurable rather than enumerated. */
export const DEFAULT_RECORD_REASONS: readonly string[] = [
  "Communication",
  "Response times",
  "Moderation judgement",
  "Policy adherence",
  "Attendance / activity",
  "Team collaboration",
  "Member conduct",
  "Confidentiality",
  "Documentation quality",
  "Other",
];

/**
 * Fill the richer fields from the legacy columns so a row written before the
 * Staff Records tool existed still renders with a type, a severity level and a
 * sensible event date. Pure: safe to run on the server, in the demo store and
 * in the browser.
 */
export function normalizeStaffRecord(record: StaffRecord): StaffRecord {
  const recordType = isStaffRecordType(record.recordType) ? (record.recordType as StaffRecordType) : recordTypeFromLegacy(record.kind, record.severity);
  const severityLevel = isStaffRecordSeverity(record.severityLevel)
    ? (record.severityLevel as StaffRecordSeverity)
    : (record.severity ? severityFromLegacyWarning(record.severity) : recordTypeMeta(recordType).defaultSeverity);
  return {
    ...record,
    recordType,
    severityLevel,
    occurredAt: record.occurredAt ?? record.createdAt,
    occurredHasTime: record.occurredHasTime ?? false,
    followUpAt: record.followUpAt ?? record.reviewAt ?? null,
    internalNotes: record.internalNotes ?? "",
    attachments: Array.isArray(record.attachments) ? record.attachments : [],
    updatedAt: record.updatedAt ?? record.createdAt,
  };
}

/* ------------------------------------------------------------------ */
/*  Pure helpers shared by the UI, the mock service and the API         */
/* ------------------------------------------------------------------ */

/** When the incident happened — falls back to the creation timestamp. */
export function staffRecordOccurredAt(record: Pick<StaffRecord, "occurredAt" | "createdAt">): string {
  return record.occurredAt ?? record.createdAt;
}

export function isRecordArchived(record: Pick<StaffRecord, "archivedAt">): boolean {
  return !!record.archivedAt;
}

export type StaffRecordSort = "occurred_desc" | "occurred_asc" | "severity_desc" | "severity_asc" | "type_asc" | "staff_asc" | "updated_desc";

/**
 * Sorting is explicit and total: the final tiebreak is the record id so the
 * order is deterministic for equal timestamps (two records saved in the same
 * second must not swap places between renders or between server and client).
 */
export function sortStaffRecords<T extends StaffRecord>(records: readonly T[], sort: StaffRecordSort = "occurred_desc"): T[] {
  const time = (r: T) => new Date(staffRecordOccurredAt(r)).getTime() || 0;
  const updated = (r: T) => new Date(r.updatedAt ?? r.createdAt).getTime() || 0;
  const list = [...records];
  const byId = (a: T, b: T) => String(a.id).localeCompare(String(b.id));
  switch (sort) {
    case "occurred_asc":
      return list.sort((a, b) => time(a) - time(b) || byId(a, b));
    case "severity_desc":
      return list.sort((a, b) => severityMeta(b.severityLevel).weight - severityMeta(a.severityLevel).weight || time(b) - time(a) || byId(a, b));
    case "severity_asc":
      return list.sort((a, b) => severityMeta(a.severityLevel).weight - severityMeta(b.severityLevel).weight || time(b) - time(a) || byId(a, b));
    case "type_asc":
      return list.sort((a, b) => recordTypeMeta(a.recordType).label.localeCompare(recordTypeMeta(b.recordType).label) || time(b) - time(a) || byId(a, b));
    case "staff_asc":
      return list.sort((a, b) => String(a.staffId).localeCompare(String(b.staffId)) || time(b) - time(a) || byId(a, b));
    case "updated_desc":
      return list.sort((a, b) => updated(b) - updated(a) || byId(a, b));
    case "occurred_desc":
    default:
      return list.sort((a, b) => time(b) - time(a) || byId(a, b));
  }
}

/** Records the viewer is allowed to see in the management tool. */
export function matchesRecordQuery(record: StaffRecord, query: string, staffName?: string | null): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    record.title,
    record.body ?? "",
    record.resolutionNote ?? "",
    record.internalNotes ?? "",
    record.reasonCategory ?? "",
    recordTypeMeta(record.recordType).label,
    severityMeta(record.severityLevel).label,
    staffName ?? "",
    record.staffId,
  ].join(" ").toLowerCase();
  return haystack.includes(q);
}
