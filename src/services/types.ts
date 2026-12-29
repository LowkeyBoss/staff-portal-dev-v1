import type { SavedBackground, SavedBackgroundInput } from "@/lib/background-presets";
import type {
  AppearanceSettings, Commendation, EvaluationSchedule, ProfileLink, StaffApplicationSettings, Team, TeamFocus, TeamStats, UserSettings,
  AccountStatus, ActivityItem, Announcement, AnnouncementPriority, AuditAction, AuditEntry, AuditSeverity, CalendarEvent, CalendarEventType,
  Evaluation, EvaluationScores, HandbookArticle, HistoryEvent, ModerationProcedure, Notification, PermissionOverride,
  PunishmentGuideline, RequestStatus, RequestType, Resource, Role, SearchResult, Session, SessionInfo, StaffMember, StaffRequest,
  StaffStatus, StaffWarning, Standing, Suggestion, SuggestionStatus, TrainingModule, TrainingProgressRecord, TrainingTrack, UserPreferences,
  WarningSeverity,
  ChangelogCategory, ChangelogEntry, StaffRecord, StaffRecordKind,
  QuizQuestion, TrainingAssignment, TrainingAssignmentLogRow, TrainingAssignmentStatus,
  TrainingCompletionRule, TrainingContentStatus, TrainingModuleType, TrainingProgressSummaryRow, TrainingRequirement,
} from "@/lib/types";
import type { MemberTrainingOverview } from "@/lib/training";
import type { DevelopmentLogEntry, DevelopmentLogInput } from "@/lib/development-log";
import type { InternalRecordInput, InternalStaffRecord, HistoryInput } from "@/lib/staff-governance";
import type { DiffLine, DocumentRevision, DocumentType, PortalDocument } from "@/lib/documents";
import type { ApplicationForm, ApplicationFormInput, ApplicationManagerSnapshot, ApplicationPrivacySetting, ApplicationProfileHistoryItem, ApplicationPublicState, ApplicationSubmission, ApplicationSubmitInput, ApplicationSubmissionStatus } from "@/lib/applications";

/**
 * Service contracts. The UI only ever talks to these interfaces.
 * Swap `mock*` implementations for `api*` implementations (hitting /api/...) without touching components.
 */

export interface NewStaffInput {
  displayName: string;
  username: string;
  /** Omit both for a local account; a Discord link needs the pair. */
  discordUsername?: string;
  discordId?: string;
  email?: string;
  role: Role;
  pronouns: string;
  timezone: string;
  /** MM-DD */
  birthday: string;
  birthYear?: number | null;
  /** MM-DD-YYYY */
  staffSince: string;
  /** Temporary password — the member must change it at first sign-in. */
  tempPassword: string;
  avatar?: string | null;
  banner?: string | null;
  mentorId?: string | null;
}

/** A validated first-login session is not a usable dashboard profile. */
export type AuthIdentity = StaffMember | {
  kind: "password_change_required";
  id: string;
  tokenVersion: number;
};

export interface AuthService {
  /** Throws `AuthError` with a specific code for disabled/terminated accounts. */
  login(identifier: string, password: string, remember: boolean): Promise<AuthIdentity>;
  logout(): Promise<void>;
  getSession(): Session | null;
  getCurrentUser(): Promise<AuthIdentity | null>;
  updateProfile(userId: string, patch: Partial<Pick<StaffMember, "displayName" | "pronouns" | "bio" | "timezone" | "birthdayVisible" | "birthday" | "email" | "avatar" | "banner">>): Promise<StaffMember>;
  changePassword(userId: string, current: string, next: string): Promise<void>;
  getDemoRole(): Role | null;
  setDemoRole(role: Role | null): Promise<void>;
  listSessions(userId: string): Promise<SessionInfo[]>;
  revokeSession(sessionId: string, userId: string): Promise<void>;
  revokeOtherSessions(userId: string): Promise<void>;
  getLoginHistory(userId: string): Promise<Array<{ id: string; at: string; device: string; location: string; success: boolean }>>;
  /**
   * Push the token expiry out again ("stay signed in"). Demo: local expiry bump.
   * Production: real server-side renewal — reissues the signed token while the session
   * row is still valid; resolves `null` when the server refuses (expired/revoked).
   */
  extendSession(): Promise<Session | null>;
  /** Begins the Discord OAuth flow (production only). `next` must be a same-origin path. */
  loginWithDiscord(next?: string): Promise<void>;
}

