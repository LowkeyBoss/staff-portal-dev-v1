import { APP_CONFIG } from "@/config/app.config";
import type {
  ActivityItem, Announcement, AuditAction, AuditEntry, AuditSeverity, CalendarEvent, ChangelogEntry, Commendation, Evaluation,
  EvaluationSchedule, HistoryEvent, Notification, PermissionOverride, ProfileLink, SessionInfo, StaffApplicationSettings,
  StaffMember, StaffRequest, StaffWarning, Suggestion, Team, TrainingAssignment, TrainingProgressRecord, TrainingTrack,
} from "@/lib/types";
import { IMPLEMENTATION_CHANGES, foldImplementationRows, IMPL_FOLD_ID, type DevelopmentLogEntry } from "@/lib/development-log";
import { WARNING_RECORD_LINK, warningMirrorId, type InternalStaffRecord } from "@/lib/staff-governance";
import { sleep, uid } from "@/lib/utils";
import type { DocumentRevision, DocumentSlugAlias, PortalDocument } from "@/lib/documents";
import type { ApplicationForm, ApplicationStatusEvent, ApplicationSubmission } from "@/lib/applications";
import { APPLICATION_DEMO_SEED_VERSION, demoApplicationForms, demoApplicationStatusHistory, demoApplicationSubmissions, LEGACY_DEMO_APPLICATION_EVENT_IDS, LEGACY_DEMO_APPLICATION_FORM_IDS, LEGACY_DEMO_APPLICATION_SUBMISSION_IDS } from "@/data/applications-demo";
import { STAFF_SEED } from "@/data/staff";
import { EVALUATIONS_SEED } from "@/data/evaluations";
import { TRAINING_PROGRESS_SEED, TRAINING_TRACKS } from "@/data/training";
import { iso } from "@/data/dates";
import { ACTIVITY_SEED, ANNOUNCEMENTS_SEED, CALENDAR_SEED, HISTORY_SEED, NOTIFICATIONS_SEED } from "@/data/feed";
import { REQUESTS_SEED, SUGGESTIONS_SEED } from "@/data/community";
import { initialRevision, seedDemoDocuments } from "./documents-seed";

/**
 * In-memory mock database. Mutations persist to localStorage for the current day so demo
 * changes survive reloads, while relative dates in the seed stay fresh.
 */
export interface MockState {
  version: number;
  seededOn: string;
  staff: StaffMember[];
  evaluations: Evaluation[];
  announcements: Announcement[];
  notifications: Notification[];
  requests: StaffRequest[];
  suggestions: Suggestion[];
  history: HistoryEvent[];
  privateRecords: InternalStaffRecord[];
  activity: ActivityItem[];
  calendar: CalendarEvent[];
  /** Editable curriculum: the Training Builder writes here, readers see published content. */
  trainingTracks: TrainingTrack[];
  /** Track-level assignments with an embedded append-only event log. */
  trainingAssignments: TrainingAssignment[];
  trainingProgress: TrainingProgressRecord[];
  favorites: Record<string, string[]>;
  /** Documentation library (handbook chapters + resources) in the canonical document shape. */
  documents: PortalDocument[];
  documentRevisions: DocumentRevision[];
  /** Old slugs that still resolve, so renamed documents keep their deep links. */
  documentSlugAliases: DocumentSlugAlias[];
  audit: AuditEntry[];
  overrides: PermissionOverride[];
  warnings: StaffWarning[];
  sessions: SessionInfo[];
  counters: { failedLogins: number; impersonations: number; searches: number };
  teams: Team[];
  commendations: Commendation[];
  schedules: EvaluationSchedule[];
  profileLinks: Record<string, ProfileLink[]>;
  applications: StaffApplicationSettings;
  applicationForms: ApplicationForm[];
  applicationSubmissions: ApplicationSubmission[];
  applicationStatusHistory: ApplicationStatusEvent[];
  applicationSeedVersion: number;
  /** Explicit demo-only opt-in; unset/missing always means private. */
  applicationPrivacy: Record<string, boolean>;
  changelog: ChangelogEntry[];
  developmentLog: DevelopmentLogEntry[];
}

export const clone = <T,>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const todayKey = () => new Date().toISOString().slice(0, 10);
export const nowIso = () => new Date().toISOString();

const ACTIVITY_TO_ACTION: Record<string, AuditAction> = {
  promotion: "staff.role_changed",
  training: "training.completed",
  evaluation: "evaluation.completed",
  suggestion: "suggestion.created",
  request: "request.created",
  announcement: "announcement.created",
  join: "staff.added",
  leave: "staff.status_changed",
  standing: "staff.standing_changed",
  moderation: "staff.profile_updated",
};

