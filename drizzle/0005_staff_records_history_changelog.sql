-- Staff Records, managed Staff History and the chronological changelog.
--
-- Additive only: every new column has a default and every existing row keeps
-- working with the legacy `kind` / `severity` ladder, which is reconciled at read
-- time by `normalizeStaffRecord()`.

/* ---- Staff Records: richer disciplinary/administrative record ------- */
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "record_type" text;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "severity_level" text;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "reason_category" text;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "occurred_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "occurred_has_time" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "follow_up_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "internal_notes" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "attachments" jsonb DEFAULT '[]'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "updated_by" text;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "archived_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "staff_records" ADD COLUMN IF NOT EXISTS "archived_by" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_records_type_idx" ON "staff_records" USING btree ("record_type");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_records_occurred_idx" ON "staff_records" USING btree ("occurred_at");

/* ---- Managed Staff History entries ---------------------------------- */
CREATE TABLE IF NOT EXISTS "staff_history_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "staff_id" text NOT NULL REFERENCES "staff_accounts"("id") ON DELETE CASCADE,
  "event_type" text NOT NULL,
  "title" text NOT NULL,
  "description" text DEFAULT '' NOT NULL,
  "icon" text,
  "occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
  "has_time" boolean DEFAULT false NOT NULL,
  "reference" text,
  "metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_by" text,
  "updated_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "archived_at" timestamp with time zone
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_history_entries_staff_idx" ON "staff_history_entries" USING btree ("staff_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_history_entries_occurred_idx" ON "staff_history_entries" USING btree ("occurred_at");

/* ---- Changelog: chronological development log ----------------------- */
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "category" text;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "description" text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "occurred_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "time_precision" text DEFAULT 'datetime' NOT NULL;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "area" text;
--> statement-breakpoint
ALTER TABLE "changelog_entries" ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'user' NOT NULL;
--> statement-breakpoint
-- The changelog is no longer a release index, so a version is optional. Legacy
-- rows keep theirs; nothing invents one for entries that never had it.
ALTER TABLE "changelog_entries" ALTER COLUMN "version" DROP NOT NULL;
--> statement-breakpoint
-- Backfill the primary chronological sort key from the best available recorded
-- moment. Rows with no reliable timestamp at all stay NULL and are ordered last
-- by created_at, never given a fabricated date.
UPDATE "changelog_entries"
SET "occurred_at" = coalesce("occurred_at", "released_at", "created_at"),
    "time_precision" = CASE WHEN "released_at" IS NULL AND "occurred_at" IS NULL THEN 'date' ELSE coalesce("time_precision", 'datetime') END
WHERE "occurred_at" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "changelog_occurred_idx" ON "changelog_entries" USING btree ("occurred_at");
