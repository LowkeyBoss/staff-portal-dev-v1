/**
 * Staff History domain model.
 *
 * Staff History is the chronological story of a person's relationship with Pride
 * Haven and the staff team: joining, applications, promotions, awards, departures
 * and returns. It is intentionally separate from Staff Records (the disciplinary
 * file) and is shown on the member's profile.
 *
 * Ordering rule for the whole product — enforced here, in the API and in the UI:
 * **newest → oldest**, by the stored event date, with a deterministic tiebreak
 * (creation time, then id) so two events at the same instant never swap places.
 */

import type { IconName } from "@/config/icons";

export type StaffHistoryEventType =
  | "joined_pride_haven"
  | "applied_moderator"
  | "applied_staff"
  | "staff_application_submitted"
  | "joined_staff_team"
  | "promoted_junior_moderator"
  | "promoted_moderator"
  | "promoted_senior_moderator"
  | "promoted_admin"
  | "promoted_owner"
  | "promotion"
  | "demotion"
  | "demoted"
  | "role_change"
  | "left_staff_team"
  | "rejoined_staff_team"
  | "left_server"
  | "rejoined_server"
  | "removed_from_server"
  | "terminated_from_staff"
  | "resigned"
  | "placed_on_leave"
  | "returned_from_leave"
  | "standing_change"
  | "award_received"
  | "mod_of_the_month"
  | "staff_milestone"
  | "recognition"
  | "training_completed"
  | "junior_mod_graduation"
  | "other";

export interface StaffHistoryTypeMeta {
  id: StaffHistoryEventType;
  label: string;
  description: string;
  /** Default icon — the author may always override it per entry. */
  icon: IconName;
  /** Marker tint used by the timeline. */
  hex: string;
  group: "Membership" | "Applications" | "Progression" | "Recognition" | "Development" | "Other";
}

/**
 * Event catalogue. Adding an entry here extends the manager, the API validation
 * and the profile timeline without touching any component.
 */
export const STAFF_HISTORY_EVENT_TYPES: readonly StaffHistoryTypeMeta[] = [
  { id: "joined_pride_haven", label: "Joined Pride Haven", description: "The member first joined the Pride Haven server.", icon: "historyAdded", hex: "#a78bfa", group: "Membership" },
  { id: "left_server", label: "Left Server", description: "The member left the Pride Haven server.", icon: "historyLeftServer", hex: "#94a3b8", group: "Membership" },
  { id: "rejoined_server", label: "Rejoined Server", description: "The member returned to the Pride Haven server.", icon: "historyRejoinedServer", hex: "#22d3ee", group: "Membership" },
  { id: "removed_from_server", label: "Removed from Server", description: "The member was removed from the Pride Haven server.", icon: "historyRemovedServer", hex: "#f87171", group: "Membership" },

  { id: "applied_moderator", label: "Applied for Moderator", description: "Submitted an application to become a moderator.", icon: "historyAppliedModerator", hex: "#60a5fa", group: "Applications" },
  { id: "applied_staff", label: "Applied for Staff", description: "Submitted an application to join the staff team.", icon: "historyAppliedStaff", hex: "#60a5fa", group: "Applications" },
  { id: "staff_application_submitted", label: "Staff Application Submitted", description: "A staff application was received and logged.", icon: "historyApplication", hex: "#38bdf8", group: "Applications" },

  { id: "joined_staff_team", label: "Joined Staff Team", description: "The member joined the Pride Haven staff team.", icon: "historyJoinedStaff", hex: "#34d399", group: "Progression" },
  { id: "promoted_junior_moderator", label: "Promoted to Junior Moderator", description: "Promotion to Junior Moderator.", icon: "historyPromotion", hex: "#34d399", group: "Progression" },
  { id: "promoted_moderator", label: "Promoted to Moderator", description: "Promotion to Moderator.", icon: "historyPromotion", hex: "#34d399", group: "Progression" },
  { id: "promoted_senior_moderator", label: "Promoted to Senior Moderator", description: "Promotion to Senior Moderator.", icon: "historyPromotion2", hex: "#22c55e", group: "Progression" },
  { id: "promoted_admin", label: "Promoted to Admin", description: "Promotion to Administrator.", icon: "historyPromotion2", hex: "#f472b6", group: "Progression" },
  { id: "promoted_owner", label: "Promoted to Owner", description: "Promotion to Owner.", icon: "rankOwner", hex: "#f5b942", group: "Progression" },
  { id: "promotion", label: "Promotion", description: "A promotion that is not one of the standard rank steps.", icon: "historyPromotion", hex: "#34d399", group: "Progression" },
  { id: "demotion", label: "Demotion", description: "A reduction in rank or responsibility.", icon: "historyDemotion", hex: "#fbbf24", group: "Progression" },
  { id: "demoted", label: "Demoted", description: "The member was demoted from their role.", icon: "historyDemotion2", hex: "#fbbf24", group: "Progression" },
  { id: "role_change", label: "Role Change", description: "A lateral move or change of responsibilities.", icon: "historyRoleChange", hex: "#818cf8", group: "Progression" },
  { id: "left_staff_team", label: "Left Staff Team", description: "The member stepped down from the staff team.", icon: "historyLeftStaff", hex: "#94a3b8", group: "Progression" },
  { id: "rejoined_staff_team", label: "Rejoined Staff Team", description: "The member returned to the staff team.", icon: "historyRejoinedStaff", hex: "#22d3ee", group: "Progression" },
  { id: "terminated_from_staff", label: "Terminated from Staff Team", description: "The member was removed from the staff team.", icon: "historyTerminated", hex: "#f87171", group: "Progression" },
  { id: "resigned", label: "Resigned", description: "The member resigned from their position.", icon: "historyResigned", hex: "#fb923c", group: "Progression" },
  { id: "placed_on_leave", label: "Placed on Leave", description: "The member started a period of leave.", icon: "historyLeave", hex: "#38bdf8", group: "Progression" },
  { id: "returned_from_leave", label: "Returned from Leave", description: "The member returned from a period of leave.", icon: "historyReturn", hex: "#22d3ee", group: "Progression" },
  { id: "standing_change", label: "Standing Change", description: "A recorded change of performance standing.", icon: "historyStanding", hex: "#60a5fa", group: "Progression" },

  { id: "award_received", label: "Award Received", description: "Recognition in the form of a formal award.", icon: "historyAward", hex: "#f5b942", group: "Recognition" },
  { id: "mod_of_the_month", label: "Mod of the Month", description: "Named Moderator of the Month.", icon: "historyModOfMonth", hex: "#f472b6", group: "Recognition" },
  { id: "recognition", label: "Recognition", description: "Positive recognition recorded on the member's history.", icon: "historyRecognition", hex: "#fbbf24", group: "Recognition" },
  { id: "staff_milestone", label: "Staff Milestone", description: "A service or contribution milestone.", icon: "historyMilestone2", hex: "#a78bfa", group: "Recognition" },

  { id: "training_completed", label: "Training Completed", description: "Completed a training module or track.", icon: "historyTraining", hex: "#38bdf8", group: "Development" },
  { id: "junior_mod_graduation", label: "Junior Mod Graduation", description: "Graduated from the Junior Moderator Academy.", icon: "historyJuniorGraduation", hex: "#34d399", group: "Development" },

  { id: "other", label: "Other", description: "Any other event worth recording on this member's history.", icon: "historyMilestone", hex: "#94a3b8", group: "Other" },
];