function seedAudit(staff: StaffMember[], history: HistoryEvent[], activity: ActivityItem[]): AuditEntry[] {
  const name = (id: string | null) => staff.find((s) => s.id === id)?.displayName ?? "System";
  const fromHistory: AuditEntry[] = history.map((h) => ({
    id: `AU-h-${h.id}`,
    at: h.date,
    actorId: h.actorId,
    actorName: name(h.actorId),
    impersonating: null,
    action: (h.type === "promotion" || h.type === "demotion" ? "staff.role_changed" : h.type === "standing_change" ? "staff.standing_changed" : h.type === "added" ? "staff.added" : h.type === "removed" ? "staff.removed" : h.type === "leave" || h.type === "return" ? "staff.status_changed" : "staff.profile_updated") as AuditAction,
    targetType: "staff",
    targetId: h.staffId,
    targetName: name(h.staffId),
    severity: h.type === "removed" || h.type === "demotion" ? "warning" : "notice",
    summary: h.note,
    detail: `${h.from ?? "—"} → ${h.to ?? "—"}`,
    ip: "10.0.0.42",
  }));
  const fromActivity: AuditEntry[] = activity.map((a) => ({
    id: `AU-a-${a.id}`,
    at: a.createdAt,
    actorId: a.staffId,
    actorName: name(a.staffId),
    impersonating: null,
    action: ACTIVITY_TO_ACTION[a.type] ?? "settings.updated",
    targetType: null,
    targetId: null,
    targetName: null,
    severity: "info",
    summary: a.message,
    detail: null,
    ip: "10.0.0.42",
  }));
  const authEvents: AuditEntry[] = [
    { id: "AU-1", at: nowIso(), actorId: "PH-0001", actorName: "Carlos", impersonating: null, action: "auth.login", targetType: "session", targetId: "ses-current", targetName: "This device", severity: "info", summary: "Signed in with username and password", detail: "Token version 1 · TTL 60m", ip: "10.0.0.42" },
    { id: "AU-2", at: new Date(Date.now() - 3_600_000 * 26).toISOString(), actorId: "PH-0014", actorName: "Lena Marsh", impersonating: null, action: "auth.login_failed", targetType: null, targetId: null, targetName: null, severity: "warning", summary: "Failed sign-in attempt (incorrect password)", detail: "3 attempts in 5 minutes", ip: "84.12.9.7" },
    { id: "AU-3", at: new Date(Date.now() - 3_600_000 * 50).toISOString(), actorId: "PH-0002", actorName: "Priya Nair", impersonating: null, action: "auth.token_rotated", targetType: "portal", targetId: "PH-0014", targetName: "Lena Marsh", severity: "critical", summary: "Token version rotated — all sessions invalidated", detail: "Account disabled pending review", ip: "10.0.0.44" },
    { id: "AU-4", at: new Date(Date.now() - 3_600_000 * 74).toISOString(), actorId: "PH-0004", actorName: "Sab", impersonating: null, action: "warning.issued", targetType: "staff", targetId: "PH-0014", targetName: "Lena Marsh", severity: "warning", summary: "Final warning issued for extended inactivity without contact", detail: "Review in 30 days", ip: "10.0.0.51" },
    { id: "AU-5", at: new Date(Date.now() - 3_600_000 * 96).toISOString(), actorId: "PH-0001", actorName: "Carlos", impersonating: "PH-0015", action: "auth.impersonate", targetType: "staff", targetId: "PH-0015", targetName: "Bob", severity: "critical", summary: "Started a read-only impersonation session", detail: "Ended after 12 minutes", ip: "10.0.0.42" },
  ];
  // A realistic spread of recorded authentication activity across several
  // accounts so the Login History tool has genuine data to page through in the
  // demo environment (production reads the real audit table).
  const devices = ["Chrome · Windows", "Safari · macOS", "Firefox · Linux", "Chrome · Android", "Safari · iOS"];
  const synthetic: AuditEntry[] = [];
  const seedAccounts = staff.slice(0, 8);
  seedAccounts.forEach((member, index) => {
    const events = 6 + ((index * 7) % 30);
    for (let i = 0; i < events; i++) {
      const failed = (i + index) % 9 === 0;
      const at = new Date(Date.now() - (i * 11 + index * 3) * 3_600_000).toISOString();
      const device = devices[(i + index) % devices.length]!;
      const discord = (i + index) % 4 === 0;
      synthetic.push({
        id: `AU-lg-${member.id}-${i}`,
        at,
        actorId: member.id,
        actorName: member.displayName,
        impersonating: null,
        action: failed ? "auth.login_failed" : "auth.login",
        targetType: failed ? null : "session",
        targetId: failed ? null : `ses-h-${member.id}-${i}`,
        targetName: failed ? null : device,
        severity: failed ? "warning" : "info",
        summary: failed
          ? "Failed sign-in attempt"
          : discord
            ? "Signed in with Discord"
            : "Signed in with username and password",
        detail: `${device} · token v1`,
        ip: "10.0.0.42",
      });
    }
  });
  return [...authEvents, ...synthetic, ...fromHistory, ...fromActivity].sort((a, b) => b.at.localeCompare(a.at));
}

