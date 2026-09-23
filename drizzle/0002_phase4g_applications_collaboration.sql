-- Phase 4G: authoritative staff applications, notifications and isolated collaborator drafts.
-- Idempotent; apply after 0000_phase4b_staff.sql and 0001_phase4f_documentation.sql.

ALTER TABLE "document_collaborators"
  ADD COLUMN IF NOT EXISTS "acknowledged_at" timestamp with time zone;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_collaborator_drafts" (
  "id" text PRIMARY KEY NOT NULL,
  "document_id" text NOT NULL REFERENCES "documents"("id") ON DELETE CASCADE,
  "staff_id" text NOT NULL REFERENCES "staff_accounts"("id") ON DELETE CASCADE,
  "payload" jsonb NOT NULL,
  "base_document_updated_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_collaborator_drafts_doc_staff_key" ON "document_collaborator_drafts" USING btree ("document_id", "staff_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_collaborator_drafts_doc_idx" ON "document_collaborator_drafts" USING btree ("document_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "notifications" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL REFERENCES "staff_accounts"("id") ON DELETE CASCADE,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "body" text DEFAULT '' NOT NULL,
  "href" text,
  "read" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_created_idx" ON "notifications" USING btree ("user_id", "created_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "notifications_user_read_idx" ON "notifications" USING btree ("user_id", "read");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_forms" (
  "id" text PRIMARY KEY NOT NULL,
  "history_key" text NOT NULL,
  "version_label" text NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "status" text DEFAULT 'draft' NOT NULL,
  "questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
  "settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "is_demo" boolean DEFAULT false NOT NULL,
  "created_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "published_at" timestamp with time zone,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "application_forms_history_version_key" ON "application_forms" USING btree ("history_key", "version_label");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_forms_status_idx" ON "application_forms" USING btree ("status");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_forms_history_idx" ON "application_forms" USING btree ("history_key");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_application_settings" (
  "id" text PRIMARY KEY NOT NULL,
  "open" boolean DEFAULT false NOT NULL,
  "closed_message" text DEFAULT 'Staff applications are currently closed.' NOT NULL,
  "opens_at" timestamp with time zone,
  "active_form_id" text REFERENCES "application_forms"("id") ON DELETE SET NULL,
  "updated_by" text,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_status_events" (
  "id" text PRIMARY KEY NOT NULL,
  "open" boolean NOT NULL,
  "active_form_id" text,
  "changed_by" text,
  "changed_at" timestamp with time zone DEFAULT now() NOT NULL,
  "note" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_status_events_changed_idx" ON "application_status_events" USING btree ("changed_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_form_events" (
  "id" text PRIMARY KEY NOT NULL,
  "form_id" text NOT NULL REFERENCES "application_forms"("id") ON DELETE RESTRICT,
  "action" text NOT NULL,
  "actor_id" text,
  "detail" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_form_events_form_idx" ON "application_form_events" USING btree ("form_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_form_events_created_idx" ON "application_form_events" USING btree ("created_at");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "application_submissions" (
  "id" text PRIMARY KEY NOT NULL,
  "form_id" text NOT NULL REFERENCES "application_forms"("id") ON DELETE RESTRICT,
  "form_version" text NOT NULL,
  "form_snapshot" jsonb NOT NULL,
  "applicant_staff_id" text REFERENCES "staff_accounts"("id") ON DELETE SET NULL,
  "applicant_name" text NOT NULL,
  "applicant_email" text NOT NULL,
  "answers" jsonb NOT NULL,
  "status" text DEFAULT 'new' NOT NULL,
  "is_demo" boolean DEFAULT false NOT NULL,
  "submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_by" text
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_submissions_form_idx" ON "application_submissions" USING btree ("form_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_submissions_staff_idx" ON "application_submissions" USING btree ("applicant_staff_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_submissions_submitted_idx" ON "application_submissions" USING btree ("submitted_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_submissions_status_idx" ON "application_submissions" USING btree ("status");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "staff_application_privacy" (
  "staff_id" text PRIMARY KEY NOT NULL REFERENCES "staff_accounts"("id") ON DELETE CASCADE,
  "show_history" boolean DEFAULT false NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
INSERT INTO "staff_application_settings" ("id", "open", "closed_message", "active_form_id", "updated_at")
VALUES ('staff-applications', false, 'Staff applications are currently closed.', NULL, now())
ON CONFLICT ("id") DO NOTHING;
