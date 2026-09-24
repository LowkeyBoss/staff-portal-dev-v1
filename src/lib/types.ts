/* ------------------------------------------------------------------ */
/*  Database-ready domain models                                       */
/*  These shapes map 1:1 onto backend tables/DTOs.                     */
/* ------------------------------------------------------------------ */

export type Role = "junior_mod" | "moderator" | "senior_mod" | "admin" | "owner";
export type StaffStatus = "active" | "away" | "on_leave" | "inactive";
export type Standing = "outstanding" | "good" | "satisfactory" | "needs_improvement" | "probation" | "unsatisfactory";

/** Account lifecycle state — independent of the Discord/staff presence status. */
export type AccountStatus = "active" | "disabled" | "terminated";

export interface AccountInfo {
  status: AccountStatus;
  /** Human-readable reason shown on the blocked-access screen. */
  statusReason: string | null;
  /** When the status was applied (ISO). Shown for terminations. */
  statusSince: string | null;
  /** Sessions carrying an older token version are rejected. */
  tokenVersion: number;
  /** Set when an administrator creates the account with a temporary password. */
  mustChangePassword: boolean;
}

export interface StandingPoint {
  date: string;
  /** Informational reference only; standing decisions do not require a score. */
  score: number | null;
}

export interface StaffStatistics {
  reportsHandled: number;
  ticketsHandled: number;
  moderations: number;
  messages30d: number;
  voiceHours30d: number;
  /** 0 – 100 */
  activityScore: number;
  /** last 8 weeks, 0 – 100 */
  activityTrend: number[];
  /** Moderation mix used by the analytics page. */
  actionMix: { warnings: number; mutes: number; kicks: number; bans: number };
  /** Average minutes to first response on reports/tickets. */
  avgResponseMinutes: number;
  /** Hour-of-day distribution (24 buckets, 0–100 relative). */
  hourly: number[];
}