function seedDevelopmentLog(): DevelopmentLogEntry[] {
  const recordedAt = nowIso();
  // One entry = one version: the seven implementation changes ship as a single
  // bundle (category NULL + sections), never as seven invented dated events.
  return [{
    ...foldImplementationRows(IMPLEMENTATION_CHANGES),
    recordedAt, precision: "time" as const, status: "published" as const,
    version: null, build: null, source: "Demo initialization", author: null,
    createdAt: recordedAt, updatedAt: recordedAt,
  }];
}

/**
 * The restricted Staff Record that mirrors a member-visible warning — same
 * mapping as migration 0006 and the production POST transaction. Shared by the
 * demo seed, load-time backfill, issueWarning and the missed-evaluation sweep.
 */
export function makeWarningMirror(warning: StaffWarning): InternalStaffRecord {
  const title = warning.reason.slice(0, 140);
  const link = WARNING_RECORD_LINK[warning.severity];
  return {
    id: warningMirrorId(warning.id),
    staffId: warning.staffId,
    type: link.type,
    title,
    severity: link.severity,
    description: warning.expectations?.trim() ? `${title}\n\nExpectations: ${warning.expectations.trim()}` : title,
    occurredAt: warning.createdAt,
    createdBy: warning.issuedBy || "system",
    status: "open",
    resolution: null, resolvedBy: null, resolvedAt: null, archivedAt: null,
    followUpAt: warning.reviewDate,
    internalNotes: `Filed from the member-visible warning workflow (${warning.id}).`,
    sourceWarningId: warning.id,
    createdAt: warning.createdAt,
    updatedAt: warning.createdAt,
  };
}

