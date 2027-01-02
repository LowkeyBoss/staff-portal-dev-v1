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
/** Score values are null until the evaluation is completed (backend sends nulls for scheduled rows). */
export interface EvaluationScores {
  moderation: number | null;
  communication: number | null;
  teamwork: number | null;
  activity: number | null;
  judgment: number | null;
}
export type EvaluationStatus = "completed" | "scheduled" | "in_progress";
export interface Evaluation {
  id: string;
  staffId: string;
  /** The backend nulls attribution for rows created by system flows. */
  evaluatorId: string | null;
  /** Null until the evaluation is completed. */
  evaluationDate: string | null;
  period: string;
  status: EvaluationStatus;
  scores: EvaluationScores;
  overallScore: number | null;
  /** Informational only: standing is a separate manual decision, never derived from the score. */
  standing: Standing | null;
  strengths: string[];
  improvements: string[];
  notes: string;
  nextEvaluationDate: string | null;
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
/** Extensible module-type registry keys; unknown values fail closed to `lesson`. */
export type TrainingModuleTypeKey = TrainingModuleType | (string & {});
export interface QuizQuestion {
  id: string;
  prompt: string;
  options: string[];
  answerIndex: number;
  explanation: string;
}
/** Lifecycle shared by tracks and modules: drafts are author-visible, archived hide everywhere but the builder. */
export type TrainingContentStatus = "draft" | "published" | "archived";
/**
 * Who a track is for. `everyone` carries no rank requirement at all; `rank`
 * unlocks the track from that rank upward (never below).
 */
export type TrainingRequirement =
  | { kind: "everyone" }
  | { kind: "rank"; role: Role };
/** How a module is considered finished. */
export type TrainingCompletionRule = "read" | "quiz" | "manual";
export interface TrainingModule {
  id: string;
  trackId: string;
  order: number;
  title: string;
  description: string;
  /** Author-written instructions shown above the content. */
  instructions: string;
  type: TrainingModuleType;
  /**
   * Estimated completion time in minutes. Always derived from the module's own
   * content with the shared reading-time model (`readingMinutes`), never typed in
   * by hand, so the estimate tracks real edits.
   */
  durationMinutes: number;
  sections: ContentSection[];
  quiz: QuizQuestion[];
  passingScore: number;
  completionRule: TrainingCompletionRule;
  status: TrainingContentStatus;
  /** Free-form builder metadata (owner, source, review notes, …). */
  metadata: Record<string, string>;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  archivedAt: string | null;
}
export interface TrainingTrack {
  id: string;
  title: string;
  /** Icon key from the registry. */
  icon: string;
  /** Accent colour (hex) used by the builder and the training centre. */
  accent: string;
  description: string;
  requirement: TrainingRequirement;
  /** Specific people who may take the track regardless of the rank requirement. */
  eligibleStaffIds: string[];
  status: TrainingContentStatus;
  /** Manual ordering inside the training centre and the builder. */
  order: number;
  metadata: Record<string, string>;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  archivedAt: string | null;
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
/** Assignment lifecycle; `unassigned` rows stay as history and are never deleted. */
export type TrainingAssignmentStatus = "active" | "completed" | "unassigned";
export interface TrainingAssignmentEvent {
  id: string;
  kind: "assigned" | "unassigned" | "module_completed";
  at: string;
  actorId: string | null;
  detail: string;
}
export interface TrainingAssignment {
  id: string;
  staffId: string;
  trackId: string;
  /** The specific modules assigned from the track. */
  moduleIds: string[];
  assignedBy: string;
  assignedAt: string;
  dueDate: string | null;
  note: string | null;
  status: TrainingAssignmentStatus;
  completedAt: string | null;
  unassignedBy: string | null;
  unassignedAt: string | null;
  unassignReason: string | null;
  /** Append-only history of what happened to this assignment. */
  events: TrainingAssignmentEvent[];
}
/** One row of the completed-training history log. */
export interface TrainingProgressSummaryRow {
  staffId: string;
  staff: StaffMember | null;
  track: Pick<TrainingTrack, "id" | "title" | "accent" | "icon">;
  module: Pick<TrainingModule, "id" | "title" | "type">;
  status: TrainingStatus;
  score: number | null;
  completedAt: string | null;
  assignedBy: string | null;
}
/** One row of the team-wide assignment log. */
export interface TrainingAssignmentLogRow {
  assignment: TrainingAssignment;
  staff: StaffMember | null;
  assignedByStaff: StaffMember | null;
  track: TrainingTrack | null;
  modules: TrainingModule[];
  completedModules: number;
  progress: number;
}

/* ------------------------------------------------------------------ */
/*  Feed                                                               */
/* ------------------------------------------------------------------ */
/**
 * Announcements mirror the backend `announcements` collection. The backend has no
 * priority field and no client-visible author name — `authorId` is the creating
 * staff id (nullable for system rows). `read` is resolved per signed-in viewer
 * from the per-user `announcementReads` join done by the backend.
 */
export type AnnouncementStatus = "draft" | "published" | "archived";
export interface Announcement {
  id: string;
  title: string;
  /** Markdown body. */
  body: string;
  authorId: string | null;
  status: AnnouncementStatus;
  pinned: boolean;
  audience: string;
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** True when the signed-in viewer has read this announcement. */
  read: boolean;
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

/** Backend request types: the backend exposes exactly these four. */
export type RequestType = "leave" | "resource" | "access" | "general";
/** Backend request statuses. "resolved" and "pending"/"under_review" do not exist server-side. */
export type RequestStatus = "open" | "in_review" | "approved" | "denied" | "cancelled";
export interface StaffRequest {
  id: string;
  staffId: string;
  type: RequestType;
  title: string;
  description: string;
  status: RequestStatus;
  /** Managers' answer. There is no start/end date on the backend. */
  reviewerId: string | null;
  reviewerNote: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Backend-suggestion statuses. Any other value fails closed to "open" in the adapter. */
export type SuggestionStatus = "open" | "planned" | "implemented" | "declined";
export interface Suggestion {
  id: string;
  title: string;
  description: string;
  authorId: string;
  status: SuggestionStatus;
  /** Total vote count maintained by the backend (voters are not exposed). */
  votes: number;
  /** Whether the signed-in viewer has an upvote on record. */
  votedByMe: boolean;
  /** Optional note left when a manager sets the status. */
  statusNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export type HistoryEventType = "promotion" | "demotion" | "added" | "removed" | "standing_change" | "leave" | "return" | "milestone"
  | "joined_server" | "applied" | "left_server" | "rejoined_server" | "rejoined_staff" | "termination" | "award" | "mod_of_month" | "training" | "recognition" | "custom";
export interface HistoryEvent {
  id: string;
  staffId: string;
  actorId: string | null;
  type: HistoryEventType;
  from: string | null;
  to: string | null;
  note: string;
  /** Actual event date/time, not when it was inserted. */
  date: string;
  title?: string | null;
  description?: string | null;
  icon?: import("@/config/icons").IconName | null;
  timeKnown?: boolean;
  reference?: string | null;
  metadata?: Record<string, string> | null;
  archivedAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

/** The backend stores a free-form `kind` (e.g. "request", "evaluation", "staff_remove"). */
export type ActivityType = string;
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
  | "training.assigned" | "training.unassigned" | "training.completed"
  | "training.track_created" | "training.track_updated" | "training.track_published" | "training.track_unpublished" | "training.track_archived" | "training.track_restored" | "training.track_deleted" | "training.track_reordered"
  | "training.module_created" | "training.module_updated" | "training.module_published" | "training.module_unpublished" | "training.module_archived" | "training.module_restored" | "training.module_reordered"
  | "request.created" | "request.reviewed"
  | "suggestion.created" | "suggestion.voted" | "suggestion.status_changed"
  | "announcement.created" | "announcement.read"
  | "warning.issued" | "warning.acknowledged"
  | "permission.override_changed"
  | "team.created" | "team.updated" | "team.archived" | "team.deleted" | "team.members_changed" | "team.mentors_changed"
  | "resource.bookmarked"
  | "document.created" | "document.draft_saved" | "document.published" | "document.version_restored" | "document.archived" | "document.unarchived"
  | "document.hidden" | "document.unhidden" | "document.reordered" | "document.collaborator_added" | "document.collaborator_removed"
  | "document.relation_added" | "document.relation_removed"
  | "calendar.event_created" | "calendar.event_updated" | "calendar.event_deleted"
  | "application.form_created" | "application.form_saved" | "application.form_duplicated" | "application.form_published" | "application.form_archived" | "application.form_restored" | "application.form_activated" | "application.settings_changed" | "application.submitted" | "application.submission_updated" | "application.history_viewed" | "application.history_viewed_bypass" | "application.privacy_changed"
  | "document.collaborator_acknowledged" | "document.collaborator_draft_saved" | "document.collaborator_draft_accepted" | "document.collaborator_draft_dismissed"
  | "settings.updated"
  | "staff.internal_record_created" | "staff.internal_record_updated" | "staff.internal_record_resolved" | "staff.internal_record_archived" | "staff.internal_record_restored" | "staff.internal_record_deleted"
  | "staff.history_created" | "staff.history_updated" | "staff.history_archived" | "staff.history_restored" | "staff.history_deleted";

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
/*  Warnings                                                           */
/* ------------------------------------------------------------------ */

/** Administrative record: warning, concern or private note. */
export type StaffRecordKind = "warning" | "concern" | "note";
export type StaffRecordStatus = "open" | "resolved";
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
  /** Linked private Staff Record (Staff Records tool) for warnings. */
  recordId?: string | null;
}

export type ChangelogCategory = "added" | "changed" | "fixed" | "improved" | "security" | "deprecated" | "removed" | "infrastructure";
export interface ChangelogEntry {
  id: string;
  version: string;
  title: string;
  summary: string;
  sections: Array<{ category: ChangelogCategory; items: string[] }>;
  status: "draft" | "published" | "archived";
  releasedAt: string | null;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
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
  /** Private Staff Record created for this warning (Staff Records tool). Only
   * present for viewers authorized to see restricted records. */
  recordId?: string | null;
}

/* ------------------------------------------------------------------ */
/*  Misc                                                               */
/* ------------------------------------------------------------------ */
export interface Session {
  userId: string;
  /** Browser production sessions are HttpOnly-cookie-backed; no token is exposed here. */
  token: string | null;
  issuedAt: string | null;
  expiresAt: string;
  tokenVersion: number;
  /** Null when the backend does not expose this preference to the client. */
  remember: boolean | null;
}

/**
 * The backend global search can return `documents`, `staff`, `changelog` and
 * `calendar`. The legacy demo search also produced handbook/resource/announcement/
 * training/evaluation rows, so those remain in the union for the fixtures.
 */
export type SearchResultType = "staff" | "handbook" | "resource" | "announcement" | "training" | "evaluation" | "documents" | "changelog" | "calendar";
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
  /** How a custom background image fills the viewport. Default "cover". */
  backgroundFit: "cover" | "contain";
  /** Focal point for custom background, CSS object-position syntax e.g. "50% 50%". Default "50% 50%". */
  backgroundPosition: string;
  /** Personal preset reference; null for built-in, curated and unsaved images. */
  selectedBackgroundId: string | null;
  /**
   * Permission-gated animated background (GIF / MP4 upload / media URL).
   * `mediaUrl` holds a persistent URL (Cloudinary or pasted). In environments
   * without media storage the upload is previewed session-only and `mediaUrl`
   * stays null — the renderer then falls back gracefully. Fit/position default
   * to the original cover/center, independently of static image settings.
   */
  animatedBackground: { enabled: boolean; source: "gif" | "video"; mediaUrl: string | null; fit: "cover" | "contain"; position: string };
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
  backgroundFit: "cover",
  backgroundPosition: "50% 50%",
  selectedBackgroundId: null,
  animatedBackground: { enabled: false, source: "video", mediaUrl: null, fit: "cover", position: "50% 50%" },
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
/**
 * Teams mirror the backend `teams` collection: slug, name, description, an
 * optional accent colour and exactly one optional lead. There is deliberately no
 * focus/banner/avatar on the backend — the portal does not show them.
 */
export interface Team {
  id: string;
  name: string;
  slug: string;
  description: string;
  /** Accent hex, or null when unset (the UI falls back to the brand gradient). */
  color: string | null;
  /** The one lead of the team (nullable). The backend stores exactly one `leadId`. */
  mentorId: string | null;
  /** Member staff ids, joined from /teams/:id/members at list time. */
  memberIds: string[];
  createdAt: string;
  createdBy: string | null;
  archived: boolean;
  /** Short notes pinned to the team page by a mentor (backend requires a title). */
  bulletins: Array<{ id: string; authorId: string | null; title: string; body: string; createdAt: string; pinned: boolean }>;
}

/** Commendations are the positive counterpart to warnings. The backend stores a single free-text message. */
export interface Commendation {
  id: string;
  staffId: string;
  teamId: string | null;
  message: string;
  createdAt: string;
  createdBy: string | null;
}

/**
 * Evaluation schedules mirror the backend `evaluationSchedules` collection: a
 * rolling per-staff cadence. There is no quarter/publish/sweep model on the
 * backend; those flows are reported as unavailable in the UI.
 */
export interface EvaluationSchedule {
  id: string;
  staffId: string;
  /** Days between expected evaluations; 7–365. */
  cadenceDays: number;
  /** Calendar day (YYYY-MM-DD) on which the next evaluation is due. */
  nextDueAt: string;
  /** Set when the backend marks the last completed evaluation. */
  lastCompletedAt: string | null;
  /** Staff member assigned to run the evaluation (usually the lead mentor). */
  assigneeId: string | null;
  createdAt: string;
  updatedAt: string;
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
