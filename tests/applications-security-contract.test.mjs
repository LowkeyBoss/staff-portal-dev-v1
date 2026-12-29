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

test("forms, lifecycle actions, availability, and responses use separate authoritative server permissions", async () => {
  const managerRoute = await read("src/app/api/applications/route.ts");
  const managerPage = await read("src/app/(portal)/dashboard/tools/applications/page.tsx");
  const submissionsRoute = await read("src/app/api/applications/submissions/route.ts");
  const service = await read("src/server/applications-service.ts");

  assert.match(managerRoute, /getApplicationManagerSnapshot\(auth\)/);
  assert.match(managerRoute, /createApplicationForm\(auth, body\)/);
  assert.match(managerRoute, /saveApplicationForm\(auth, id, body\)/);
  assert.match(managerRoute, /transitionApplicationForm\(auth, id, body\.action\)/);
  assert.match(managerRoute, /authorize\(request, undefined, \{ mutation: true \}\)/);
  assert.match(managerPage, /RequirePermission permission="view:application_forms"/);
  for (const capability of ["manage:application_availability", "create:application_forms", "edit:application_forms", "publish:application_forms", "manage:application_versions", "restore:application_versions"]) {
    assert.match(managerPage, new RegExp(`!readOnly && can\\("${capability}"\\)`), `${capability} must be disabled in impersonation UI`);
  }
  assert.match(managerPage, /const canViewSubmissions = !readOnly && can\("view:application_submissions"\)/);
  assert.match(managerPage, /const canManageSubmissions = !readOnly && can\("manage:application_submissions"\)/);
  assert.match(service, /getApplicationManagerSnapshot[\s\S]*?requireApplicationPermissions\(auth, "view:application_forms"\)/);
  assert.match(service, /createApplicationForm[\s\S]*?requireApplicationPermissions\(auth, "view:application_forms", "create:application_forms"\)/);
  assert.match(service, /saveApplicationForm[\s\S]*?requireApplicationPermissions\(auth, "view:application_forms", "edit:application_forms"\)/);
  assert.match(service, /duplicateApplicationForm[\s\S]*?requireApplicationPermissions\(auth, "view:application_forms", "manage:application_versions"\)/);
  assert.match(service, /publish: "publish:application_forms"/);
  assert.match(service, /archive: "edit:application_forms"/);
  assert.match(service, /restore: "restore:application_versions"/);
  assert.match(service, /activate: "manage:application_availability"/);
  assert.match(service, /if \(action === "archive" && settings\.activeFormId === id\) requireApplicationPermissions\(auth, "manage:application_availability"\)/);
  assert.match(service, /updateApplicationSettings[\s\S]*?requireApplicationPermissions\(auth, "view:application_forms", "manage:application_availability"\)/);

  assert.match(submissionsRoute, /listApplicationSubmissions\(auth, query\)/);
  assert.match(submissionsRoute, /updateApplicationSubmission\(auth, body\)/);
  assert.match(submissionsRoute, /authorize\(request, undefined, \{ mutation: true \}\)/);
  assert.match(service, /listApplicationSubmissions[\s\S]*?requireApplicationPermissions\(auth, "view:application_submissions"\)/);
  assert.match(service, /updateApplicationSubmission[\s\S]*?requireApplicationPermissions\(auth, "view:application_submissions", "manage:application_submissions"\)/);
  assert.match(service, /if \(auth\.impersonating\) throw new AccessError\(403, "impersonation_read_only", "Application submissions are unavailable during impersonation\."\)/);
  assert.doesNotMatch(submissionsRoute, /authorize\(request, "manage:applications"\)/, "legacy broad permission must not guard submission PII");
});