function seed(): MockState {
  const staff = clone(STAFF_SEED);
  const teams = seedTeams();
  const history = clone(HISTORY_SEED);
  const activity = clone(ACTIVITY_SEED);
  // One document set: revisions point at the same timestamps as the documents.
  const documents = seedDemoDocuments();
  // Seeded warnings exist in both worlds from the start: the member-visible
  // warning and its restricted Staff Record mirror (link recorded both ways).
  const warnings: StaffWarning[] = [
    { id: "WN-2", staffId: "PH-0014", issuedBy: "PH-0004", severity: "final", reason: "No contact for five weeks and unresponsive to staff pings.", expectations: "Make contact with an administrator before the review date or removal will be considered.", createdAt: new Date(Date.now() - 86_400_000 * 20).toISOString(), acknowledgedAt: null, reviewDate: new Date(Date.now() + 86_400_000 * 10).toISOString() },
    { id: "WN-3", staffId: "PH-0019", issuedBy: "PH-0005", severity: "verbal", reason: "Posted a warning without using the template.", expectations: "Use the warning template for every formal warning.", createdAt: new Date(Date.now() - 86_400_000 * 9).toISOString(), acknowledgedAt: new Date(Date.now() - 86_400_000 * 9).toISOString(), reviewDate: null },
  ];
  const seededMirrors = warnings.map((warning) => {
    const mirror = makeWarningMirror(warning);
    warning.recordId = mirror.id;
    return mirror;
  });
  return {
    version: APP_CONFIG.mock.seedVersion,
    seededOn: todayKey(),
    staff,
    evaluations: clone(EVALUATIONS_SEED),
    announcements: clone(ANNOUNCEMENTS_SEED),
    notifications: clone(NOTIFICATIONS_SEED),
    requests: clone(REQUESTS_SEED),
    suggestions: clone(SUGGESTIONS_SEED),
    history,
    privateRecords: seededMirrors,
    activity,
    calendar: clone(CALENDAR_SEED),
    trainingTracks: seedTrainingTracks(),
    trainingAssignments: seedTrainingAssignments(),
    trainingProgress: clone(TRAINING_PROGRESS_SEED),
    favorites: { "PH-0001": ["RS-raids", "RS-warning-template", "RS-evaluation-template"] },
    documents,
    documentRevisions: documents.map((doc) => initialRevision(doc)),
    documentSlugAliases: [],
    audit: seedAudit(staff, history, activity),
    overrides: [
      { id: "PO-1", scope: "rank", target: "senior_mod", permission: "view:analytics", effect: "allow", note: "Senior moderators get read-only analytics during the Q3 pilot.", updatedBy: "PH-0001", updatedAt: new Date(Date.now() - 86_400_000 * 12).toISOString() },
    ],
    warnings,
    sessions: [
      { id: "ses-current", ip: "203.0.113.10", userId: "PH-0001", device: "This device · Chrome · macOS", location: "New York, US", issuedAt: new Date(Date.now() - 3_600_000).toISOString(), lastActive: nowIso(), expiresAt: new Date(Date.now() + 3_600_000).toISOString(), current: true, tokenVersion: 1 },
      { id: "ses-2", ip: "198.51.100.24", userId: "PH-0001", device: "iPhone · Discord in-app browser", location: "New York, US", issuedAt: new Date(Date.now() - 86_400_000).toISOString(), lastActive: new Date(Date.now() - 3_600_000 * 19).toISOString(), expiresAt: new Date(Date.now() + 3_600_000 * 5).toISOString(), current: false, tokenVersion: 1 },
      { id: "ses-3", ip: "203.0.113.77", userId: "PH-0001", device: "Windows · Firefox", location: "London, UK", issuedAt: new Date(Date.now() - 86_400_000 * 2).toISOString(), lastActive: new Date(Date.now() - 3_600_000 * 70).toISOString(), expiresAt: new Date(Date.now() - 3_600_000 * 10).toISOString(), current: false, tokenVersion: 0 },
      // A handful of other accounts have demo sessions so the administrative
      // Sessions & Tokens tool has more than one account to work with.
      { id: "ses-4", ip: "198.51.100.5", userId: "PH-0002", device: "Chrome · Windows", location: "Mumbai, IN", issuedAt: new Date(Date.now() - 3_600_000 * 6).toISOString(), lastActive: new Date(Date.now() - 3_600_000 * 2).toISOString(), expiresAt: new Date(Date.now() + 3_600_000 * 18).toISOString(), current: false, tokenVersion: 1 },
      { id: "ses-5", ip: "203.0.113.140", userId: "PH-0005", device: "Safari · macOS", location: "Berlin, DE", issuedAt: new Date(Date.now() - 86_400_000 * 3).toISOString(), lastActive: new Date(Date.now() - 3_600_000 * 30).toISOString(), expiresAt: new Date(Date.now() + 3_600_000 * 12).toISOString(), current: false, tokenVersion: 1 },
      { id: "ses-6", ip: "198.51.100.61", userId: "PH-0010", device: "Chrome · Android", location: "Manila, PH", issuedAt: new Date(Date.now() - 3_600_000 * 40).toISOString(), lastActive: new Date(Date.now() - 3_600_000 * 4).toISOString(), expiresAt: new Date(Date.now() + 3_600_000 * 8).toISOString(), current: false, tokenVersion: 1 },
      { id: "ses-7", ip: "203.0.113.9", userId: "PH-0015", device: "Firefox · Linux", location: "Toronto, CA", issuedAt: new Date(Date.now() - 86_400_000 * 5).toISOString(), lastActive: new Date(Date.now() - 86_400_000 * 2).toISOString(), expiresAt: new Date(Date.now() - 3_600_000).toISOString(), current: false, tokenVersion: 0 },
    ],
    counters: { failedLogins: 1, impersonations: 1, searches: 0 },
    teams,
    commendations: [
      { id: "CM-1", staffId: "PH-0010", issuedBy: "PH-0006", title: "Outstanding event moderation", body: "Ran voice moderation for Drag Trivia Night single-handedly and kept it joyful.", createdAt: new Date(Date.now() - 86_400_000 * 5).toISOString() },
      { id: "CM-2", staffId: "PH-0015", issuedBy: "PH-0005", title: "Fastest Academy completion", body: "Finished the Junior Moderator Academy with a 95% assessment score.", createdAt: new Date(Date.now() - 86_400_000 * 11).toISOString() },
    ],
    schedules: seedSchedules(staff, teams),
    profileLinks: {},
    applications: { open: true, closedMessage: "Staff applications are currently closed. Watch #announcements for the next recruitment round.", opensAt: null, activeFormId: "DEMO-APP-SEED-FORM-OPS-14", updatedBy: "PH-0001", updatedAt: nowIso() },
    applicationForms: demoApplicationForms(),
    applicationSubmissions: demoApplicationSubmissions(),
    applicationStatusHistory: demoApplicationStatusHistory(),
    applicationSeedVersion: APPLICATION_DEMO_SEED_VERSION,
    // Synthetic demo-only opt-ins make the fixture histories visible. Everyone else remains private by default.
    applicationPrivacy: { "PH-0009": true, "PH-0011": true, "PH-0015": true },

    // No historical entries are seeded: the record starts when someone writes
    // one, exactly like production. The built-in V2 launch note lives in the UI.
    changelog: [],
    developmentLog: seedDevelopmentLog(),
  };
}

/**
 * Curriculum seed: the authored tracks plus two demonstration entries so the
 * Training Builder has a visible draft and a visible archive. Both are example
 * content — production seeds only the authored curriculum.
 */