export interface StaffMember {
  /** Server-authoritative UI snapshot; never accepted by API authorization. */
  effectivePermissions?: import("./permissions").Permission[];
  id: string;
  /** Custom mod ID issued to every staff member (used in access tokens). */
  modId: string;
  discordId: string;
  discordUsername: string;
  /** Website login username. */
  username: string;
  displayName: string;
  email: string;
  avatar: string | null;
  banner: string | null;
  pronouns: string;
  role: Role;
  status: StaffStatus;
  staffSince: string;
  /** MM-DD */
  birthday: string;
  birthYear: number | null;
  birthdayVisible: boolean;
  timezone: string;
  bio: string;
  /** Current manual standing decision; null when no decision is on record. */
  standing: Standing | null;
  /** Optional informational score captured with a standing decision; never derived from evaluations. */
  standingScore: number | null;
  standingHistory: StandingPoint[];
  statistics: StaffStatistics;
  /** 0 – 100 */
  trainingProgress: number;
  /** Mentor (administrator) this member reports to. */
  mentorId: string | null;
  account: AccountInfo;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ */
/*  Auth / sessions                                                    */
/* ------------------------------------------------------------------ */

/** Claims carried by a validated access token. */
export interface AuthTokenClaims {
  /** Subject — internal staff id. */
  sub: string;
  /** Custom mod ID number. */
  modId: string;
  /** Display name. */
  name: string;
  discordId: string;
  discordUsername: string;
  avatar: string | null;
  banner: string | null;
  rank: Role;
  /** MM-DD */
  birthday: string;
  /** Session id. */
  sid: string;
  /** Token version — must match the account's current version. */
  tv: number;
  /** Issued at (seconds). */
  iat: number;
  /** Expires at (seconds). */
  exp: number;
  iss: string;
}

export interface SessionInfo {
  id: string;
  /** Account the session belongs to. Present in the administrative surfaces. */
  userId?: string;
  device: string;
  location: string;
  issuedAt: string;
  lastActive: string;
  expiresAt: string;
  current: boolean;
  tokenVersion: number;
  /**
   * Network address recorded at sign-in. Only ever serialized to holders of
   * `view:ip_details`; every other caller receives the field stripped.
   */
  ip?: string | null;
}

export type LoginErrorCode =
  | "invalid_credentials"
  | "account_disabled"
  | "account_terminated"
  | "token_expired"
  | "token_version"
  | "rate_limited"
  | "password_change_required"
  | "impersonation_read_only"
  | "forbidden"
  | "server_error";

export interface LoginFailure {
  code: LoginErrorCode;
  message: string;
  reason?: string | null;
  since?: string | null;
}

/* ------------------------------------------------------------------ */
/*  Performance                                                        */
/* ------------------------------------------------------------------ */
export interface EvaluationScores {
  moderation: number;
  communication: number;
  teamwork: number;
  activity: number;
  judgment: number;
}
export type EvaluationStatus = "completed" | "scheduled" | "in_progress";
export interface Evaluation {
  id: string;
  staffId: string;
  evaluatorId: string;
  evaluationDate: string;
  period: string;
  status: EvaluationStatus;
  scores: EvaluationScores;
  overallScore: number;
  /** Informational only: standing is a separate manual decision, never derived from the score. */
  standing: Standing | null;
  strengths: string[];
  improvements: string[];
  notes: string;
  nextEvaluationDate: string;
  acknowledged: boolean;
  createdAt: string;
  updatedAt: string;
}

/* ------------------------------------------------------------------ */
/*  Knowledge                                                          */
/* ------------------------------------------------------------------ */
export type ResourceCategory = "handbook" | "templates" | "guides" | "policies";
export interface Resource {
  id: string;
  slug: string;
  title: string;
  category: ResourceCategory;
  description: string;
  content: string;
  authorId: string;
  version: string;
  readTime: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ContentSection {
  id: string;
  heading: string;
  body: string;
}
export interface HandbookArticle {
  id: string;
  slug: string;
  title: string;
  description: string;
  authorId: string;
  version: string;
  updatedAt: string;
  sections: ContentSection[];
}

export type Severity = "low" | "medium" | "high" | "critical";
export interface ModerationProcedure {
  id: string;
  title: string;
  /** Icon key from the registry. */
  icon: string;
  summary: string;
  severity: Severity;
  steps: string[];
  tips: string[];
}
export interface PunishmentGuideline {
  offense: string;
  first: string;
  second: string;
  third: string;
  notes: string;
}

/* ------------------------------------------------------------------ */
/*  Training                                                           */
/* ------------------------------------------------------------------ */
export type TrainingModuleType = "lesson" | "article" | "quiz" | "assessment";
export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}
export interface TrainingModule {
  id: string;
  trackId: string;
  order: number;
  title: string;
  description: string;
  type: TrainingModuleType;
  durationMinutes: number;
  sections: ContentSection[];
  quiz: QuizQuestion[];
  passingScore: number;
}
export interface TrainingTrack {
  id: string;
  role: Role;
  title: string;
  /** Icon key from the registry. */
  icon: string;
  description: string;
  modules: TrainingModule[];
}
export type TrainingStatus = "not_started" | "in_progress" | "completed";
export interface TrainingProgressRecord {
  id: string;
  staffId: string;
  moduleId: string;
  status: TrainingStatus;
  score: number | null;
  startedAt: string | null;
  completedAt: string | null;
  assignedBy: string | null;
  dueDate: string | null;
}

/* ------------------------------------------------------------------ */
/*  Feed                                                               */
/* ------------------------------------------------------------------ */
export type AnnouncementPriority = "info" | "important" | "urgent";
export interface Announcement {
  id: string;
  title: string;
  authorId: string;
  priority: AnnouncementPriority;
  content: string;
  pinned: boolean;
  readBy: string[];
  createdAt: string;
  updatedAt: string;
}

export type CalendarEventType = "meeting" | "evaluation" | "birthday" | "training" | "server_event" | "important" | "maintenance";
export interface CalendarEvent {
  id: string;
  title: string;
  type: CalendarEventType;
  start: string;
  end: string | null;
  allDay: boolean;
  description: string;
  location: string | null;
  relatedStaffId: string | null;
  /** Soft delete; only present on management (Calendar Manager) reads. */
  archivedAt?: string | null;
}

export type RequestType = "leave" | "schedule" | "promotion" | "concern" | "suggestion" | "technical" | "other";
export type RequestStatus = "pending" | "under_review" | "approved" | "denied" | "resolved";
export interface StaffRequest {
  id: string;
  staffId: string;
  type: RequestType;
  title: string;
  description: string;
  status: RequestStatus;
  startDate: string | null;
  endDate: string | null;
  reviewerId: string | null;
  reviewerNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SuggestionStatus = "considering" | "under_review" | "in_development" | "approved" | "implemented" | "declined";
export interface Suggestion {
  id: string;
  title: string;
  description: string;
  authorId: string;
  category: string;
  status: SuggestionStatus;
  votes: string[];
  createdAt: string;
  updatedAt: string;
}

export type HistoryEventType = "promotion" | "demotion" | "added" | "removed" | "standing_change" | "leave" | "return" | "milestone";
export interface HistoryEvent {
  id: string;
  staffId: string;
  actorId: string | null;
  type: HistoryEventType;
  from: string | null;
  to: string | null;
  note: string;
  date: string;
}

export type ActivityType = "promotion" | "training" | "evaluation" | "suggestion" | "request" | "announcement" | "join" | "leave" | "standing" | "moderation";
export interface ActivityItem {
  id: string;
  staffId: string;
  type: ActivityType;
  message: string;
  href: string | null;
  createdAt: string;
}

export type NotificationType = "evaluation" | "evaluation_reminder" | "announcement" | "training" | "birthday" | "promotion" | "request" | "warning" | "security" | "document" | "application" | "system";
export interface Notification {
  id: string;
  userId: string;
  type: NotificationType;
  title: string;
  body: string;
  href: string | null;
  read: boolean;
  createdAt: string;
}

/* ------------------------------------------------------------------ */
/*  Audit log                                                          */
/* ------------------------------------------------------------------ */
export type AuditAction =
  | "auth.login" | "auth.logout" | "auth.login_failed" | "auth.password_changed" | "auth.token_rotated" | "auth.session_revoked" | "auth.impersonate" | "auth.impersonate_end"
  | "staff.role_changed" | "staff.standing_changed" | "staff.status_changed" | "staff.added" | "staff.removed" | "staff.profile_updated"
  | "evaluation.scheduled" | "evaluation.completed" | "evaluation.acknowledged"
  | "training.assigned" | "training.completed"
  | "request.created" | "request.reviewed"
  | "suggestion.created" | "suggestion.voted" | "suggestion.status_changed"
  | "announcement.created" | "announcement.read"
  | "warning.issued" | "warning.acknowledged"
  | "permission.override_changed"
  | "mentorship.assigned"
  | "resource.bookmarked"
  | "document.created" | "document.draft_saved" | "document.published" | "document.version_restored" | "document.archived" | "document.unarchived"
  | "document.hidden" | "document.unhidden" | "document.reordered" | "document.collaborator_added" | "document.collaborator_removed"
  | "document.relation_added" | "document.relation_removed"
  | "calendar.event_created" | "calendar.event_updated" | "calendar.event_deleted"
  | "application.form_created" | "application.form_saved" | "application.form_duplicated" | "application.form_published" | "application.form_archived" | "application.form_restored" | "application.form_activated" | "application.settings_changed" | "application.submitted" | "application.submission_updated" | "application.history_viewed" | "application.history_viewed_bypass" | "application.privacy_changed"
  | "document.collaborator_acknowledged" | "document.collaborator_draft_saved" | "document.collaborator_draft_accepted" | "document.collaborator_draft_dismissed"
  | "settings.updated";

export type AuditSeverity = "info" | "notice" | "warning" | "critical";

export interface AuditEntry {
  id: string;
  at: string;
  actorId: string | null;
  actorName: string;
  /** Set when the action happened during an impersonation session. */
  impersonating: string | null;
  action: AuditAction;
  targetType: "staff" | "evaluation" | "training" | "request" | "suggestion" | "announcement" | "warning" | "permission" | "session" | "portal" | "settings" | "document" | "calendar" | null;
  targetId: string | null;
  targetName: string | null;
  severity: AuditSeverity;
  summary: string;
  detail: string | null;
  ip: string | null;
}

/* ------------------------------------------------------------------ */
/*  Permissions                                                        */
/* ------------------------------------------------------------------ */
export type OverrideScope = "rank" | "user";
export type OverrideEffect = "allow" | "deny";
export interface PermissionOverride {
  id: string;
  scope: OverrideScope;
  /** Role key or staff id. */
  target: string;
  permission: string;
  effect: OverrideEffect;
  note: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

/* ------------------------------------------------------------------ */
/*  Mentorship & warnings                                              */
/* ------------------------------------------------------------------ */
export interface Mentorship {
  id: string;
  mentorId: string;
  menteeId: string;
  startedAt: string;
  notes: string | null;
  /** "academy" is the six week Junior Mod Academy; "mentorship" is a general pairing. */
  kind?: "academy" | "mentorship";
  status?: "active" | "graduated" | "ended";
  expectedEnd?: string | null;
  extendedUntil?: string | null;
  endedAt?: string | null;
  goals?: string[];
  updates?: Array<{ id: string; body: string; authorId: string; createdAt: string }>;
}

/** Administrative record: warning, concern or private note. */
export type StaffRecordKind = "warning" | "concern" | "note";
export type StaffRecordStatus = "open" | "resolved";
/**
 * Formal staff record (warnings, concerns and administrative actions).
 *
 * `kind` and `severity` are the legacy warning-ladder columns kept for the
 * existing acknowledgements pipeline; the richer `recordType` / `severityLevel`
 * pair is what the Staff Records tool writes and reads. `normalizeStaffRecord()`
 * in `@/lib/staff-records` reconciles rows created before the richer fields
 * existed, so older records keep rendering correctly.
 */
export interface StaffRecord {
  id: string;
  staffId: string;
  kind: StaffRecordKind;
  severity: WarningSeverity | null;
  title: string;
  body: string;
  status: StaffRecordStatus;
  createdBy: string;
  createdAt: string;
  resolvedAt: string | null;
  resolutionNote: string | null;
  acknowledgedAt: string | null;
  reviewAt: string | null;
  /** Specific record type, e.g. `written_warning` or `performance_concern`. */
  recordType?: string | null;
  /** Five-point staff-management severity scale. */
  severityLevel?: string | null;
  /** Free-text reason/category chosen by the author. */
  reasonCategory?: string | null;
  /** When the incident or decision happened (may pre-date the row). */
  occurredAt?: string | null;
  /** Whether the stored time-of-day is meaningful. */
  occurredHasTime?: boolean;
  /** Review/follow-up date. */
  followUpAt?: string | null;
  /** Internal-only notes, never shown outside the authorized tool. */
  internalNotes?: string | null;
  /** Structured references (documents, tickets, audit ids). */
  attachments?: Array<{ id: string; label: string; reference: string; note?: string | null; addedAt: string; addedBy?: string | null }> | null;
  updatedAt?: string | null;
  updatedBy?: string | null;
  resolvedBy?: string | null;
  archivedAt?: string | null;
  archivedBy?: string | null;
}

/**
 * Semantic change categories. The changelog is ordered chronologically; these
 * classify each change inside that single timeline (see `@/lib/changelog.ts`).
 */
export type ChangelogCategory = "added" | "changed" | "improved" | "fixed" | "security" | "deprecated" | "removed" | "infrastructure";
/**
 * One change in the development log.
 *
 * `version` is optional metadata: the dashboard evolves continuously, so an entry
 * only carries a build identifier when one is genuinely meaningful, and none is
 * ever invented. `occurredAt` / `timePrecision` carry the authoritative moment —
 * `timePrecision: "date"` means only the date is known and the UI must not show
 * a time.
 */
export interface ChangelogEntry {
  id: string;
  version: string | null;
  title: string;
  summary: string;
  sections: Array<{ category: ChangelogCategory | string; items: string[] }>;
  status: "draft" | "published" | "archived";
  releasedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  /** Semantic category for a single-change entry. */
  category?: ChangelogCategory | null;
  /** Long-form description of a single change. */
  description?: string;
  /** Authoritative moment the change happened. */
  occurredAt?: string | null;
  /** "datetime" when the time is known, "date" when only the day is. */
  timePrecision?: "date" | "datetime";
  /** Product area / system this change belongs to. */
  area?: string | null;
  /** "user" (written by a person) or "system" (recorded automatically). */
  source?: "user" | "system";
  /** Display name of the author, when known. */
  authorName?: string | null;
  createdByName?: string | null;
}

export type WarningSeverity = "verbal" | "documented" | "final";
export interface StaffWarning {
  id: string;
  staffId: string;
  issuedBy: string;
  severity: WarningSeverity;
  reason: string;
  expectations: string;
  createdAt: string;
  acknowledgedAt: string | null;
  reviewDate: string | null;
}

/* ------------------------------------------------------------------ */
/*  Misc                                                               */
/* ------------------------------------------------------------------ */
export interface Session {
  userId: string;
  token: string;
  issuedAt: string;
  expiresAt: string;
  tokenVersion: number;
  remember: boolean;
}

export type SearchResultType = "staff" | "handbook" | "resource" | "announcement" | "training" | "evaluation";
export interface SearchResult {
  type: SearchResultType;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export interface UserPreferences {
  notifications: { announcements: boolean; evaluations: boolean; training: boolean; birthdays: boolean; requests: boolean; security: boolean };
}

/* ------------------------------------------------------------------ */
/*  Appearance                                                         */
/* ------------------------------------------------------------------ */
export interface AppearanceSettings {
  /** Background from the library, or "custom". */
  backgroundId: string;
  /** Custom background image (URL or data URL). */
  backgroundImage: string | null;
  /**
   * Permission-gated animated background (GIF / MP4 upload / media URL).
   * `mediaUrl` holds a persistent URL (Cloudinary or pasted). In environments
   * without media storage the upload is previewed session-only and `mediaUrl`
   * stays null — the renderer then falls back gracefully.
   */
  animatedBackground: { enabled: boolean; source: "gif" | "video"; mediaUrl: string | null };
  blur: number;
  opacity: number;
  saturation: number;
  speed: number;
  scrim: number;
  vignette: boolean;
  parallax: boolean;
  /** Where the persistent navigation lives. Default "left" (the original layout). */
  sidebarOrientation: "left" | "right";
  /** Motion and effects level. "enabled" is the default; "reduced" honors prefers-reduced-motion. */
  effects: "enabled" | "reduced" | "disabled";
  /** Multiplier for decorative effects (ambient background glow and drift). 1 = normal. */
  effectsIntensity: number;
  scrollbars: "hidden" | "default" | "accent";
  density: "comfortable" | "compact";
  /** Show the in-app breadcrumb/location strip under the top navigation; unrelated to native browser status chrome. */
  urlBar: boolean;
  reduceMotion: boolean;
  confirmDestructive: boolean;
  compactTables: boolean;
  timeFormat: "12h" | "24h";
  weekStartsOn: "sunday" | "monday";
  autoMarkAnnouncementsRead: boolean;
  /** Shape used for every avatar across the portal. */
  avatarShape: "circle" | "rounded" | "squircle" | "square" | "hex";
  /** Floating "back to top" control. */
  backToTop: { enabled: boolean; position: "bottom-right" | "bottom-left" | "bottom-center"; icon: "arrow" | "chevron" | "rocket" | "caret"; shape: "circle" | "rounded" | "square" | "pill" };
}

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  backgroundId: "aurora",
  backgroundImage: null,
  animatedBackground: { enabled: false, source: "video", mediaUrl: null },
  blur: 120,
  opacity: 100,
  saturation: 100,
  speed: 100,
  scrim: 0,
  vignette: false,
  parallax: false,
  sidebarOrientation: "left",
  effects: "enabled",
  effectsIntensity: 1,
  scrollbars: "accent",
  density: "comfortable",
  urlBar: false,
  reduceMotion: false,
  confirmDestructive: true,
  compactTables: false,
  timeFormat: "12h",
  weekStartsOn: "sunday",
  autoMarkAnnouncementsRead: false,
  avatarShape: "circle",
  backToTop: { enabled: false, position: "bottom-right", icon: "arrow", shape: "circle" },
};

/** Everything persisted per-account (mirrored to the backend so it follows the user). */
export interface UserSettings {
  /** Interface language (lib/i18n codes); English is the default. */
  language: string;
  appearance: AppearanceSettings;
  notifications: UserPreferences["notifications"];
  theme: "dark" | "light" | "system";
  accentId: string;
  accentCustom: string | null;
  paletteId: string;
  paletteCustom: string | null;
  updatedAt: string;
}

/** A partner / linked profile shown on a staff member's page. */
export interface ProfileLink {
  id: string;
  /** Linked staff member, when the partner is also on the team. */
  staffId: string | null;
  /** Otherwise a plain display name for someone outside the team. */
  displayName: string;
  avatar: string | null;
  relationship: "partner" | "spouse" | "queerplatonic" | "best_friend" | "sibling" | "mentor" | "duo";
  since: string | null;
  note: string | null;
  /** Confirmed by the other staff member (mutual link). */
  confirmed: boolean;
}


/* ------------------------------------------------------------------ */
/*  Teams & mentorship                                                 */
/* ------------------------------------------------------------------ */
/** A team's specialism. "training" is the default remit every team shares. */
export type TeamFocus = "training" | "partnerships" | "confessions" | "support" | "events" | "appeals" | "recruitment" | "media";

export interface Team {
  id: string;
  name: string;
  slug: string;
  description: string;
  focus: TeamFocus;
  avatar: string | null;
  banner: string | null;
  /** Vertical framing of the banner image, 0–100 (like Discord's banner positioning). */
  bannerPosition: number;
  /** Accent hex used for the team's cards and leaderboard row. */
  color: string;
  /** One or more mentors lead a team. */
  mentorIds: string[];
  memberIds: string[];
  createdAt: string;
  createdBy: string;
  archived: boolean;
  /** Short notes pinned to the team page by a mentor. */
  bulletins: Array<{ id: string; authorId: string; body: string; createdAt: string; pinned: boolean }>;
}

export interface TeamStats {
  teamId: string;
  reports: number;
  tickets: number;
  moderations: number;
  avgStanding: number;
  trainingCompletion: number;
  activity: number;
  points: number;
}

/** Commendations are the positive counterpart to warnings. */
export interface Commendation {
  id: string;
  staffId: string;
  issuedBy: string;
  title: string;
  body: string;
  createdAt: string;
}

export type Quarter = 1 | 2 | 3 | 4;
/** Auto-generated evaluation slot for a quarter; the mentor publishes it. */
export interface EvaluationSchedule {
  id: string;
  staffId: string;
  mentorId: string | null;
  year: number;
  quarter: Quarter;
  /** Auto-assigned, editable by the mentor but only inside the quarter window. */
  scheduledFor: string;
  /** Unpublished slots are invisible to the staff member. */
  published: boolean;
  completed: boolean;
  evaluationId: string | null;
  /** Set when the quarter closed without the evaluation being completed. */
  missed: boolean;
  createdAt: string;
}

export interface StaffApplicationSettings {
  open: boolean;
  /** Shown to applicants when applications are closed. */
  closedMessage: string;
  opensAt: string | null;
  /** Exact immutable published form version used for new submissions. */
  activeFormId: string | null;
  updatedBy: string | null;
  updatedAt: string;
}