export interface StaffFilters {
  query?: string;
  role?: Role | "all";
  status?: StaffStatus | "all";
  includeTerminated?: boolean;
}

export interface TeamAnalytics {
  total: number;
  active: number;
  onLeave: number;
  needsAttention: number;
  averageScore: number;
  standingDistribution: Array<{ standing: Standing; count: number }>;
  roleDistribution: Array<{ role: Role; count: number }>;
  weeklyTeamActivity: number[];
  totals: { reports: number; tickets: number; moderations: number };
  topReportHandlers: Array<{ staff: StaffMember; value: number }>;
  trainingByTrack: Array<{ trackId: string; title: string; icon: string; completion: number }>;
}

export interface StaffService {
  list(filters?: StaffFilters): Promise<StaffMember[]>;
  getById(id: string): Promise<StaffMember | null>;
  getHistory(staffId?: string): Promise<HistoryEvent[]>;
  getActivity(limit?: number, staffId?: string): Promise<ActivityItem[]>;
  getTeamAnalytics(): Promise<TeamAnalytics>;
  changeRole(staffId: string, role: Role, actorId: string, note: string): Promise<StaffMember>;
  changeStanding(staffId: string, standing: Standing, score: number, actorId: string, note: string): Promise<StaffMember>;
  setStatus(staffId: string, status: StaffStatus, actorId: string, note: string): Promise<StaffMember>;
  remove(staffId: string, actorId: string, note: string): Promise<void>;
  add(input: NewStaffInput, actorId: string): Promise<Pick<StaffMember, "id" | "modId">>;
}

export interface EvaluationService {
  listForStaff(staffId: string): Promise<Evaluation[]>;
  listAll(): Promise<Evaluation[]>;
  getById(id: string): Promise<Evaluation | null>;
  acknowledge(id: string): Promise<Evaluation>;
  schedule(input: { staffId: string; evaluatorId: string; date: string; period: string }): Promise<Evaluation>;
  complete(id: string, input: { scores: EvaluationScores; strengths: string[]; improvements: string[]; notes: string }): Promise<Evaluation>;
}

export interface ResourceService {
  list(): Promise<Resource[]>;
  getBySlug(slug: string): Promise<Resource | null>;
  getFavorites(userId: string): Promise<string[]>;
  toggleFavorite(userId: string, resourceId: string): Promise<string[]>;
}

/* ------------------------------------------------------------------ */
/*  Documentation management (Handbook / Resource / Article managers)  */
/* ------------------------------------------------------------------ */

export interface CreateDocumentInput {
  type: DocumentType;
  title: string;
  description?: string;
  slug?: string;
  category?: string | null;
  tags?: string[];
  content?: string;
  sections?: { heading: string; body: string }[];
}

export interface SaveDraftInput {
  title?: string;
  description?: string;
  slug?: string;
  category?: string | null;
  tags?: string[];
  content?: string;
  sections?: { id?: string; heading: string; body: string }[];
  /** Optimistic conflict guard for an isolated collaborator draft. */
  baseDocumentUpdatedAt?: string;
  collaboratorDraftUpdatedAt?: string | null;
}

export interface DocumentCompareResult {
  revisions: DocumentRevision[];
  diff: { from: string; to: string; lines: DiffLine[]; stats: { added: number; removed: number } };
}

/**
 * The management surface shared by the Handbook Manager, Resource Manager and
 * Article Manager. Production talks to `/api/documents*`; the demo implements
 * the identical contract against the mock store, re-running the same
 * authorization rules so the demo exercises the real rejection paths.
 */