const TYPE_INDEX = new Map(STAFF_HISTORY_EVENT_TYPES.map((t) => [t.id, t]));

export function isStaffHistoryEventType(value: unknown): value is StaffHistoryEventType {
  return typeof value === "string" && TYPE_INDEX.has(value as StaffHistoryEventType);
}

export function historyTypeMeta(type: string | null | undefined): StaffHistoryTypeMeta {
  return TYPE_INDEX.get((type ?? "") as StaffHistoryEventType) ?? TYPE_INDEX.get("other")!;
}

export function defaultIconForEventType(type: string | null | undefined): IconName {
  return historyTypeMeta(type).icon;
}

/* ------------------------------------------------------------------ */
/*  Entry shape                                                        */
/* ------------------------------------------------------------------ */

export interface StaffHistoryEntry {
  id: string;
  staffId: string;
  eventType: StaffHistoryEventType;
  title: string;
  description: string;
  /** Author-chosen icon. `null` means "use the default for this event type". */
  icon: IconName | null;
  /** ISO timestamp of the event itself (not of the database row). */
  occurredAt: string;
  /** Whether the stored time-of-day is meaningful, or only the date is known. */
  hasTime: boolean;
  /** Optional free-form reference (ticket, thread, document id…). */
  reference: string | null;
  metadata: Record<string, unknown> | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  /** `system` entries are written by staff administration; `manual` by a person. */
  source: "manual" | "system";
}

/** The icon actually rendered: the author's choice, else the type default. */
export function resolveHistoryIcon(entry: Pick<StaffHistoryEntry, "icon" | "eventType">): IconName {
  return entry.icon ?? defaultIconForEventType(entry.eventType);
}

export function isHistoryArchived(entry: Pick<StaffHistoryEntry, "archivedAt">): boolean {
  return !!entry.archivedAt;
}

/* ------------------------------------------------------------------ */
/*  Ordering                                                           */
/* ------------------------------------------------------------------ */

