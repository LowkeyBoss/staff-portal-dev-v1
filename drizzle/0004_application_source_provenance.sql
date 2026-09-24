-- Open-ended source provenance for universal application records.
-- Existing application forms are dashboard-builder records and existing public
-- submissions came through the custom website API; imported history must retain
-- its own source metadata rather than being rewritten to either default.
ALTER TABLE "application_forms"
  ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'dashboard_builder' NOT NULL;
--> statement-breakpoint
ALTER TABLE "application_forms"
  ADD COLUMN IF NOT EXISTS "source_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
ALTER TABLE "application_submissions"
  ADD COLUMN IF NOT EXISTS "source" text DEFAULT 'custom_website' NOT NULL;
--> statement-breakpoint
ALTER TABLE "application_submissions"
  ADD COLUMN IF NOT EXISTS "source_metadata" jsonb DEFAULT '{}'::jsonb NOT NULL;
--> statement-breakpoint
UPDATE "application_forms"
SET "source" = 'dashboard_builder'
WHERE "source" IS NULL OR btrim("source") = '';
--> statement-breakpoint
UPDATE "application_submissions"
SET "source" = 'custom_website'
WHERE "source" IS NULL OR btrim("source") = '';
--> statement-breakpoint
UPDATE "application_submissions" AS submission
SET "form_snapshot" = coalesce(submission."form_snapshot", '{}'::jsonb) || jsonb_build_object(
  'source', coalesce(nullif(submission."form_snapshot"->>'source', ''), form."source"),
  'sourceMetadata', coalesce(submission."form_snapshot"->'sourceMetadata', form."source_metadata", '{}'::jsonb)
)
FROM "application_forms" AS form
WHERE form."id" = submission."form_id"
  AND (submission."form_snapshot"->>'source' IS NULL OR submission."form_snapshot"->'sourceMetadata' IS NULL);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_forms_source_idx" ON "application_forms" USING btree ("source");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "application_submissions_source_idx" ON "application_submissions" USING btree ("source");