export interface DocumentsAdminService {
  list(type: DocumentType): Promise<PortalDocument[]>;
  get(type: DocumentType, slug: string): Promise<PortalDocument | null>;
  create(input: CreateDocumentInput): Promise<PortalDocument>;
  saveDraft(id: string, patch: SaveDraftInput): Promise<PortalDocument>;
  /** Version classification is derived from document structure; callers cannot pick a bump. */
  publish(id: string, options?: { changeSummary?: string }): Promise<PortalDocument>;
  setHidden(id: string, hidden: boolean): Promise<PortalDocument>;
  archive(id: string): Promise<PortalDocument>;
  restoreArchived(id: string): Promise<PortalDocument>;
  reorder(type: DocumentType, order: string[]): Promise<PortalDocument[]>;
  revisions(documentId: string): Promise<DocumentRevision[]>;
  compare(documentId: string, fromRevisionId: string, toRevisionId?: string): Promise<DocumentCompareResult>;
  /** Restore points the current content at an existing revision without adding history or a version. */
  restoreRevision(documentId: string, revisionId: string): Promise<PortalDocument>;
  addCollaborator(documentId: string, staffId: string): Promise<PortalDocument>;
  acknowledgeCollaborator(documentId: string): Promise<PortalDocument>;
  removeCollaborator(documentId: string, staffId: string): Promise<PortalDocument>;
  acceptCollaboratorDraft(documentId: string, staffId: string): Promise<PortalDocument>;
  dismissCollaboratorDraft(documentId: string, staffId: string): Promise<PortalDocument>;
}

export interface HandbookService {
  list(): Promise<HandbookArticle[]>;
  getBySlug(slug: string): Promise<HandbookArticle | null>;
}

export interface ModerationService {
  getGuide(): Promise<{ procedures: ModerationProcedure[]; punishments: PunishmentGuideline[] }>;
}

export interface SearchService {
  search(query: string, user: StaffMember): Promise<SearchResult[]>;
}

export interface TrainingTrackInput {
  id?: string;
  title: string;
  description?: string;
  icon?: string;
  accent?: string;
  requirement?: TrainingRequirement;
  eligibleStaffIds?: string[];
  status?: TrainingContentStatus;
  archived?: boolean;
  order?: number;
  metadata?: Record<string, string>;
}

export interface TrainingModuleInput {
  id?: string;
  trackId: string;
  title: string;
  description?: string;
  instructions?: string;
  type?: TrainingModuleType;
  sections?: Array<{ id?: string; heading: string; body: string }>;
  quiz?: QuizQuestion[];
  passingScore?: number;
  completionRule?: TrainingCompletionRule;
  status?: TrainingContentStatus;
  publish?: boolean;
  archived?: boolean;
  order?: number;
  metadata?: Record<string, string>;
}

export interface TrainingAssignmentInput {
  staffId: string;
  trackId: string;
  moduleIds: string[];
  dueDate: string | null;
  note: string | null;
}

export interface TrainingService {
  /* Reader (trainee-facing) */
  getTracks(): Promise<TrainingTrack[]>;
  getModule(moduleId: string): Promise<{ module: TrainingModule; track: TrainingTrack } | null>;
  getProgress(staffId: string): Promise<TrainingProgressRecord[]>;
  startModule(staffId: string, moduleId: string): Promise<TrainingProgressRecord>;
  completeModule(staffId: string, moduleId: string, score: number | null): Promise<TrainingProgressRecord>;
  /* Assignments & logs (mentorship console / team training dashboard) */
  assign(input: TrainingAssignmentInput): Promise<TrainingAssignment[]>;
  unassign(assignmentId: string, reason: string): Promise<void>;
  listAssignments(filter?: { staffId?: string; status?: TrainingAssignmentStatus; trackId?: string }): Promise<TrainingAssignment[]>;
  listAssignmentLog(filter?: { staffId?: string; status?: TrainingAssignmentStatus }): Promise<TrainingAssignmentLogRow[]>;
  listCompletions(filter?: { staffId?: string }): Promise<TrainingProgressSummaryRow[]>;
  memberOverview(staffId: string): Promise<MemberTrainingOverview>;
  /* Builder (Training Builder tool) */
  listCatalog(): Promise<TrainingTrack[]>;
  saveTrack(input: TrainingTrackInput): Promise<TrainingTrack>;
  saveModule(input: TrainingModuleInput): Promise<TrainingModule>;
  setTrackStatus(trackId: string, status: TrainingContentStatus): Promise<TrainingTrack>;
  setModuleStatus(moduleId: string, status: TrainingContentStatus): Promise<TrainingModule>;
  reorderTracks(ids: string[]): Promise<TrainingTrack[]>;
  reorderModules(trackId: string, ids: string[]): Promise<TrainingModule[]>;
  deleteTrack(trackId: string): Promise<void>;
}

export interface AnnouncementService {
  list(): Promise<Announcement[]>;
  create(input: { title: string; content: string; priority: AnnouncementPriority; pinned: boolean }, authorId: string): Promise<Announcement>;
  markRead(id: string, userId: string): Promise<void>;
  markAllRead(userId: string): Promise<void>;
}

