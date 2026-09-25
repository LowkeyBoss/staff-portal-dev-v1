-- Team Manager warnings are filed twice on purpose: the legacy row powers the
-- member-visible acknowledgement workflow, and a private Staff Record powers the
-- restricted Staff Records tool. This migration links the two directions:
-- 1) adds the forward link on private records, and
-- 2) backfills a private mirror for every existing member-visible warning,
--    preserving the warning's original timestamps (never inventing new ones).
ALTER TABLE "private_staff_records" ADD COLUMN IF NOT EXISTS "source_warning_id" text;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "private_staff_records_source_warning_idx" ON "private_staff_records" ("source_warning_id");
--> statement-breakpoint
INSERT INTO "private_staff_records" (
  "id", "staff_id", "type", "title", "severity", "description", "occurred_at",
  "created_by", "status", "follow_up_at", "internal_notes", "source_warning_id",
  "created_at", "updated_at"
)
SELECT
  'pr-warn-' || sr."id", sr."staff_id",
  CASE sr."severity" WHEN 'verbal' THEN 'verbal_warning' WHEN 'documented' THEN 'formal_warning' ELSE 'final_warning' END,
  left(sr."title", 140),
  CASE sr."severity" WHEN 'verbal' THEN 'low' WHEN 'documented' THEN 'moderate' ELSE 'high' END,
  CASE WHEN btrim(sr."body") = '' THEN sr."title" ELSE sr."title" || E'\n\nExpectations: ' || sr."body" END,
  sr."created_at",
  COALESCE(sr."created_by", 'system'),
  'open',
  sr."review_at",
  'Filed from the member-visible warning workflow (' || sr."id" || ').',
  sr."id",
  sr."created_at", sr."created_at"
FROM "staff_records" sr
WHERE sr."kind" = 'warning'
  AND NOT EXISTS (
    SELECT 1 FROM "private_staff_records" p WHERE p."source_warning_id" = sr."id"
  )
  AND NOT EXISTS (
    SELECT 1 FROM "private_staff_records" p WHERE p."id" = 'pr-warn-' || sr."id"
  );
