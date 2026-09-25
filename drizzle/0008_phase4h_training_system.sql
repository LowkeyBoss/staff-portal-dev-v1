-- Training system (Phase 4H): the curriculum itself and the assignment ledger.
--
-- Before this migration the portal shipped a hard-coded curriculum
-- (src/data/training.ts) with progress rows only. Tracks and modules are now
-- authorable in the Training Builder, so they need tables, and assignments get
-- their own row plus an append-only event log so unassignment keeps history.
--
-- Additive and idempotent: existing training_progress rows are untouched, and
-- archived tracks/modules are retained (never deleted) so completion history
-- stays auditable.
CREATE TABLE IF NOT EXISTS "training_tracks" (
  "id" text PRIMARY KEY NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "icon" text DEFAULT 'graduation' NOT NULL,
  "accent" text DEFAULT '#a78bfa' NOT NULL,
  -- everyone | rank
  "requirement_kind" text DEFAULT 'everyone' NOT NULL,
  "requirement_rank" text,
  -- specific people allowed regardless of the rank requirement
  "eligible_staff_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  -- draft | published | archived
  "status" text DEFAULT 'draft' NOT NULL,
  "order_index" integer DEFAULT 0 NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by" text,
  "updated_by" text,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_tracks_status_idx" ON "training_tracks" ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_tracks_order_idx" ON "training_tracks" ("order_index");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_modules" (
  "id" text PRIMARY KEY NOT NULL,
  "track_id" text NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "instructions" text DEFAULT '' NOT NULL,
  -- lesson | article | quiz | assessment
  "type" text DEFAULT 'lesson' NOT NULL,
  -- always derived from the authored content with the shared reading-time model
  "duration_minutes" integer DEFAULT 1 NOT NULL,
  "sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "quiz" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "passing_score" integer DEFAULT 70 NOT NULL,
  -- read | quiz | manual
  "completion_rule" text DEFAULT 'read' NOT NULL,
  -- draft | published | archived
  "status" text DEFAULT 'draft' NOT NULL,
  "order_index" integer DEFAULT 0 NOT NULL,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by" text,
  "updated_by" text,
  "archived_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "training_modules" ADD CONSTRAINT "training_modules_track_id_training_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."training_tracks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_modules_track_idx" ON "training_modules" ("track_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_modules_status_idx" ON "training_modules" ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_assignments" (
  "id" text PRIMARY KEY NOT NULL,
  "staff_id" text NOT NULL,
  "track_id" text NOT NULL,
  "module_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "assigned_by" text,
  "assigned_at" timestamp with time zone DEFAULT now() NOT NULL,
  "due_date" timestamp with time zone,
  "note" text,
  -- active | completed | unassigned
  "status" text DEFAULT 'active' NOT NULL,
  "completed_at" timestamp with time zone,
  "unassigned_by" text,
  "unassigned_at" timestamp with time zone,
  "unassign_reason" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "training_assignments" ADD CONSTRAINT "training_assignments_track_id_training_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."training_tracks"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_assignments_staff_idx" ON "training_assignments" ("staff_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_assignments_track_idx" ON "training_assignments" ("track_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_assignments_status_idx" ON "training_assignments" ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_assignment_events" (
  "id" text PRIMARY KEY NOT NULL,
  "assignment_id" text NOT NULL,
  -- assigned | unassigned | module_completed
  "kind" text NOT NULL,
  "actor_id" text,
  "detail" text DEFAULT '' NOT NULL,
  "at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "training_assignment_events" ADD CONSTRAINT "training_assignment_events_assignment_id_training_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."training_assignments"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "training_assignment_events_assignment_idx" ON "training_assignment_events" ("assignment_id");
