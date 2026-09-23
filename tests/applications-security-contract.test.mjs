import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("public applications use authoritative API data, explicit CORS and a shared hashed rate budget", async () => {
  const route = await read("src/app/api/public/applications/route.ts");
  const service = await read("src/server/applications-service.ts");
  const schema = await read("src/db/schema.ts");
  const migration = await read("drizzle/0003_public_application_rate_limit.sql");

  assert.match(route, /getPublicApplicationState\(\)/);
  assert.match(route, /PUBLIC_APPLICATION_ORIGINS/);
  assert.match(route, /Retry-After.*retryAfterSeconds/);
  assert.doesNotMatch(route, /Retry-After.*3600/);
  assert.match(service, /consumePublicApplicationRateLimit/);
  assert.match(service, /createHmac\("sha256", getSecret\(\)\)/);
  assert.match(service, /pg_advisory_xact_lock/);
  assert.match(service, /\.limit\(PUBLIC_APPLICATION_LIMIT\)/);
  assert.match(service, /lockedSettings\.activeFormId !== form\.id/);
  assert.match(schema, /publicApplicationRateLimitHits = pgTable/);
  assert.match(migration, /CREATE TABLE IF NOT EXISTS "public_application_rate_limit_hits"/);
  assert.match(migration, /expires_at/);
});

test("response PII is manager-gated and profile history enforces consent, bypass audit and impersonation", async () => {
  const submissionsRoute = await read("src/app/api/applications/submissions/route.ts");
  const profileRoute = await read("src/app/api/staff/[id]/applications/route.ts");
  const privacyRoute = await read("src/app/api/applications/privacy/route.ts");
  const service = await read("src/server/applications-service.ts");

  assert.match(submissionsRoute, /authorize\(request, "manage:applications"\)/);
  assert.match(profileRoute, /authorizeApplicationHistory\(auth, id\)/);
  assert.match(profileRoute, /auth\.actor\.id !== id\) assertPermission\(auth, "view:directory"\)/);
  assert.match(service, /auth\.impersonating/);
  assert.match(service, /const bypass = auth\.permissions\.includes\("view:staff_applications_bypass"\)/);
  assert.match(service, /!auth\.permissions\.includes\("view:staff_applications"\) && !bypass/);
  assert.match(service, /privacy_restricted/);
  assert.match(service, /application\.history_viewed_bypass/);
  assert.match(privacyRoute, /auth\.actor\.id/);
  assert.doesNotMatch(privacyRoute, /body\.staffId|body\.targetId/);
});