test("profile history checks impersonation, permission, and consent before querying answer snapshots", async () => {
  const profileRoute = await read("src/app/api/staff/[id]/applications/route.ts");
  const privacyRoute = await read("src/app/api/applications/privacy/route.ts");
  const service = await read("src/server/applications-service.ts");

  const authorizeAt = profileRoute.indexOf("await authorizeApplicationHistory(auth, id)");
  const historyAt = profileRoute.indexOf("await getApplicationProfileHistory(id)");
  const auditAt = profileRoute.indexOf("await recordApplicationHistoryRead(auth, id, access)");
  assert.ok(authorizeAt >= 0 && historyAt > authorizeAt && auditAt > historyAt, "authorization must precede response reads, which must be audited");
  assert.ok(profileRoute.indexOf("await loadAccount(id)") > authorizeAt, "do not disclose even target existence before authorizing history access");
  assert.match(service, /authorizeApplicationHistory[\s\S]*?if \(auth\.impersonating\) throw new AccessError\(403, "impersonation_read_only"/);
  assert.match(service, /const bypass = auth\.permissions\.includes\("view:staff_applications_bypass"\)/);
  assert.match(service, /!auth\.permissions\.includes\("view:staff_profile"\) \|\| !auth\.permissions\.includes\("view:staff_applications"\)/);
  assert.match(service, /if \(!privacy\.showHistory\) throw new AccessError\(403, "privacy_restricted"/);
  assert.match(service, /const action = access === "bypass" \? "application\.history_viewed_bypass"/);
  assert.match(service, /Reads are audited but never include names, emails or answers/);
  assert.match(service, /getApplicationProfileHistory[\s\S]*?formId: row\.formId[\s\S]*?presentApplicationAnswer\(question, answers\[question\.id\]\)/);
  const mockService = await read("src/services/mock/applications.ts");
  assert.match(mockService, /formId: submission\.formId/);
  assert.match(mockService, /presentApplicationAnswer\(question, submission\.answers\[question\.id\]\)/);

  assert.match(privacyRoute, /authorize\(request, "view:settings"\)/);
  // A permission to impersonate is never consent to change the subject's privacy.
  assert.match(privacyRoute, /getOwnApplicationPrivacy/);
  assert.match(privacyRoute, /setOwnApplicationPrivacy/);
  assert.match(privacyRoute, /auth\.impersonating \|\| auth\.invalidImpersonation/);
  assert.match(privacyRoute, /authorize\(request, "manage:application_privacy", \{ mutation: true/);
  assert.match(privacyRoute, /showHistory: false/);
  assert.doesNotMatch(privacyRoute, /body\.staffId|body\.targetId|query.*staffId/i);
});

test("Global Permissions Manager and read-only permission views share the registered catalog", async () => {
  const managerRoute = await read("src/app/api/permissions/route.ts");
  const effectiveRoute = await read("src/app/api/permissions/effective/route.ts");
  const managerPage = await read("src/app/(portal)/dashboard/tools/permissions/page.tsx");
  const settingsPage = await read("src/app/(portal)/dashboard/settings/page.tsx");
  const catalog = await read("src/config/permissions.catalog.ts");

  assert.match(managerRoute, /authorize\(request, "manage:permissions"\)/);
  assert.match(managerRoute, /!isPermission\(permission\)/);
  assert.match(effectiveRoute, /PERMISSION_CATALOG/);
  assert.match(managerPage,/ManagerPolicyPanel/);
  const panel=await read('src/components/domain/manager-policy.tsx');
  assert.match(panel,/policy.catalog.map/);
  assert.match(await read('src/services/api/permissions.ts'),/apiRequest<unknown>\('\/permissions',init\)/);
  assert.match(settingsPage, /permissionCatalog\.map/);
  for (const permission of [
    "view:application_forms", "create:application_forms", "edit:application_forms", "publish:application_forms",
    "manage:application_availability", "manage:application_versions", "restore:application_versions",
    "view:application_submissions", "manage:application_submissions", "view:staff_applications", "view:staff_applications_bypass",
  ]) assert.ok(catalog.includes(`id: "${permission}"`), `${permission} must be available in the shared readable catalog`);
});
