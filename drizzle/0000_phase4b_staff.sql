CREATE TABLE IF NOT EXISTS "audit_logs" (
	"id" text PRIMARY KEY NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" text,
	"actor_name" text NOT NULL,
	"impersonating" text,
	"action" text NOT NULL,
	"target_type" text,
	"target_id" text,
	"target_name" text,
	"severity" text DEFAULT 'info' NOT NULL,
	"summary" text NOT NULL,
	"detail" text,
	"meta" jsonb,
	"ip" text
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "auth_sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"token_version" integer DEFAULT 1 NOT NULL,
	"device" text,
	"location" text,
	"ip" text,
	"issued_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "changelog_entries" (
	"id" text PRIMARY KEY NOT NULL,
	"version" text NOT NULL,
	"title" text NOT NULL,
	"summary" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"released_at" timestamp with time zone,
	"created_by" text,
	"created_by_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "evaluation_templates" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"criteria" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "evaluations" (
	"id" text PRIMARY KEY NOT NULL,
	"template_id" text,
	"staff_id" text NOT NULL,
	"evaluator_id" text NOT NULL,
	"period" text NOT NULL,
	"status" text DEFAULT 'scheduled' NOT NULL,
	"scheduled_for" timestamp with time zone,
	"due_at" timestamp with time zone,
	"scores" jsonb,
	"overall_score" text,
	"strengths" jsonb,
	"improvements" jsonb,
	"feedback" text DEFAULT '' NOT NULL,
	"completed_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mentorship_updates" (
	"id" text PRIMARY KEY NOT NULL,
	"mentorship_id" text NOT NULL,
	"author_id" text,
	"body" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "mentorships" (
	"id" text PRIMARY KEY NOT NULL,
	"mentor_id" text NOT NULL,
	"mentee_id" text NOT NULL,
	"kind" text DEFAULT 'mentorship' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"extended_until" timestamp with time zone,
	"expected_end" timestamp with time zone,
	"goals" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "permission_overrides" (
	"id" text PRIMARY KEY NOT NULL,
	"scope" text NOT NULL,
	"target" text NOT NULL,
	"permission" text NOT NULL,
	"effect" text NOT NULL,
	"note" text,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_accounts" (
	"id" text PRIMARY KEY NOT NULL,
	"mod_id" text NOT NULL,
	"username" text NOT NULL,
	"email" text,
	"discord_id" text,
	"discord_username" text,
	"display_name" text NOT NULL,
	"avatar_url" text,
	"banner_url" text,
	"rank" text NOT NULL,
	"birthday" text,
	"status" text DEFAULT 'active' NOT NULL,
	"status_reason" text,
	"status_since" text,
	"password_hash" text,
	"bio" text,
	"pronouns" text,
	"timezone" text,
	"birthday_visible" boolean DEFAULT false NOT NULL,
	"staff_since" timestamp with time zone,
	"staff_until" timestamp with time zone,
	"standing" text,
	"token_version" integer DEFAULT 1 NOT NULL,
	"must_change_password" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_accounts_username_unique" UNIQUE("username"),
	CONSTRAINT "staff_accounts_discord_id_unique" UNIQUE("discord_id")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_history" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"actor_id" text,
	"type" text NOT NULL,
	"from_rank" text,
	"to_rank" text,
	"note" text DEFAULT '' NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_records" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"created_by" text,
	"kind" text NOT NULL,
	"severity" text,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"resolution_note" text,
	"resolved_by" text,
	"resolved_at" timestamp with time zone,
	"acknowledged_at" timestamp with time zone,
	"review_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "standing_records" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"standing" text NOT NULL,
	"reason" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"created_by" text,
	"review_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "training_progress" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"module_id" text NOT NULL,
	"status" text DEFAULT 'not_started' NOT NULL,
	"score" text,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"assigned_by" text,
	"due_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "user_settings" (
	"user_id" text PRIMARY KEY NOT NULL,
	"appearance" jsonb,
	"notifications" jsonb,
	"theme" text,
	"accent_id" text,
	"accent_custom" text,
	"palette_id" text,
	"palette_custom" text,
	"language" text DEFAULT 'en' NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_user_id_staff_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_template_id_evaluation_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."evaluation_templates"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "evaluations" ADD CONSTRAINT "evaluations_evaluator_id_staff_accounts_id_fk" FOREIGN KEY ("evaluator_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "mentorship_updates" ADD CONSTRAINT "mentorship_updates_mentorship_id_mentorships_id_fk" FOREIGN KEY ("mentorship_id") REFERENCES "public"."mentorships"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "mentorships" ADD CONSTRAINT "mentorships_mentor_id_staff_accounts_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "mentorships" ADD CONSTRAINT "mentorships_mentee_id_staff_accounts_id_fk" FOREIGN KEY ("mentee_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "staff_history" ADD CONSTRAINT "staff_history_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "staff_records" ADD CONSTRAINT "staff_records_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "standing_records" ADD CONSTRAINT "standing_records_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "training_progress" ADD CONSTRAINT "training_progress_staff_id_staff_accounts_id_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
DO $$ BEGIN
ALTER TABLE "user_settings" ADD CONSTRAINT "user_settings_user_id_staff_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_at_idx" ON "audit_logs" USING btree ("at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_actor_idx" ON "audit_logs" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "audit_logs_action_idx" ON "audit_logs" USING btree ("action");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "auth_sessions_user_idx" ON "auth_sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "changelog_version_idx" ON "changelog_entries" USING btree ("version");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "evaluations_staff_idx" ON "evaluations" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "evaluations_status_idx" ON "evaluations" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mentorship_updates_assignment_idx" ON "mentorship_updates" USING btree ("mentorship_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mentorships_mentor_idx" ON "mentorships" USING btree ("mentor_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "mentorships_mentee_idx" ON "mentorships" USING btree ("mentee_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "permission_overrides_target_idx" ON "permission_overrides" USING btree ("target");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_accounts_discord_idx" ON "staff_accounts" USING btree ("discord_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_accounts_status_idx" ON "staff_accounts" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_history_staff_idx" ON "staff_history" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_history_at_idx" ON "staff_history" USING btree ("at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_records_staff_idx" ON "staff_records" USING btree ("staff_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_records_kind_idx" ON "staff_records" USING btree ("kind");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "standing_records_staff_idx" ON "standing_records" USING btree ("staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "training_progress_unique" ON "training_progress" USING btree ("staff_id","module_id");
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "bio" text;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "pronouns" text;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "timezone" text;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "birthday_visible" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "staff_since" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "staff_until" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_accounts" ADD COLUMN IF NOT EXISTS "standing" text;
ALTER TABLE "mentorships" ADD COLUMN IF NOT EXISTS "expected_end" timestamp with time zone;
--> statement-breakpoint