export interface NotificationService {
  list(userId: string): Promise<Notification[]>;
  markRead(id: string): Promise<void>;
  markAllRead(userId: string): Promise<void>;
}

/** Input for creating/updating a calendar event through the Calendar Manager. */
export interface CalendarEventInput {
  title: string;
  type: CalendarEventType;
  description?: string;
  /** ISO timestamp. Absolute instant; each client renders its own timezone. */
  start: string;
  end?: string | null;
  allDay?: boolean;
  location?: string | null;
  relatedStaffId?: string | null;
}

export interface CalendarService {
  /** Reader scope returns live events only; manage scope includes archived events. */
  listEvents(scope?: "reader" | "manage"): Promise<CalendarEvent[]>;
  getUpcoming(limit: number): Promise<CalendarEvent[]>;
  /** Management operations — permission checked by the server (or the demo guard). */
  createEvent(input: CalendarEventInput): Promise<CalendarEvent>;
  updateEvent(id: string, patch: Partial<CalendarEventInput>): Promise<CalendarEvent>;
  setEventArchived(id: string, archived: boolean): Promise<CalendarEvent>;
  deleteEvent(id: string): Promise<void>;
}

export interface DashboardSummary {
  staffOnline: number;
  staffTotal: number;
  evaluationsPending: number;
  evaluationsCompletedThisQuarter: number;
  trainingProgress: number;
  upcomingBirthdays: number;
  nextBirthday: StaffMember | null;
  activity: ActivityItem[];
  announcements: Announcement[];
  upcoming: CalendarEvent[];
}

export interface DashboardService {
  getSummary(userId: string): Promise<DashboardSummary>;
}

export interface RequestService {
  listMine(staffId: string): Promise<StaffRequest[]>;
  listAll(): Promise<StaffRequest[]>;
  create(input: { staffId: string; type: RequestType; title: string; description: string; startDate: string | null; endDate: string | null }): Promise<StaffRequest>;
  updateStatus(id: string, status: RequestStatus, reviewerId: string, note: string): Promise<StaffRequest>;
}

export interface SuggestionService {
  list(): Promise<Suggestion[]>;
  create(input: { title: string; description: string; category: string; authorId: string }): Promise<Suggestion>;
  toggleVote(id: string, userId: string): Promise<Suggestion>;
  updateStatus(id: string, status: SuggestionStatus): Promise<Suggestion>;
}

/* ------------------------------------------------------------------ */
/*  Governance                                                         */
/* ------------------------------------------------------------------ */
export interface AuditFilters {
  query?: string;
  action?: AuditAction | "all";
  severity?: AuditSeverity | "all";
  actorId?: string | null;
  targetId?: string | null;
  limit?: number;
}
export interface AuditStats {
  total: number;
  today: number;
  critical: number;
  byAction: Array<{ action: string; count: number }>;
  bySeverity: Array<{ severity: AuditSeverity; count: number }>;
  byActor: Array<{ actor: string; count: number }>;
  timeline: Array<{ label: string; value: number }>;
}
export interface AuditService {
  list(filters?: AuditFilters): Promise<AuditEntry[]>;
  record(entry: { actorId: string | null; action: AuditAction; targetType?: AuditEntry["targetType"]; targetId?: string | null; severity?: AuditSeverity; summary: string; detail?: string | null; impersonating?: string | null }): Promise<void>;
  stats(): Promise<AuditStats>;
}

export interface PermissionsService {
  list(): Promise<PermissionOverride[]>;
  setOverride(input: { scope: "rank" | "user"; target: string; permission: string; effect: "allow" | "deny"; note?: string | null }, actorId: string): Promise<PermissionOverride[]>;
  removeOverride(id: string, actorId: string): Promise<PermissionOverride[]>;
  reset(actorId: string): Promise<PermissionOverride[]>;
}

