import { boolean, index, integer, jsonb, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

/**
 * Authentication & governance tables.
 *
 * These back the production environment (NEXT_PUBLIC_APP_ENV=production). In demo/beta the
 * portal runs entirely on the mock service layer, so these tables stay untouched.
 */

export const staffAccounts = pgTable(
  "staff_accounts",
  {
    /** Internal staff id, e.g. PH-0001. */
    id: text("id").primaryKey(),
    /** Custom mod ID issued to every staff member — carried in the access token. */
    modId: text("mod_id").notNull(),
    /** Website login username. */
    username: text("username").notNull().unique(),
    email: text("email"),
    discordId: text("discord_id").unique(),
    discordUsername: text("discord_username"),
    displayName: text("display_name").notNull(),
    avatarUrl: text("avatar_url"),
    bannerUrl: text("banner_url"),
    /** junior_mod | moderator | senior_mod | admin | owner */
    rank: text("rank").notNull(),
    /** MM-DD */
    birthday: text("birthday"),
    /** active | disabled | terminated */
    status: text("status").notNull().default("active"),
    statusReason: text("status_reason"),
    statusSince: text("status_since"),
    /** scrypt hash — never stored or transmitted in plain text. */
    passwordHash: text("password_hash"),
    /* ---- Persistent profile (Phase 4B): nullable until actually provided ---- */
    bio: text("bio"),
    pronouns: text("pronouns"),
    timezone: text("timezone"),
    birthdayVisible: boolean("birthday_visible").notNull().default(false),
    /** Staff start date. */
    staffSince: timestamp("staff_since", { withTimezone: true }),
    /** Departure date for former staff, when applicable. */
    staffUntil: timestamp("staff_until", { withTimezone: true }),
    /** Current manual standing; null means no standing decision on record. */
    standing: text("standing"),
    /** Increment to invalidate every outstanding access token for this account. */
    tokenVersion: integer("token_version").notNull().default(1),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("staff_accounts_discord_idx").on(t.discordId), index("staff_accounts_status_idx").on(t.status)],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    tokenVersion: integer("token_version").notNull().default(1),
    device: text("device"),
    location: text("location"),
    ip: text("ip"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    lastActiveAt: timestamp("last_active_at", { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
  },
  (t) => [index("auth_sessions_user_idx").on(t.userId)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    actorId: text("actor_id"),
    actorName: text("actor_name").notNull(),
    impersonating: text("impersonating"),
    action: text("action").notNull(),
    targetType: text("target_type"),
    targetId: text("target_id"),
    targetName: text("target_name"),
    severity: text("severity").notNull().default("info"),
    summary: text("summary").notNull(),
    detail: text("detail"),
    meta: jsonb("meta"),
    ip: text("ip"),
  },
  (t) => [index("audit_logs_at_idx").on(t.at), index("audit_logs_actor_idx").on(t.actorId), index("audit_logs_action_idx").on(t.action)],
);

export const permissionOverrides = pgTable(
  "permission_overrides",
  {
    id: text("id").primaryKey(),
    /** rank | user */
    scope: text("scope").notNull(),
    /** Role key or staff id. */
    target: text("target").notNull(),
    permission: text("permission").notNull(),
    permissionGrantedAt: timestamp("permission_granted_at", { withTimezone: true }),
    /** allow | deny */
    effect: text("effect").notNull(),
    note: text("note"),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("permission_overrides_target_idx").on(t.target)],
);

/* ------------------------------------------------------------------ */
/*  Phase 4B+: persistent staff data (explicit migrations required)     */
/* ------------------------------------------------------------------ */

/** Additive profile columns extend the existing auth identity table; the
 * permanent database identity remains staff_accounts.id (never a mutable
 * rank-based identifier). Nullable profile fields are empty until a person
 * or an authorized administrator actually provides a value. */
export const staffHistory = pgTable(
  "staff_history",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    actorId: text("actor_id"),
    /** added | removed | promotion | demotion | standing_change | leave | return | milestone */
    type: text("type").notNull(),
    fromRank: text("from_rank"),
    toRank: text("to_rank"),
    note: text("note").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** Null for pre-manager automatic events; never infer a title or a time. */
    title: text("title"),
    description: text("description"),
    icon: text("icon"),
    reference: text("reference"),
    metadata: jsonb("metadata"),
    timeKnown: boolean("time_known").notNull().default(true),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    /** Unknown for legacy events; explicitly recorded on all new writes. */
    createdAt: timestamp("created_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }),
  },
  (t) => [index("staff_history_staff_idx").on(t.staffId), index("staff_history_at_idx").on(t.at)],
);

/** Per-account dashboard preferences (appearance, language, effects). */
export const userSettings = pgTable("user_settings", {
  userId: text("user_id")
    .primaryKey()
    .references(() => staffAccounts.id, { onDelete: "cascade" }),
  appearance: jsonb("appearance"),
  notifications: jsonb("notifications"),
  theme: text("theme"),
  accentId: text("accent_id"),
  accentCustom: text("accent_custom"),
  paletteId: text("palette_id"),
  paletteCustom: text("palette_custom"),
  /** en (default) | es | tl | fr | de | ja */
  language: text("language").notNull().default("en"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Personal background presets. The active choice still lives in
 * user_settings.appearance; this table only stores reusable snapshots. */
export const userBackgrounds = pgTable(
  "user_backgrounds",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => staffAccounts.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    kind: text("kind").notNull(), // image | gif | video
    mediaUrl: text("media_url").notNull(),
    fit: text("fit").notNull().default("cover"),
    position: text("position").notNull().default("50% 50%"),
    effects: jsonb("effects").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("user_backgrounds_user_idx").on(t.userId)],
);

/** Evaluation templates define criteria; assignments record who reviews whom. */
export const evaluationTemplates = pgTable("evaluation_templates", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  description: text("description").notNull().default(""),
  /** [{ key, label, max }] — the existing five-criterion default is seeded on first use. */
  criteria: jsonb("criteria").notNull(),
  active: boolean("active").notNull().default(true),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const evaluations = pgTable(
  "evaluations",
  {
    id: text("id").primaryKey(),
    templateId: text("template_id").references(() => evaluationTemplates.id, { onDelete: "set null" }),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    evaluatorId: text("evaluator_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    period: text("period").notNull(),
    /** scheduled | completed | cancelled */
    status: text("status").notNull().default("scheduled"),
    scheduledFor: timestamp("scheduled_for", { withTimezone: true }),
    dueAt: timestamp("due_at", { withTimezone: true }),
    scores: jsonb("scores"),
    /** 0-10 at completion. Informational only; never writes standing. */
    overallScore: text("overall_score"),
    strengths: jsonb("strengths"),
    improvements: jsonb("improvements"),
    feedback: text("feedback").notNull().default(""),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("evaluations_staff_idx").on(t.staffId), index("evaluations_status_idx").on(t.status)],
);

/** Manual standing decisions. Deliberately separate from evaluation scores. */
export const standingRecords = pgTable(
  "standing_records",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    standing: text("standing").notNull(),
    reason: text("reason").notNull().default(""),
    notes: text("notes").notNull().default(""),
    createdBy: text("created_by"),
    reviewAt: timestamp("review_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("standing_records_staff_idx").on(t.staffId)],
);

export const trainingProgress = pgTable(
  "training_progress",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    /** Module ids come from the static curriculum in src/data/training.ts. */
    moduleId: text("module_id").notNull(),
    /** not_started | in_progress | completed */
    status: text("status").notNull().default("not_started"),
    score: text("score"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    assignedBy: text("assigned_by"),
    dueAt: timestamp("due_at", { withTimezone: true }),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("training_progress_unique").on(t.staffId, t.moduleId)],
);

/**
 * Training system: the authored curriculum (tracks + modules) and the
 * assignment ledger. Archived rows are retained here and never deleted so
 * completion history stays auditable.
 */
export const trainingTracks = pgTable(
  "training_tracks",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    icon: text("icon").notNull().default("graduation"),
    accent: text("accent").notNull().default("#a78bfa"),
    /** everyone | rank — who the track is for. */
    requirementKind: text("requirement_kind").notNull().default("everyone"),
    requirementRank: text("requirement_rank"),
    /** Specific people allowed regardless of the rank requirement. */
    eligibleStaffIds: jsonb("eligible_staff_ids").notNull().default([]),
    /** draft | published | archived */
    status: text("status").notNull().default("draft"),
    orderIndex: integer("order_index").notNull().default(0),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("training_tracks_status_idx").on(t.status), index("training_tracks_order_idx").on(t.orderIndex)],
);

export const trainingModules = pgTable(
  "training_modules",
  {
    id: text("id").primaryKey(),
    trackId: text("track_id")
      .notNull()
      .references(() => trainingTracks.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    instructions: text("instructions").notNull().default(""),
    /** lesson | article | quiz | assessment */
    type: text("type").notNull().default("lesson"),
    /** Derived from the authored content (shared reading-time model), never typed in. */
    durationMinutes: integer("duration_minutes").notNull().default(1),
    sections: jsonb("sections").notNull().default([]),
    quiz: jsonb("quiz").notNull().default([]),
    passingScore: integer("passing_score").notNull().default(70),
    /** read | quiz | manual */
    completionRule: text("completion_rule").notNull().default("read"),
    status: text("status").notNull().default("draft"),
    orderIndex: integer("order_index").notNull().default(0),
    metadata: jsonb("metadata").notNull().default({}),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("training_modules_track_idx").on(t.trackId), index("training_modules_status_idx").on(t.status)],
);

export const trainingAssignments = pgTable(
  "training_assignments",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    trackId: text("track_id")
      .notNull()
      .references(() => trainingTracks.id, { onDelete: "cascade" }),
    /** The specific modules assigned from the track. */
    moduleIds: jsonb("module_ids").notNull().default([]),
    assignedBy: text("assigned_by"),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).notNull().defaultNow(),
    dueDate: timestamp("due_date", { withTimezone: true }),
    note: text("note"),
    /** active | completed | unassigned */
    status: text("status").notNull().default("active"),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    unassignedBy: text("unassigned_by"),
    unassignedAt: timestamp("unassigned_at", { withTimezone: true }),
    unassignReason: text("unassign_reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("training_assignments_staff_idx").on(t.staffId), index("training_assignments_track_idx").on(t.trackId), index("training_assignments_status_idx").on(t.status)],
);

/** Append-only history of what happened to an assignment. */
export const trainingAssignmentEvents = pgTable(
  "training_assignment_events",
  {
    id: text("id").primaryKey(),
    assignmentId: text("assignment_id")
      .notNull()
      .references(() => trainingAssignments.id, { onDelete: "cascade" }),
    /** assigned | unassigned | module_completed */
    kind: text("kind").notNull(),
    actorId: text("actor_id"),
    detail: text("detail").notNull().default(""),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("training_assignment_events_assignment_idx").on(t.assignmentId)],
);

/** Mentorship relationships, including the structured Junior Mod Academy. */
export const mentorships = pgTable(
  "mentorships",
  {
    id: text("id").primaryKey(),
    mentorId: text("mentor_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    menteeId: text("mentee_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    /** academy | mentorship */
    kind: text("kind").notNull().default("mentorship"),
    /** active | graduated | ended */
    status: text("status").notNull().default("active"),
    startedAt: timestamp("started_at", { withTimezone: true }).notNull().defaultNow(),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    /** Academy extension deadline (up to 8 extra weeks). */
    extendedUntil: timestamp("extended_until", { withTimezone: true }),
    expectedEnd: timestamp("expected_end", { withTimezone: true }),
    goals: jsonb("goals").notNull().default([]),
    notes: text("notes").notNull().default(""),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("mentorships_mentor_idx").on(t.mentorId), index("mentorships_mentee_idx").on(t.menteeId)],
);

export const mentorshipUpdates = pgTable(
  "mentorship_updates",
  {
    id: text("id").primaryKey(),
    mentorshipId: text("mentorship_id")
      .notNull()
      .references(() => mentorships.id, { onDelete: "cascade" }),
    authorId: text("author_id"),
    body: text("body").notNull(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("mentorship_updates_assignment_idx").on(t.mentorshipId)],
);

/** Legacy profile/acknowledgement records (including self-visible warnings).
 * Restricted internal records belong only to privateStaffRecords below. */
export const staffRecords = pgTable(
  "staff_records",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id")
      .notNull()
      .references(() => staffAccounts.id, { onDelete: "cascade" }),
    createdBy: text("created_by"),
    /** warning | concern | note */
    kind: text("kind").notNull(),
    /** verbal | documented | final (warnings only) */
    severity: text("severity"),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    /** open | acknowledged | resolved */
    status: text("status").notNull().default("open"),
    resolutionNote: text("resolution_note"),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    reviewAt: timestamp("review_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("staff_records_staff_idx").on(t.staffId), index("staff_records_kind_idx").on(t.kind)],
);

/** Sensitive INTERNAL records. Not the legacy member-visible warning/acknowledgement
 * records above, and never part of staff_history or profile history responses. */
export const privateStaffRecords = pgTable(
  "private_staff_records",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id").notNull().references(() => staffAccounts.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    severity: text("severity").notNull(),
    description: text("description").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdBy: text("created_by").notNull(),
    status: text("status").notNull().default("open"),
    resolution: text("resolution"),
    resolvedBy: text("resolved_by"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    followUpAt: timestamp("follow_up_at", { withTimezone: true }),
    internalNotes: text("internal_notes").notNull().default(""),
    /** Legacy member-visible warning (staff_records.id) this record mirrors when
     * it was created from the Team Manager warning workflow. NULL otherwise. */
    sourceWarningId: text("source_warning_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("private_staff_records_staff_at_idx").on(t.staffId, t.occurredAt), index("private_staff_records_status_idx").on(t.status), index("private_staff_records_source_warning_idx").on(t.sourceWarningId)],
);

export const changelogEntries = pgTable(
  "changelog_entries",
  {
    id: text("id").primaryKey(),
    /** e.g. 2.1.0 */
    version: text("version").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    /** draft | published | archived */
    status: text("status").notNull().default("draft"),
    /** [{ category: added|changed|fixed|removed|security|deprecated, items: [] }] */
    sections: jsonb("sections").notNull().default([]),
    releasedAt: timestamp("released_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** New continuous-log entries. NULL means an older version bundle with
     * unknown event time; never backfill from created_at or a fake release time. */
    category: text("category"),
    recordedAt: timestamp("recorded_at", { withTimezone: true }),
    build: text("build"),
    source: text("source"),
  },
  (t) => [index("changelog_version_idx").on(t.version)],
);

/* ------------------------------------------------------------------ */
/*  Documentation (Phase 4F): handbook + resources                     */
/* ------------------------------------------------------------------ */

/**
 * One table backs BOTH documentation systems. `type` discriminates them so the
 * two reading experiences stay intentionally different (sequential chapters vs
 * a browsable library) while metadata, revisions, collaborators, permissions
 * and audit behaviour are shared instead of drifting apart.
 *
 * Handbook chapters carry ordered `sections`; resources carry a single `content`
 * string. Both are stored here, and only one of the two is populated per row.
 */
export const documents = pgTable(
  "documents",
  {
    /** Stable surrogate id. Never positional, never derived from the slug. */
    id: text("id").primaryKey(),
    /** handbook | resource */
    type: text("type").notNull(),
    /** URL key, unique per type (enforced by documents_type_slug_key below). */
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** Resources: markdown body. Handbook: empty (see `sections`). */
    content: text("content").notNull().default(""),
    /** Handbook: [{ id, heading, body }] ordered chapter sections. */
    sections: jsonb("sections").notNull().default([]),
    /** Resource category; null for handbook chapters. */
    category: text("category"),
    tags: jsonb("tags").notNull().default([]),
    /** The owning author. Distinct from collaborators and from managers. */
    authorId: text("author_id").notNull(),
    /** draft | published | archived */
    status: text("status").notNull().default("draft"),
    /** Hidden chapters stay published-but-unlisted for readers. */
    hidden: boolean("hidden").notNull().default(false),
    /** Explicit persisted ordering; array order is never the model. */
    position: integer("position").notNull().default(0),
    /** Current published semantic version, e.g. 3.2.0. */
    version: text("version").notNull().default("1.0.0"),
    /** Body that is live for readers; drafts edit `content`/`sections`. */
    publishedContent: text("published_content"),
    publishedSections: jsonb("published_sections"),
    /** True when the working copy differs from the published copy. */
    hasDraft: boolean("has_draft").notNull().default(false),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    lastReviewedAt: timestamp("last_reviewed_at", { withTimezone: true }),
    /** Soft delete: archiving never destroys revisions or audit history. */
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by"),
    updatedBy: text("updated_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("documents_type_slug_key").on(t.type, t.slug),
    index("documents_type_idx").on(t.type),
    index("documents_author_idx").on(t.authorId),
    index("documents_status_idx").on(t.status),
  ],
);

/** Published history is immutable; restoring selects an existing revision without appending a new one. */
export const documentRevisions = pgTable(
  "document_revisions",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull(),
    /** Semantic version this revision published, e.g. 3.3.0. */
    version: text("version").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    content: text("content").notNull().default(""),
    sections: jsonb("sections").notNull().default([]),
    /** Free-text summary of what changed. */
    changeSummary: text("change_summary").notNull().default(""),
    changedBy: text("changed_by"),
    changedByName: text("changed_by_name"),
    /** published | restored — restores are distinguishable in the timeline. */
    kind: text("kind").notNull().default("published"),
    /** When kind=restored, the version that was rolled back to. */
    restoredFromVersion: text("restored_from_version"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_revisions_doc_version_key").on(t.documentId, t.version),
    index("document_revisions_doc_idx").on(t.documentId),
  ],
);

/** Collaborators may edit; only the author publishes (unless separately granted). */
export const documentCollaborators = pgTable(
  "document_collaborators",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull(),
    staffId: text("staff_id").notNull(),
    /** editor — reserved for future levels; publishing stays with the author. */
    role: text("role").notNull().default("editor"),
    addedBy: text("added_by"),
    /** Collaborators must explicitly accept before editing. */
    acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_collaborators_doc_staff_key").on(t.documentId, t.staffId),
    index("document_collaborators_staff_idx").on(t.staffId),
  ],
);

/** Each contributor's unpublished work is isolated from the author's working copy. */
export const documentCollaboratorDrafts = pgTable(
  "document_collaborator_drafts",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull().references(() => documents.id, { onDelete: "cascade" }),
    staffId: text("staff_id").notNull().references(() => staffAccounts.id, { onDelete: "cascade" }),
    /** Full editable snapshot submitted by this collaborator, never reader-visible. */
    payload: jsonb("payload").notNull(),
    /** Main-document timestamp on which this contribution was based. */
    baseDocumentUpdatedAt: timestamp("base_document_updated_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_collaborator_drafts_doc_staff_key").on(t.documentId, t.staffId),
    index("document_collaborator_drafts_doc_idx").on(t.documentId),
  ],
);

/** Per-user bookmarks; ownership is enforced by the composite unique key. */
export const documentBookmarks = pgTable(
  "document_bookmarks",
  {
    id: text("id").primaryKey(),
    staffId: text("staff_id").notNull(),
    documentId: text("document_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_bookmarks_staff_doc_key").on(t.staffId, t.documentId),
    index("document_bookmarks_staff_idx").on(t.staffId),
  ],
);

/**
 * Typed links between documents. `canonical_source` is what prevents two
 * independently editable copies of the same policy from both looking official.
 */
export const documentRelations = pgTable(
  "document_relations",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull(),
    relatedDocumentId: text("related_document_id").notNull(),
    /** canonical_source | related | supersedes | superseded_by */
    kind: text("kind").notNull().default("related"),
    note: text("note"),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("document_relations_key").on(t.documentId, t.relatedDocumentId, t.kind),
    index("document_relations_doc_idx").on(t.documentId),
  ],
);

/** Slug history so existing deep links keep resolving after a rename. */
export const documentSlugAliases = pgTable(
  "document_slug_aliases",
  {
    id: text("id").primaryKey(),
    documentId: text("document_id").notNull(),
    type: text("type").notNull(),
    slug: text("slug").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("document_slug_aliases_type_slug_key").on(t.type, t.slug)],
);

/**
 * Calendar events. Categories are NOT redefined here: `type` stores the key
 * from the existing EVENT_TYPE_META map so the calendar, its filters, icons and
 * this table all share one category source.
 */
export const calendarEvents = pgTable(
  "calendar_events",
  {
    id: text("id").primaryKey(),
    title: text("title").notNull(),
    /** CalendarEventType key — validated against EVENT_TYPE_META server-side. */
    type: text("type").notNull(),
    description: text("description").notNull().default(""),
    /** Absolute instants; the UI renders them in the viewer's timezone. */
    startAt: timestamp("start_at", { withTimezone: true }).notNull(),
    endAt: timestamp("end_at", { withTimezone: true }),
    allDay: boolean("all_day").notNull().default(false),
    location: text("location"),
    relatedStaffId: text("related_staff_id"),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("calendar_events_start_idx").on(t.startAt), index("calendar_events_type_idx").on(t.type)],
);

/** Persistent per-account notifications shared by collaboration and applications. */
export const notifications = pgTable(
  "notifications",
  {
    id: text("id").primaryKey(),
    userId: text("user_id").notNull().references(() => staffAccounts.id, { onDelete: "cascade" }),
    type: text("type").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull().default(""),
    href: text("href"),
    read: boolean("read").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("notifications_user_created_idx").on(t.userId, t.createdAt), index("notifications_user_read_idx").on(t.userId, t.read)],
);

/** A manually managed, immutable-on-publish staff application form version. */
export const applicationForms = pgTable(
  "application_forms",
  {
    id: text("id").primaryKey(),
    /** Groups versions of the same manually managed form. */
    historyKey: text("history_key").notNull(),
    versionLabel: text("version_label").notNull(),
    title: text("title").notNull(),
    description: text("description").notNull().default(""),
    /** draft | published | archived */
    status: text("status").notNull().default("draft"),
    questions: jsonb("questions").notNull().default([]),
    settings: jsonb("settings").notNull().default({}),
    /** Open string rather than enum so external/future sources remain importable. */
    source: text("source").notNull().default("dashboard_builder"),
    sourceMetadata: jsonb("source_metadata").notNull().default({}),
    isDemo: boolean("is_demo").notNull().default(false),
    createdBy: text("created_by"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("application_forms_history_version_key").on(t.historyKey, t.versionLabel),
    index("application_forms_status_idx").on(t.status),
    index("application_forms_history_idx").on(t.historyKey),
  ],
);

/** Singleton open/closed state; applications fail closed until configured. */
export const publicApplicationRateLimitHits = pgTable(
  "public_application_rate_limit_hits",
  {
    id: text("id").primaryKey(),
    /** HMAC-SHA-256 address key only; raw client network addresses are never persisted. */
    addressHash: text("address_hash").notNull(),
    requestedAt: timestamp("requested_at", { withTimezone: true }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  },
  (t) => [index("public_application_rate_hits_address_time_idx").on(t.addressHash, t.requestedAt), index("public_application_rate_hits_expires_idx").on(t.expiresAt)],
);

export const staffApplicationSettings = pgTable(
  "staff_application_settings",
  {
    id: text("id").primaryKey(),
    open: boolean("open").notNull().default(false),
    closedMessage: text("closed_message").notNull().default("Staff applications are currently closed."),
    opensAt: timestamp("opens_at", { withTimezone: true }),
    activeFormId: text("active_form_id").references(() => applicationForms.id, { onDelete: "set null" }),
    updatedBy: text("updated_by"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
);

/** Public status transitions are append-only for a truthful operations history. */
export const applicationStatusEvents = pgTable(
  "application_status_events",
  {
    id: text("id").primaryKey(),
    open: boolean("open").notNull(),
    activeFormId: text("active_form_id"),
    changedBy: text("changed_by"),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
  },
  (t) => [index("application_status_events_changed_idx").on(t.changedAt)],
);

/** Append-only form lifecycle events; question payloads remain on immutable versions. */
export const applicationFormEvents = pgTable(
  "application_form_events",
  {
    id: text("id").primaryKey(),
    formId: text("form_id").notNull().references(() => applicationForms.id, { onDelete: "restrict" }),
    action: text("action").notNull(),
    actorId: text("actor_id"),
    detail: jsonb("detail"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("application_form_events_form_idx").on(t.formId), index("application_form_events_created_idx").on(t.createdAt)],
);

/** Responses are immutable and keep the exact form/question snapshot they answered. */
export const applicationSubmissions = pgTable(
  "application_submissions",
  {
    id: text("id").primaryKey(),
    formId: text("form_id").notNull().references(() => applicationForms.id, { onDelete: "restrict" }),
    formVersion: text("form_version").notNull(),
    formSnapshot: jsonb("form_snapshot").notNull(),
    applicantStaffId: text("applicant_staff_id").references(() => staffAccounts.id, { onDelete: "set null" }),
    applicantName: text("applicant_name").notNull(),
    applicantEmail: text("applicant_email").notNull(),
    answers: jsonb("answers").notNull(),
    /** Response origin is independent of the form-definition origin in form_snapshot. */
    source: text("source").notNull().default("custom_website"),
    sourceMetadata: jsonb("source_metadata").notNull().default({}),
    /** new | reviewing | shortlisted | declined | accepted | withdrawn */
    status: text("status").notNull().default("new"),
    isDemo: boolean("is_demo").notNull().default(false),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    updatedBy: text("updated_by"),
  },
  (t) => [index("application_submissions_form_idx").on(t.formId), index("application_submissions_staff_idx").on(t.applicantStaffId), index("application_submissions_submitted_idx").on(t.submittedAt), index("application_submissions_status_idx").on(t.status)],
);

/** Applicants choose whether their own history may be shown on their staff profile. */
export const staffApplicationPrivacy = pgTable("staff_application_privacy", {
  staffId: text("staff_id").primaryKey().references(() => staffAccounts.id, { onDelete: "cascade" }),
  showHistory: boolean("show_history").notNull().default(false),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
