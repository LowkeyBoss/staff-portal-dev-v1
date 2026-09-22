-- Phase 4F: documentation (handbook + resources) and calendar event persistence.
-- Idempotent so it is safe to re-run against a partially migrated database.

CREATE TABLE IF NOT EXISTS "documents" (
	"id" text PRIMARY KEY NOT NULL,
	"type" text NOT NULL,
	"slug" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"category" text,
	"tags" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"author_id" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"version" text DEFAULT '1.0.0' NOT NULL,
	"published_content" text,
	"published_sections" jsonb,
	"has_draft" boolean DEFAULT false NOT NULL,
	"published_at" timestamp with time zone,
	"last_reviewed_at" timestamp with time zone,
	"archived_at" timestamp with time zone,
	"created_by" text,
	"updated_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_revisions" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"version" text NOT NULL,
	"title" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"content" text DEFAULT '' NOT NULL,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"change_summary" text DEFAULT '' NOT NULL,
	"changed_by" text,
	"changed_by_name" text,
	"kind" text DEFAULT 'published' NOT NULL,
	"restored_from_version" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_collaborators" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"staff_id" text NOT NULL,
	"role" text DEFAULT 'editor' NOT NULL,
	"added_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_bookmarks" (
	"id" text PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"document_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_relations" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"related_document_id" text NOT NULL,
	"kind" text DEFAULT 'related' NOT NULL,
	"note" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "document_slug_aliases" (
	"id" text PRIMARY KEY NOT NULL,
	"document_id" text NOT NULL,
	"type" text NOT NULL,
	"slug" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "calendar_events" (
	"id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"type" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"start_at" timestamp with time zone NOT NULL,
	"end_at" timestamp with time zone,
	"all_day" boolean DEFAULT false NOT NULL,
	"location" text,
	"related_staff_id" text,
	"archived_at" timestamp with time zone,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "documents_type_slug_key" ON "documents" USING btree ("type","slug");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_type_idx" ON "documents" USING btree ("type");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_author_idx" ON "documents" USING btree ("author_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_status_idx" ON "documents" USING btree ("status");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_revisions_doc_version_key" ON "document_revisions" USING btree ("document_id","version");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_revisions_doc_idx" ON "document_revisions" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_collaborators_doc_staff_key" ON "document_collaborators" USING btree ("document_id","staff_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_collaborators_staff_idx" ON "document_collaborators" USING btree ("staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_bookmarks_staff_doc_key" ON "document_bookmarks" USING btree ("staff_id","document_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_bookmarks_staff_idx" ON "document_bookmarks" USING btree ("staff_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_relations_key" ON "document_relations" USING btree ("document_id","related_document_id","kind");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "document_relations_doc_idx" ON "document_relations" USING btree ("document_id");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "document_slug_aliases_type_slug_key" ON "document_slug_aliases" USING btree ("type","slug");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "calendar_events_start_idx" ON "calendar_events" USING btree ("start_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "calendar_events_type_idx" ON "calendar_events" USING btree ("type");