function seedTrainingTracks(): TrainingTrack[] {
  const tracks = clone(TRAINING_TRACKS);
  const demoAt = iso(-30, 10);
  tracks.push({
    id: "demo-draft-events",
    title: "Event Host Certification (example draft)",
    icon: "eventImportant",
    accent: "#22d3ee",
    description: "Example draft track: hosting a community event end to end. Not published, so members never see it.",
    requirement: { kind: "rank", role: "moderator" },
    eligibleStaffIds: [],
    status: "draft",
    order: 90,
    metadata: { example: "true" },
    createdAt: demoAt, createdBy: "PH-0001", updatedAt: demoAt, updatedBy: "PH-0001", archivedAt: null,
    modules: [
      {
        id: "demo-draft-events-m1", trackId: "demo-draft-events", order: 1,
        title: "Planning an inclusive event", description: "Scoping, scheduling and accessibility before the first announcement.",
        instructions: "Draft module: content still being written.",
        type: "lesson", durationMinutes: 1, sections: [
          { id: "demo-draft-events-m1-s1", heading: "Start with access", body: "Choose a time and a format that works for the most people, then write the announcement around it." },
        ], quiz: [], passingScore: 70, completionRule: "read", status: "draft",
        metadata: { example: "true" }, createdAt: demoAt, createdBy: "PH-0001", updatedAt: demoAt, updatedBy: "PH-0001", archivedAt: null,
      },
    ],
  });
  // A whole archived track, so the Training Builder's archive view is exercised
  // (members never receive it: only published tracks are served).
  tracks.push({
    id: "demo-archived-legacy",
    title: "Legacy onboarding (archived example)",
    icon: "graduation",
    accent: "#a1a1aa",
    description: "Retired onboarding curriculum kept for the audit trail. Archived tracks are visible only in the Training Builder.",
    requirement: { kind: "everyone" },
    eligibleStaffIds: [],
    status: "archived",
    order: 95,
    metadata: { example: "true" },
    createdAt: demoAt, createdBy: "PH-0001", updatedAt: demoAt, updatedBy: "PH-0001", archivedAt: demoAt,
    modules: [
      {
        id: "demo-archived-legacy-m1", trackId: "demo-archived-legacy", order: 1,
        title: "Old ticket workflow (archived example)", description: "Superseded by the Support Team playbook.",
        instructions: "", type: "article", durationMinutes: 1,
        sections: [{ id: "demo-archived-legacy-m1-s1", heading: "Superseded", body: "This workflow was replaced. The module stays archived so completions remain auditable." }],
        quiz: [], passingScore: 70, completionRule: "read", status: "archived",
        metadata: { example: "true" }, createdAt: demoAt, createdBy: "PH-0001", updatedAt: demoAt, updatedBy: "PH-0001", archivedAt: demoAt,
      },
    ],
  });
  const archivedTrackIndex = tracks.findIndex((track) => track.id === "admin");
  if (archivedTrackIndex >= 0) {
    const admin = tracks[archivedTrackIndex]!;
    admin.modules.push({
      id: "admin-m9", trackId: admin.id, order: 9,
      title: "Legacy policy briefing (archived example)", description: "Retired content kept only for the Training Builder's archive view.",
      instructions: "", type: "article", durationMinutes: 1,
      sections: [{ id: "admin-m9-s1", heading: "Superseded", body: "This briefing was replaced by the current policy chapter. It stays archived so the history is auditable." }],
      quiz: [], passingScore: 70, completionRule: "read", status: "archived",
      metadata: { example: "true" }, createdAt: demoAt, createdBy: "PH-0001", updatedAt: demoAt, updatedBy: "PH-0001", archivedAt: demoAt,
    });
    admin.updatedAt = demoAt;
  }
  return tracks;
}

/** One live assignment per demo rank so the Academy & Assignments log has real rows. */
function seedTrainingAssignments(): TrainingAssignment[] {
  const juniorAssignAt = iso(-6, 11);
  const moderatorAssignAt = iso(-2, 15);
  return [
    {
      id: "TA-SEED-1",
      staffId: "PH-0019",
      trackId: "junior",
      moduleIds: ["junior-m3"],
      assignedBy: "PH-0002",
      assignedAt: juniorAssignAt,
      dueDate: iso(8, 23),
      note: "Academy follow-up after the tools walkthrough.",
      status: "active",
      completedAt: null, unassignedBy: null, unassignedAt: null, unassignReason: null,
      events: [{ id: "TAE-SEED-1", kind: "assigned", at: juniorAssignAt, actorId: "PH-0002", detail: "Assigned 1 module from “Junior Moderator Academy”" }],
    },
    {
      id: "TA-SEED-2",
      staffId: "PH-0014",
      trackId: "moderator",
      moduleIds: ["moderator-m2"],
      assignedBy: "PH-0001",
      assignedAt: moderatorAssignAt,
      dueDate: iso(21, 23),
      note: null,
      status: "active",
      completedAt: null, unassignedBy: null, unassignedAt: null, unassignReason: null,
      events: [{ id: "TAE-SEED-2", kind: "assigned", at: moderatorAssignAt, actorId: "PH-0001", detail: "Assigned 1 module from “Moderator Training”" }],
    },
    {
      id: "TA-SEED-3",
      staffId: "PH-0010",
      trackId: "moderator",
      moduleIds: ["moderator-m1"],
      assignedBy: "PH-0001",
      assignedAt: iso(-24, 9),
      dueDate: iso(-10, 23),
      note: "Completed ahead of the deadline.",
      status: "completed",
      completedAt: iso(-12, 16), unassignedBy: null, unassignedAt: null, unassignReason: null,
      events: [
        { id: "TAE-SEED-3", kind: "assigned", at: iso(-24, 9), actorId: "PH-0001", detail: "Assigned 1 module from “Moderator Training”" },
        { id: "TAE-SEED-4", kind: "module_completed", at: iso(-12, 16), actorId: "PH-0010", detail: "Completed “Advanced Enforcement” with 88%" },
      ],
    },
  ];
}