export interface SessionService {
  list(userId: string): Promise<SessionInfo[]>;
  revoke(sessionId: string, actorId: string): Promise<void>;
  revokeOthers(userId: string, actorId: string): Promise<void>;
  rotateTokenVersion(staffId: string, actorId: string): Promise<number>;
  setAccountStatus(staffId: string, status: AccountStatus, reason: string, actorId: string): Promise<StaffMember>;
  /** Administrative view over every account the caller is permitted to see. */
  listAll(): Promise<AdminSessionsSnapshot>;
  /** Revoke a single session belonging to any permitted account. */
  revokeForAccount(sessionId: string): Promise<void>;
  /** Revoke every session for an account (the caller's current session survives). */
  revokeAccountSessions(staffId: string): Promise<number>;
}

/** One account in the administrative Sessions & Tokens tool. */
export interface AdminSessionAccount {
  id: string;
  modId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  rank: Role;
  status: AccountStatus;
  tokenVersion: number;
  /** True for the signed-in account itself. */
  self: boolean;
  /** False when the rank ceiling blocks management of this account. */
  manageable: boolean;
}

/** A session row as returned by the administrative endpoint. */
export interface AdminSessionRow {
  id: string;
  userId: string;
  device: string;
  location: string;
  issuedAt: string;
  lastActive: string;
  expiresAt: string;
  current: boolean;
  tokenVersion: number;
  /** The session's token version is older than the account's — already rejected. */
  stale: boolean;
  /** Present only for holders of view:ip_details. */
  ip?: string | null;
}

export interface AdminSessionsSnapshot {
  accounts: AdminSessionAccount[];
  sessions: AdminSessionRow[];
  canManage: boolean;
  canViewIp: boolean;
}

/** One recorded authentication event in the Login History tool. */
export interface LoginHistoryRecord {
  id: string;
  at: string;
  action: string;
  severity: string;
  summary: string;
  detail: string | null;
  success: boolean;
  /** Sign-in route recorded with the event, or null when not recorded. */
  method: string | null;
  sessionId: string | null;
  /** Present only for holders of view:ip_details. */
  ip?: string | null;
}

export interface LoginHistoryAccount {
  id: string;
  modId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  rank: Role;
  status: AccountStatus;
  /** Total recorded authentication events for this account. */
  records: number;
  lastAt: string | null;
}

export interface LoginHistoryPage {
  account: Omit<LoginHistoryAccount, "records" | "lastAt">;
  records: LoginHistoryRecord[];
  total: number;
  limit: number;
  offset: number;
  canViewIp: boolean;
}

export interface LoginHistoryQuery {
  staffId: string;
  limit?: number;
  offset?: number;
  outcome?: "all" | "success" | "failure";
  q?: string;
  order?: "asc" | "desc";
}

/** Dedicated login-history security tool (separate from the audit log). */
export interface LoginHistoryService {
  listAccounts(): Promise<{ accounts: LoginHistoryAccount[]; canViewIp: boolean }>;
  history(query: LoginHistoryQuery): Promise<LoginHistoryPage>;
}

export interface MentorshipService {
  /**
   * Warnings only. Individual mentor assignment was retired: mentors are the
   * people Team Manager puts on a team, and every warning is filed as a linked
   * Staff Record by the same workflow.
   */
  listWarnings(staffId?: string): Promise<StaffWarning[]>;
  issueWarning(input: { staffId: string; severity: WarningSeverity; reason: string; expectations: string; reviewDate: string | null }, actorId: string): Promise<StaffWarning>;
  acknowledgeWarning(id: string, staffId: string): Promise<StaffWarning>;
}

export interface PortalMetrics {
  generatedAt: string;
  team: {
    total: number; active: number; away: number; onLeave: number; inactive: number; newThisQuarter: number; avgTenureMonths: number;
    byRole: Array<{ label: string; value: number; hex: string }>;
    byTimezone: Array<{ label: string; value: number }>;
  };
  standing: {
    average: number;
    distribution: Array<{ label: string; value: number; hex: string }>;
    migrations: Array<{ from: string; to: string; count: number }>;
    trend: number[];
  };
  moderation: {
    reports: number; tickets: number; actions: number;
    mix: Array<{ label: string; value: number; hex: string }>;
    avgResponseMinutes: number;
    hourly: number[];
    weekly: number[];
    perMember: Array<{ label: string; value: number }>;
  };
  training: {
    completion: number; quizAverage: number; overdue: number; assigned: number;
    byTrack: Array<{ label: string; value: number }>;
    funnel: Array<{ label: string; started: number; completed: number; total: number }>;
  };
  evaluations: {
    completed: number; scheduled: number; avgScore: number; acknowledgementRate: number;
    scoreDistribution: number[];
    byCategory: Array<{ label: string; value: number }>;
  };
  requests: { total: number; avgResolutionHours: number; slaBreaches: number; byType: Array<{ label: string; value: number }>; byStatus: Array<{ label: string; value: number }> };
  suggestions: { total: number; implementationRate: number; totalVotes: number; byStatus: Array<{ label: string; value: number }>; topVoted: Array<{ label: string; value: number }> };
  engagement: { messages: number; voiceHours: number; activityByRole: Array<{ label: string; value: number }>; busiest: Array<{ label: string; value: number }> };
  security: { sessionsActive: number; sessionsExpired: number; failedLogins: number; impersonations: number; accountsDisabled: number; accountsTerminated: number; auditEvents: number; criticalEvents: number; permissionOverrides: number; warnings: number };
  portal: { pageViews: Array<{ label: string; value: number }>; searchQueries: Array<{ label: string; value: number }>; featureAdoption: Array<{ label: string; value: number }>; deviceMix: Array<{ label: string; value: number }> };
}

