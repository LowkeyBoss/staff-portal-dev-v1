-- Personal background library. Active backgrounds remain in the existing
-- user_settings.appearance JSONB (including legacy custom data URLs / GIFs).
-- No existing appearance record is changed; deleting an account cascades only
-- its own saved presets. Safe to run more than once.
CREATE TABLE IF NOT EXISTS "user_backgrounds" (
  "id" text PRIMARY KEY NOT NULL,
  "user_id" text NOT NULL,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "media_url" text NOT NULL,
  "fit" text DEFAULT 'cover' NOT NULL,
  "position" text DEFAULT '50% 50%' NOT NULL,
  "effects" jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
  ALTER TABLE "user_backgrounds" ADD CONSTRAINT "user_backgrounds_user_id_staff_accounts_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."staff_accounts"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null; END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "user_backgrounds_user_idx" ON "user_backgrounds" ("user_id");