const TEAM_COLORS = ["#a78bfa", "#60a5fa", "#34d399", "#f472b6", "#fbbf24"];

function seedTeams(): Team[] {
  const base = [
    { name: "Aurora Team", slug: "aurora", focus: "support" as const, mentors: ["PH-0002"], members: ["PH-0006", "PH-0010", "PH-0011"], description: "EU and Africa daytime coverage. Owns the ticket queue and member support." },
    { name: "Nova Team", slug: "nova", focus: "appeals" as const, mentors: ["PH-0004"], members: ["PH-0005", "PH-0008", "PH-0014"], description: "Policy stewardship and the punishment appeals process." },
    { name: "Zenith Team", slug: "zenith", focus: "partnerships" as const, mentors: ["PH-0003"], members: ["PH-0007", "PH-0009"], description: "Server partnerships, events and APAC coverage." },
    { name: "Dawn Team", slug: "dawn", focus: "training" as const, mentors: ["PH-0005"], members: ["PH-0015", "PH-0019"], description: "The Academy cohort — onboarding and developing our newest moderators." },
  ];
  return base.map((t, i) => ({
    id: `TM-${i + 1}`,
    name: t.name,
    slug: t.slug,
    description: t.description,
    focus: t.focus,
    avatar: null,
    banner: null,
    bannerPosition: 50,
    color: TEAM_COLORS[i % TEAM_COLORS.length]!,
    mentorIds: t.mentors,
    memberIds: t.members,
    createdAt: new Date(Date.now() - 86_400_000 * (200 - i * 20)).toISOString(),
    createdBy: "PH-0001",
    archived: false,
    bulletins: i === 3
      ? [{ id: "BL-1", authorId: "PH-0005", body: "Academy cohort: module 4 is due Friday. Ping me if anything is unclear.", createdAt: new Date(Date.now() - 86_400_000 * 2).toISOString(), pinned: true }]
      : i === 0
        ? [{ id: "BL-2", authorId: "PH-0002", body: "Great work clearing the weekend report backlog — 312 reports handled.", createdAt: new Date(Date.now() - 86_400_000 * 4).toISOString(), pinned: false }]
        : [],
  }));
}

/** Quarter helpers: the year is split into four equal windows. */
export const quarterOf = (d: Date): 1 | 2 | 3 | 4 => (Math.floor(d.getMonth() / 3) + 1) as 1 | 2 | 3 | 4;
export const quarterStart = (year: number, q: number) => new Date(year, (q - 1) * 3, 1, 0, 0, 0, 0);
export const quarterEnd = (year: number, q: number) => new Date(year, q * 3, 0, 23, 59, 59, 999);

/**
 * Auto-schedules one evaluation per remaining quarter from the member's join date.
 * Someone who joins in Q2 gets three slots, not four.
 */
/** The lead mentor of the team a member belongs to (derived; never stored on the member). */
function leadMentorOf(staffId: string, teams: Team[]): string | null {
  const team = teams.find((t) => t.memberIds.includes(staffId));
  return team?.mentorIds[0] ?? null;
}

function seedSchedules(staff: StaffMember[], teams: Team[]): EvaluationSchedule[] {
  const year = new Date().getFullYear();
  const nowQ = quarterOf(new Date());
  const out: EvaluationSchedule[] = [];
  staff.forEach((m) => {
    if (m.account.status === "terminated") return;
    const joined = new Date(m.staffSince);
    const firstQ = joined.getFullYear() < year ? 1 : quarterOf(joined);
    for (let q = firstQ; q <= 4; q++) {
      const start = quarterStart(year, q);
      const mid = new Date(start.getFullYear(), start.getMonth() + 1, 15, 17, 0, 0, 0);
      out.push({
        id: `ES-${m.id}-${year}Q${q}`,
        staffId: m.id,
        mentorId: leadMentorOf(m.id, teams),
        year,
        quarter: q as 1 | 2 | 3 | 4,
        scheduledFor: mid.toISOString(),
        published: q < nowQ || (q === nowQ && Math.random() > 0.45),
        completed: q < nowQ,
        evaluationId: null,
        missed: false,
        createdAt: m.staffSince,
      });
    }
  });
  return out;
}