export interface AnalyticsService {
  getMetrics(): Promise<PortalMetrics>;
}


export interface RecordsService {
  list(staffId?: string): Promise<StaffRecord[]>;
  create(input: { staffId: string; kind: StaffRecordKind; severity?: WarningSeverity | null; title: string; body: string; reviewAt?: string | null }): Promise<StaffRecord>;
  resolve(id: string, resolutionNote: string): Promise<void>;
  acknowledge(id: string): Promise<void>;
}

/** Restricted internal record manager; distinct from member-visible /records. */
export interface StaffRecordsManagerService {
  list(filters?: { staffId?: string; type?: string; status?: string; q?: string }): Promise<InternalStaffRecord[]>;
  create(input: InternalRecordInput): Promise<InternalStaffRecord>;
  edit(id: string, patch: InternalRecordInput): Promise<InternalStaffRecord>;
  resolve(id: string, resolution: string): Promise<InternalStaffRecord>;
  archive(id: string): Promise<InternalStaffRecord>;
  restore(id: string): Promise<InternalStaffRecord>;
  remove(id: string): Promise<void>;
}

/** Staff profile timeline and manager read the same events, not internal records. */
export interface StaffHistoryManagerService {
  list(filters?: { staffId?: string; type?: string; q?: string; includeArchived?: boolean }): Promise<HistoryEvent[]>;
  create(input: HistoryInput): Promise<HistoryEvent>;
  edit(id: string, patch: HistoryInput): Promise<HistoryEvent>;
  archive(id: string): Promise<HistoryEvent>;
  restore(id: string): Promise<HistoryEvent>;
  remove(id: string): Promise<void>;
}

export interface ChangelogService {
  /** Published entries for everyone; drafts/archived for authorized managers. */
  list(): Promise<DevelopmentLogEntry[]>;
  create(input: DevelopmentLogInput): Promise<DevelopmentLogEntry>;
  update(id: string, patch: Partial<Omit<DevelopmentLogInput, "status">> & { status?: DevelopmentLogEntry["status"] }): Promise<DevelopmentLogEntry>;
  remove(id: string): Promise<void>;
}

/* ------------------------------------------------------------------ */
/*  Per-account settings, uploads and profile links                    */
/* ------------------------------------------------------------------ */
export interface SettingsService {
  /** Loads the signed-in member's saved settings (theme, accent, palette, appearance). */
  load(): Promise<UserSettings | null>;
  saveAppearance(appearance: AppearanceSettings): Promise<void>;
  saveTheme(patch: Partial<Pick<UserSettings, "theme" | "accentId" | "accentCustom" | "paletteId" | "paletteCustom">>): Promise<void>;
  saveNotifications(notifications: UserPreferences["notifications"]): Promise<void>;
  /** Persists the interface language (dictionary codes from lib/i18n). */
  saveDateFormat(format: import("@/lib/dates").DateFormat): Promise<void>;
  saveLanguage(language: string): Promise<void>;
  reset(): Promise<void>;
  listLinks(staffId: string): Promise<ProfileLink[]>;
  addLink(staffId: string, input: { staffId?: string | null; displayName: string; avatar?: string | null; relationship: ProfileLink["relationship"]; since?: string | null; note?: string | null }, actorId: string): Promise<ProfileLink[]>;
  confirmLink(staffId: string, linkId: string): Promise<ProfileLink[]>;
  removeLink(staffId: string, linkId: string): Promise<ProfileLink[]>;
}