const timeOf = (value: string | null | undefined): number => {
  if (!value) return 0;
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * Total order, newest → oldest.
 *
 * 1. event date/time (the date the event actually happened),
 * 2. creation time (handles two events recorded for the same instant),
 * 3. id — deterministic, so the result never depends on insertion order.
 */
export function compareHistoryNewestFirst(a: StaffHistoryEntry, b: StaffHistoryEntry): number {
  const byEvent = timeOf(b.occurredAt) - timeOf(a.occurredAt);
  if (byEvent !== 0) return byEvent;
  const byCreated = timeOf(b.createdAt) - timeOf(a.createdAt);
  if (byCreated !== 0) return byCreated;
  return String(b.id).localeCompare(String(a.id));
}

export function sortHistoryNewestFirst<T extends StaffHistoryEntry>(entries: readonly T[]): T[] {
  return [...entries].sort(compareHistoryNewestFirst);
}

export function matchesHistoryQuery(entry: StaffHistoryEntry, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    entry.title,
    entry.description,
    entry.reference ?? "",
    historyTypeMeta(entry.eventType).label,
  ].join(" ").toLowerCase().includes(q);
}

/**
 * True when the stored time-of-day is real. An entry saved from a date-only
 * input has midnight stored, which must never be rendered as "12:00 AM".
 */
export function historyHasDisplayTime(entry: Pick<StaffHistoryEntry, "hasTime" | "occurredAt">): boolean {
  return entry.hasTime === true && !!entry.occurredAt;
}


/* ------------------------------------------------------------------ */
/*  Legacy system events                                               */
/* ------------------------------------------------------------------ */

/**
 * `staff_history` rows are written by staff administration (role, standing and
 * leave changes). They are projected into the same shape as managed entries so
 * one sorted list can drive the profile timeline and the manager.
 */
export type LegacyHistoryEventType = "added" | "removed" | "promotion" | "demotion" | "standing_change" | "leave" | "return" | "milestone";

const LEGACY_TO_EVENT_TYPE: Record<LegacyHistoryEventType, StaffHistoryEventType> = {
  added: "joined_staff_team",
  removed: "left_staff_team",
  promotion: "promotion",
  demotion: "demotion",
  standing_change: "standing_change",
  leave: "placed_on_leave",
  return: "returned_from_leave",
  milestone: "staff_milestone",
};

export function eventTypeFromLegacy(type: string | null | undefined): StaffHistoryEventType {
  return LEGACY_TO_EVENT_TYPE[(type ?? "") as LegacyHistoryEventType] ?? "other";
}

/**
 * Merges managed (human-authored) entries with system events into one
 * newest → oldest list. Identity is preserved through `source`, and the same
 * comparator is used by the API, the manager and the profile, so both surfaces
 * always agree.
 */
export function mergeHistorySources(
  managed: readonly StaffHistoryEntry[],
  legacy: readonly {
    id: string;
    staffId: string;
    actorId: string | null;
    type: string;
    from: string | null;
    to: string | null;
    note: string;
    date: string;
  }[],
): StaffHistoryEntry[] {
  const projected: StaffHistoryEntry[] = legacy.map((event) => ({
    id: `system-${event.id}`,
    staffId: event.staffId,
    eventType: eventTypeFromLegacy(event.type),
    title: legacyHistoryTitle(event.type, event.from, event.to),
    description: event.note ?? "",
    icon: null,
    occurredAt: event.date,
    hasTime: true,
    reference: event.id,
    metadata: { from: event.from, to: event.to, legacyType: event.type },
    createdBy: event.actorId ?? null,
    updatedBy: null,
    createdAt: event.date,
    updatedAt: event.date,
    archivedAt: null,
    source: "system",
  }));
  return sortHistoryNewestFirst([...managed, ...projected]);
}

/** Human label for a system event, derived from what actually changed. */
export function legacyHistoryTitle(type: string | null, from: string | null, to: string | null): string {
  const roleLabel = (value: string | null) => ROLE_LABELS[value ?? ""] ?? value ?? "";
  const standingLabel = (value: string | null) => STANDING_LABELS[value ?? ""] ?? value ?? "";
  switch (type) {
    case "promotion":
    case "demotion":
      return `${roleLabel(from)} → ${roleLabel(to)}`;
    case "standing_change":
      return `${standingLabel(from)} → ${standingLabel(to)}`;
    case "added":
      return `Joined as ${roleLabel(to)}`;
    case "removed":
      return `Removed from ${roleLabel(from)}`;
    case "leave":
      return "Placed on leave";
    case "return":
      return "Returned from leave";
    default:
      return "Milestone";
  }
}

/**
 * Rank/standing labels kept as plain data so this module stays free of React
 * imports and can be used by both the server and the client bundle.
 */
const ROLE_LABELS: Record<string, string> = {
  junior_mod: "Junior Moderator",
  moderator: "Moderator",
  senior_mod: "Senior Moderator",
  admin: "Admin",
  owner: "Owner",
};
const STANDING_LABELS: Record<string, string> = {
  outstanding: "Outstanding",
  good: "Good Standing",
  satisfactory: "Satisfactory",
  needs_improvement: "Needs Improvement",
  probation: "Probation",
  unsatisfactory: "Unsatisfactory",
};