let state: MockState | null = null;

export function getState(): MockState {
  if (state) return state;
  if (typeof window !== "undefined") {
    try {
      const raw = window.localStorage.getItem(APP_CONFIG.storage.mockStore);
      if (raw) {
        const parsed = JSON.parse(raw) as MockState;
        if (parsed.version === APP_CONFIG.mock.seedVersion && parsed.seededOn === todayKey() && parsed.audit && parsed.teams) {
          // Migrate only application fixtures; preserve unrelated demo work and explicit privacy choices.
          let migrateApplications = parsed.applicationSeedVersion !== APPLICATION_DEMO_SEED_VERSION;
          if (migrateApplications) {
            const oldFormIds = new Set<string>(LEGACY_DEMO_APPLICATION_FORM_IDS);
            const oldSubmissionIds = new Set<string>(LEGACY_DEMO_APPLICATION_SUBMISSION_IDS);
            const oldEventIds = new Set<string>(LEGACY_DEMO_APPLICATION_EVENT_IDS);
            const priorForms = Array.isArray(parsed.applicationForms) ? parsed.applicationForms : [];
            const priorSubmissions = Array.isArray(parsed.applicationSubmissions) ? parsed.applicationSubmissions : [];
            const priorEvents = Array.isArray(parsed.applicationStatusHistory) ? parsed.applicationStatusHistory : [];
            parsed.applicationForms = [...demoApplicationForms(), ...priorForms.filter((form) => form.createdBy !== "DEMO-SYSTEM" && !oldFormIds.has(form.id))];
            parsed.applicationSubmissions = [...demoApplicationSubmissions(), ...priorSubmissions.filter((submission) => !oldSubmissionIds.has(submission.id))];
            parsed.applicationStatusHistory = [...demoApplicationStatusHistory(), ...priorEvents.filter((event) => !oldEventIds.has(event.id))];
            if (oldFormIds.has(parsed.applications?.activeFormId ?? "")) parsed.applications.activeFormId = "DEMO-APP-SEED-FORM-OPS-14";
            parsed.applicationPrivacy ??= {};
            for (const staffId of ["PH-0009", "PH-0011", "PH-0015"]) {
              if (!Object.prototype.hasOwnProperty.call(parsed.applicationPrivacy, staffId)) parsed.applicationPrivacy[staffId] = true;
            }
            parsed.applicationSeedVersion = APPLICATION_DEMO_SEED_VERSION;
          }
          // Additive provenance migration for user-created records; original answer/form
          // snapshots, imported timestamps and unknown source metadata are never replaced.
          for (const form of parsed.applicationForms ?? []) {
            if (!form.source) { form.source = "dashboard_builder"; migrateApplications = true; }
            if (!form.sourceMetadata) { form.sourceMetadata = {}; migrateApplications = true; }
            for (const question of form.questions ?? []) question.placeholder ??= undefined;
          }
          for (const submission of parsed.applicationSubmissions ?? []) {
            if (!submission.source) { submission.source = "custom_website"; migrateApplications = true; }
            if (!submission.sourceMetadata) { submission.sourceMetadata = {}; migrateApplications = true; }
            if (submission.formSnapshot && typeof submission.formSnapshot === "object" && !Array.isArray(submission.formSnapshot)) {
              if (!submission.formSnapshot.source) { submission.formSnapshot.source = parsed.applicationForms?.find((form) => form.id === submission.formId)?.source ?? "legacy"; migrateApplications = true; }
              if (!submission.formSnapshot.sourceMetadata) { submission.formSnapshot.sourceMetadata = {}; migrateApplications = true; }
            }
          }
          // Forward-compatible: fields added after this user's state was written.
          parsed.changelog ??= [];
          parsed.privateRecords ??= [];
          // Training system: adopt the seeded curriculum for state written before it
          // existed, and drop the retired manual mentor pairing.
          parsed.trainingTracks ??= seedTrainingTracks();
          parsed.trainingAssignments ??= [];
          parsed.trainingProgress ??= [];
          if (!parsed.developmentLog) {
            parsed.developmentLog = seedDevelopmentLog();
            migrateApplications = true;
          } else if (!parsed.developmentLog.some((entry) => entry.id === IMPL_FOLD_ID)) {
            // Fold the seven individual implementation rows into one bundle
            // entry (idempotent: skipped once the bundle exists). Timestamps
            // are preserved as the minimum of the folded rows — never invented.
            const implIds = new Set(IMPLEMENTATION_CHANGES.map((change) => change.id));
            const implRows = parsed.developmentLog.filter((entry) => implIds.has(entry.id));
            if (implRows.length) {
              const timestamps = implRows.map((entry) => entry.recordedAt).filter((at): at is string => !!at).sort();
              const createdAts = implRows.map((entry) => entry.createdAt).filter((at): at is string => !!at).sort();
              const recordedAt = timestamps[0] ?? nowIso();
              parsed.developmentLog = [
                {
                  ...foldImplementationRows(implRows),
                  recordedAt, precision: "time",
                  status: "published",
                  version: null, build: null,
                  source: implRows.find((entry) => entry.source)?.source ?? "Demo initialization",
                  author: null, createdAt: createdAts[0] ?? recordedAt, updatedAt: recordedAt,
                },
                ...parsed.developmentLog.filter((entry) => !implIds.has(entry.id)),
              ];
              migrateApplications = true;
            }
          }
          // Backfill: every legacy warning keeps its restricted mirror linked
          // both ways (older stores were written before the mirror existed).
          parsed.privateRecords ??= [];
          for (const warning of parsed.warnings ?? []) {
            const existing = parsed.privateRecords.find((record) => record.sourceWarningId === warning.id || record.id === warningMirrorId(warning.id));
            if (existing) {
              warning.recordId = existing.id;
              continue;
            }
            const mirror = makeWarningMirror(warning);
            warning.recordId = mirror.id;
            parsed.privateRecords.push(mirror);
            migrateApplications = true;
          }
          if (!parsed.documents?.length) {
            parsed.documents = seedDemoDocuments();
            parsed.documentRevisions = parsed.documents.map((doc) => initialRevision(doc));
          }
          parsed.documentRevisions ??= [];
          parsed.documentSlugAliases ??= [];
          state = parsed;
          if (migrateApplications) commit();
          return state;
        }
      }
    } catch {
      /* ignore corrupted storage */
    }
  }
  state = seed();
  return state;
}