export interface BackgroundsService {
  list(): Promise<SavedBackground[]>;
  create(input: SavedBackgroundInput): Promise<SavedBackground>;
  update(id: string, patch: Partial<Omit<SavedBackgroundInput, "kind">>): Promise<{ background: SavedBackground; appearance: AppearanceSettings | null }>;
  remove(id: string): Promise<{ appearance: AppearanceSettings | null }>;
}

export interface UploadService {
  /** True when Cloudinary credentials are present. */
  isConfigured(): boolean;
  /** Uploads to Cloudinary and returns the secure URL stored in the backend. */
  uploadImage(file: File, folder?: string): Promise<string>;
  /**
   * Uploads animated-background media (GIF or MP4) to Cloudinary and returns
   * the secure URL. When media storage is not configured this rejects — callers
   * must then fall back to a session-only preview, never to localStorage.
   */
  uploadMedia(file: File, folder?: string): Promise<string>;
  /** Validates a pasted URL — stored directly, bypassing Cloudinary. */
  useUrl(url: string): Promise<string>;
}

/* ------------------------------------------------------------------ */
/*  Teams                                                              */
/* ------------------------------------------------------------------ */
export interface TeamService {
  list(includeArchived?: boolean): Promise<Team[]>;
  getById(id: string): Promise<Team | null>;
  getForStaff(staffId: string): Promise<Team | null>;
  create(input: { name: string; description?: string; focus?: TeamFocus; color?: string; avatar?: string | null; banner?: string | null; bannerPosition?: number; mentorIds?: string[]; memberIds?: string[] }, actorId: string): Promise<Team>;
  update(teamId: string, patch: Partial<Pick<Team, "name" | "description" | "focus" | "color" | "avatar" | "banner" | "bannerPosition">>, actorId: string): Promise<Team>;
  setArchived(teamId: string, archived: boolean, actorId: string): Promise<Team>;
  remove(teamId: string, actorId: string): Promise<void>;
  setMembers(teamId: string, memberIds: string[], actorId: string): Promise<Team>;
  setMentors(teamId: string, mentorIds: string[], actorId: string): Promise<Team>;
  postBulletin(teamId: string, body: string, authorId: string): Promise<Team>;
  removeBulletin(teamId: string, bulletinId: string): Promise<Team>;
  getStats(): Promise<TeamStats[]>;
  listCommendations(staffId?: string): Promise<Commendation[]>;
  commend(input: { staffId: string; title: string; body: string }, actorId: string): Promise<Commendation>;
  listSchedules(filter?: { staffId?: string; mentorId?: string; publishedOnly?: boolean }): Promise<EvaluationSchedule[]>;
  publishSchedule(id: string, actorId: string): Promise<EvaluationSchedule>;
  rescheduleSchedule(id: string, date: string, actorId: string): Promise<EvaluationSchedule>;
  sweepMissed(actorId: string | null): Promise<number>;
}

export interface ApplicationsService {
  get(): Promise<ApplicationManagerSnapshot>;
  set(patch: Partial<Pick<StaffApplicationSettings, "open" | "closedMessage" | "opensAt" | "activeFormId">>, actorId?: string): Promise<ApplicationManagerSnapshot>;
  createForm(input: ApplicationFormInput): Promise<ApplicationManagerSnapshot>;
  saveForm(id: string, input: ApplicationFormInput): Promise<ApplicationManagerSnapshot>;
  duplicateForm(id: string, versionLabel: string): Promise<ApplicationManagerSnapshot>;
  transitionForm(id: string, action: "publish" | "archive" | "restore" | "activate", force?: boolean): Promise<ApplicationManagerSnapshot>;
  listSubmissions(query?: string): Promise<ApplicationSubmission[]>;
  updateSubmission(input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }): Promise<ApplicationSubmission[]>;
  getPublic(): Promise<ApplicationPublicState>;
  submitPublic(input: ApplicationSubmitInput): Promise<{ message: string }>;
  getProfileHistory(staffId: string): Promise<ApplicationProfileHistoryItem[]>;
  getPrivacy(): Promise<ApplicationPrivacySetting>;
  setPrivacy(showHistory: boolean): Promise<ApplicationPrivacySetting>;
}
