-- Additive: internal records are NOT the existing member-visible warning workflow.
-- Existing staff history and release bundles are retained without invented dates.
CREATE TABLE IF NOT EXISTS "private_staff_records" (
  "id" text PRIMARY KEY NOT NULL,
  "staff_id" text NOT NULL REFERENCES "staff_accounts"("id") ON DELETE cascade,
  "type" text NOT NULL,
  "title" text NOT NULL,
  "severity" text NOT NULL,
  "description" text NOT NULL,
  "occurred_at" timestamp with time zone NOT NULL,
  "created_by" text NOT NULL,
  "status" text DEFAULT 'open' NOT NULL,
  "resolution" text,
  "resolved_by" text,
  "resolved_at" timestamp with time zone,
  "archived_at" timestamp with time zone,
  "follow_up_at" timestamp with time zone,
  "internal_notes" text DEFAULT '' NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "private_staff_records_staff_at_idx" ON "private_staff_records" ("staff_id", "occurred_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "private_staff_records_status_idx" ON "private_staff_records" ("status");
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "title" text;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "description" text;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "icon" text;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "reference" text;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "metadata" jsonb;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "time_known" boolean NOT NULL DEFAULT true;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "created_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_history" ADD COLUMN IF NOT EXISTS "updated_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "category" text;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "recorded_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "build" text;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "source" text;

--> statement-breakpoint
-- Transaction time records when this implementation is installed, NOT when an
-- earlier dashboard release happened. Idempotent on repeated migrations.
INSERT INTO "changelog_entries" ("id", "title", "category", "summary", "version", "status", "recorded_at", "source")
SELECT id, title, category, description, '', 'published', clock_timestamp(), 'Implementation migration 0005'
FROM (VALUES
  ('impl-toast-progress', 'Toast progress restored', 'fixed', 'Shared notifications show a green remaining-time bar synchronized with dismissal, including hover and keyboard focus pause and reduced-motion handling.'),
  ('impl-session-renewal', 'Single session renewal warning', 'fixed', 'Extend Session now renews the server-authoritative session token and resets the countdown without a follow-up popup or toast; failures stay in the warning dialog.'),
  ('impl-staff-records', 'Private Staff Records manager', 'added', 'Restricted internal warnings, concerns and administrative actions can be created, edited, resolved, archived and deleted with server-enforced permissions, rank ceilings and audit trails.'),
  ('impl-staff-history', 'Staff History Manager', 'added', 'Authorized staff can manage dated profile milestones, search/filter events and preview the exact profile timeline, always newest by actual event date.'),
  ('impl-modal-system', 'Shared premium modal system', 'improved', 'Dashboard dialogs share responsive surfaces, animated backdrops, accessible close controls, focus trapping, keyboard navigation, reduced-motion behavior and managed overlay stacking.'),
  ('impl-app-modals', 'Staff Application dialogs refreshed', 'improved', 'Application previews, details, historical views, draft editing, version restore and confirmations use the shared premium modal presentation without changing their data.'),
  ('impl-development-log', 'Continuous chronological changelog', 'changed', 'Changelog entries now record authoritative date and time, category, source and optional build metadata. The newest changes lead; older releases remain undated where their dates are unknown.')
) AS changes(id, title, category, description)
ON CONFLICT ("id") DO NOTHING;
