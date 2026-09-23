-- Phase 4G.1: share the public application sliding-window budget across app instances.
-- AUTH_SECRET-keyed HMAC digests are stored instead of raw client addresses; attempts are pruned by the service.
CREATE TABLE IF NOT EXISTS "public_application_rate_limit_hits" (
  "id" text PRIMARY KEY NOT NULL,
  "address_hash" text NOT NULL,
  "requested_at" timestamp with time zone NOT NULL,
  "expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_application_rate_hits_address_time_idx" ON "public_application_rate_limit_hits" USING btree ("address_hash", "requested_at");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "public_application_rate_hits_expires_idx" ON "public_application_rate_limit_hits" USING btree ("expires_at");