const listeners = new Set<() => void>();
/** Subscribe to data mutations (used to keep global UI such as the notification bell fresh). */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function commit(): void {
  if (typeof window === "undefined" || !state) return;
  try {
    window.localStorage.setItem(APP_CONFIG.storage.mockStore, JSON.stringify(state));
  } catch {
    /* storage full or unavailable */
  }
  listeners.forEach((fn) => fn());
}

export function resetState(): void {
  state = seed();
  commit();
}

/** Simulated network latency so loading states are exercised. */
export async function delay(factor = 1): Promise<void> {
  const { minDelayMs, maxDelayMs } = APP_CONFIG.mock;
  await sleep((minDelayMs + Math.random() * (maxDelayMs - minDelayMs)) * factor);
}

export function pushNotification(userId: string, type: Notification["type"], title: string, body: string, href: string | null): void {
  getState().notifications.unshift({ id: uid("NT"), userId, type, title, body, href, read: false, createdAt: nowIso() });
}

/** Records an activity item and, automatically, a matching audit-log entry. */
export function pushActivity(staffId: string, type: ActivityItem["type"], message: string, href: string | null, actorId: string | null = null): void {
  const at = nowIso();
  getState().activity.unshift({ id: uid("AC"), staffId, type, message, href, createdAt: at });
  pushAudit({ at, actorId: actorId ?? staffId, action: ACTIVITY_TO_ACTION[type] ?? "settings.updated", targetType: "staff", targetId: staffId, severity: "info", summary: message });
}

export function pushHistory(entry: Omit<HistoryEvent, "id" | "date">): void {
  getState().history.unshift({ id: uid("HS"), date: nowIso(), ...entry });
}

export interface AuditInput {
  at?: string;
  actorId: string | null;
  action: AuditAction;
  targetType?: AuditEntry["targetType"];
  targetId?: string | null;
  severity?: AuditSeverity;
  summary: string;
  detail?: string | null;
  impersonating?: string | null;
}

export function pushAudit(input: AuditInput): void {
  const s = getState();
  const actor = input.actorId ? s.staff.find((x) => x.id === input.actorId) : null;
  const target = input.targetId ? s.staff.find((x) => x.id === input.targetId) : null;
  s.audit.unshift({
    id: uid("AU"),
    at: input.at ?? nowIso(),
    actorId: input.actorId,
    actorName: actor?.displayName ?? (input.actorId ? "Unknown staff" : "System"),
    impersonating: input.impersonating ?? null,
    action: input.action,
    targetType: input.targetType ?? null,
    targetId: input.targetId ?? null,
    targetName: target?.displayName ?? null,
    severity: input.severity ?? "info",
    summary: input.summary,
    detail: input.detail ?? null,
    ip: "10.0.0.42",
  });
  if (s.audit.length > 600) s.audit.length = 600;
}

export function findStaff(id: string): StaffMember | undefined {
  return getState().staff.find((s) => s.id === id);
}

export const staffName = (id: string | null): string => (id ? findStaff(id)?.displayName ?? "Former staff" : "System");
