import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");

test("favicon is configured through Next.js metadata with exact Pride Haven icon", async () => {
  const layout = await read("src/app/layout.tsx");
  const iconUrl = "https://res.cloudinary.com/dnhwhex3n/image/upload/v1790298242/bcf111fadf0920b14530e01d94c9af81-removebg-preview_cypsb5.png";
  assert.ok(layout.includes(iconUrl), "layout must contain exact Pride Haven icon URL");
  assert.match(layout, /icons:\s*\{/);
  assert.match(layout, /icon:\s*\[/);
  assert.match(layout, /apple:/);
  // Ensure no duplicate favicon implementations (no src/app/favicon.ico, no public/favicon)
  const { existsSync } = await import("node:fs");
  const { fileURLToPath } = await import("node:url");
  const rootFavicon = fileURLToPath(new URL("../src/app/favicon.ico", import.meta.url));
  const publicFavicon = fileURLToPath(new URL("../public/favicon.ico", import.meta.url));
  assert.equal(existsSync(rootFavicon), false, "should not have duplicate favicon.ico file");
  assert.equal(existsSync(publicFavicon), false, "should not have public favicon");
  // Check that metadata is in root layout, not duplicated elsewhere
  const portalLayout = await read("src/app/(portal)/layout.tsx");
  assert.doesNotMatch(portalLayout, /icons:/, "icons should only be in root layout");
});

test("sidebar scroll rendering bug is fixed with compositing stability", async () => {
  const sidebar = await read("src/components/layout/sidebar.tsx");
  const globals = await read("src/app/globals.css");
  // Nav should be promoted to its own layer and overscroll-contained
  assert.match(sidebar, /overscroll-contain/);
  assert.match(sidebar, /\[transform:translateZ\(0\)\]/);
  assert.match(sidebar, /\[backface-visibility:hidden\]/);
  assert.match(sidebar, /isolate/);
  // Category labels should be stabilized
  assert.match(sidebar, /relative isolate.*text-\[11px\]/);
  assert.match(sidebar, /WebkitTransform/);
  assert.match(sidebar, /backfaceVisibility/);
  // Aside should be isolated and promoted
  assert.match(sidebar, /isolate.*\[transform:translateZ\(0\)\]/);
  // Global CSS should contain stability rules
  assert.match(globals, /Sidebar scroll rendering stability/);
  assert.match(globals, /aside\[class\*=/);
  assert.match(globals, /overscroll-behavior: contain/);
});

test("Global Permissions Manager is authoritative: rank defaults → rank overrides → individual overrides", async () => {
  const perms = load("src/lib/permissions.ts");
  const { evaluatePermission, ROLE_PERMISSIONS, PERMISSION_KEYS, OWNER_ONLY } = perms;

  // Check all permissions are registered
  assert.ok(PERMISSION_KEYS.length > 0);
  assert.ok(PERMISSION_KEYS.includes("view:dashboard"));
  assert.ok(PERMISSION_KEYS.includes("view:master_impersonation"));

  // Owner has all, including master
  assert.ok(ROLE_PERMISSIONS.owner.has("view:master_impersonation"));
  assert.equal(ROLE_PERMISSIONS.admin.has("view:master_impersonation"), false, "only Owner has master by default");
  assert.equal(ROLE_PERMISSIONS.senior_mod.has("view:master_impersonation"), false);

  // Owner-only permissions cannot be delegated
  assert.ok(OWNER_ONLY.includes("manage:permissions"));
  assert.equal(OWNER_ONLY.includes("view:master_impersonation"), false, "master is delegatable via overrides but Owner by default");

  // Evaluate permission: defaults → rank override → individual override, deny wins
  const user = { role: "moderator", id: "PH-0002", status: "active" };
  // Base moderator does NOT have view:staff_records
  assert.equal(evaluatePermission(user, "view:staff_records", []), false);

  // Rank override allow
  const rankAllow = [{ scope: "rank", target: "moderator", permission: "view:staff_records", effect: "allow" }];
  assert.equal(evaluatePermission(user, "view:staff_records", rankAllow), true);

  // Rank override deny after allow should deny (duplicate same-scope denials win)
  const rankDeny = [
    { scope: "rank", target: "moderator", permission: "view:staff_records", effect: "allow" },
    { scope: "rank", target: "moderator", permission: "view:staff_records", effect: "deny" },
  ];
  assert.equal(evaluatePermission(user, "view:staff_records", rankDeny), false, "deny should win in same scope");

  // Individual override overrides rank
  const individualAllow = [
    { scope: "rank", target: "moderator", permission: "view:staff_records", effect: "deny" },
    { scope: "user", target: "PH-0002", permission: "view:staff_records", effect: "allow" },
  ];
  assert.equal(evaluatePermission(user, "view:staff_records", individualAllow), true, "individual allow should override rank deny");

  // Disabled accounts fail closed
  const disabledUser = { role: "admin", id: "PH-0003", status: "disabled" };
  assert.equal(evaluatePermission(disabledUser, "view:dashboard", []), false, "disabled accounts must fail closed");

  // Unknown permission fails closed
  assert.equal(evaluatePermission(user, "unknown:permission", []), false);

  // Owner always true unless disabled
  const owner = { role: "owner", id: "PH-0001", status: "active" };
  assert.equal(evaluatePermission(owner, "view:staff_records", []), true);
  assert.equal(evaluatePermission(owner, "view:master_impersonation", []), true);
});

test("permission catalog accurately represents authoritative system and includes master", async () => {
  const catalogFile = await read("src/config/permissions.catalog.ts");
  assert.match(catalogFile, /view:master_impersonation/);
  assert.match(catalogFile, /Master Impersonator/);
  assert.match(catalogFile, /Extremely sensitive/);

  const perms = load("src/lib/permissions.ts");
  const { PERMISSION_KEYS } = perms;
  // If dynamic import fails, at least check file contains all keys
  for (const key of ["view:impersonation", "view:master_impersonation", "view:dashboard", "manage:permissions"]) {
    assert.ok(catalogFile.includes(`id: "${key}"`), `${key} must be in catalog`);
  }
});

test("every API route uses Global Permissions Manager via authorize", async () => {
  const { readdirSync, readFileSync } = await import("node:fs");
  const apiDir = new URL("../src/app/api", import.meta.url);
  const routes = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = new URL(entry.name, dir + "/");
      if (entry.isDirectory()) walk(full);
      else if (entry.name === "route.ts") routes.push(full);
    }
  };
  walk(apiDir);
  assert.ok(routes.length > 20, "should have many API routes");

  for (const routePath of routes) {
    const source = readFileSync(routePath, "utf8");
    // Public routes are allowed to be unauthenticated, but must be explicitly public
    if (routePath.pathname.includes("/api/public/") || routePath.pathname.includes("/api/health")) continue;
    // Discord OAuth initiation and callback are public by design (they redirect to Discord and then back)
    if (routePath.pathname.includes("/api/auth/discord/")) continue;
    // Login is public
    if (routePath.pathname.includes("/api/auth/login")) continue;
    // Logout and session management are authenticated but do not require a specific permission
    if (routePath.pathname.includes("/api/auth/logout") || routePath.pathname.includes("/api/auth/session")) {
      assert.match(source, /protectedEndpoint|readTokenCookie|resolveSession/, `${routePath.pathname} must still validate session`);
      continue;
    }
    assert.match(source, /protectedEndpoint/, `${routePath.pathname} must use protectedEndpoint`);
    assert.match(source, /authorize\(/, `${routePath.pathname} must use authorize() for permissions`);
  }
});

test("normal impersonation is strictly read-only server-side", async () => {
  const authFile = await read("src/server/authorization.ts");

  // authorize must block mutations when impersonating read_only
  assert.match(authFile, /impersonating && auth\.impersonationMode !== "master"/);
  assert.match(authFile, /impersonation_read_only/);
  assert.match(authFile, /Changes are blocked in read-only impersonation/);

  // impersonation context must carry explicit mode and id
  assert.match(authFile, /impersonationMode/);
  assert.match(authFile, /impersonationId/);

  // Cookie must include mode and iid
  const authServer = await read("src/server/auth.ts");
  assert.match(authServer, /mode: ImpersonationMode/);
  assert.match(authServer, /iid/);
  assert.match(authServer, /impersonationCookie.*mode/);

  // Check that read_only mode is default for backward compat
  assert.match(authServer, /read_only/);
});

test("normal impersonation hides sensitive information", async () => {
  const authz = await read("src/server/authorization.ts");
  // Normal impersonation must exclude sensitive views
  assert.match(authz, /SENSITIVE_VIEWS_DURING_IMPERSONATION/);
  assert.match(authz, /view:ip_details/);
  assert.match(authz, /view:login_history/);
  assert.match(authz, /view:staff_records/);
  assert.match(authz, /view:audit/);
  assert.match(authz, /view:sessions/);
  assert.match(authz, /view:application_submissions/);
  assert.match(authz, /view:sensitive_info/);

  // projectedUser must hide discord etc for normal, show for master
  assert.match(authz, /impersonationMode === "master"/);
  assert.match(authz, /discordId = null/);

  // Applications submissions must be blocked during impersonation
  const appService = await read("src/server/applications-service.ts");
  assert.match(appService, /if \(auth\.impersonating\) throw new AccessError\(403, "impersonation_read_only", "Application submissions are unavailable during impersonation/);
});

test("master impersonator permission is separate, Owner by default, and tightly controlled", async () => {
  const perms = load("src/lib/permissions.ts");
  const { ROLE_PERMISSIONS, PERMISSION_KEYS, SENSITIVE_PERMISSIONS } = perms;

  // Master permission exists and is sensitive
  assert.ok(PERMISSION_KEYS.includes("view:master_impersonation"));
  assert.ok([...SENSITIVE_PERMISSIONS].includes("view:master_impersonation"), "master must be sensitive and not listed to unauthorized viewers");

  // Only Owner has it by default
  assert.ok(ROLE_PERMISSIONS.owner.has("view:master_impersonation"));
  assert.equal(ROLE_PERMISSIONS.admin.has("view:master_impersonation"), false);
  assert.equal(ROLE_PERMISSIONS.senior_mod.has("view:master_impersonation"), false);

  // Check catalog description mentions extremely sensitive and Owner by default
  const catalog = await read("src/config/permissions.catalog.ts");
  assert.match(catalog, /Master Impersonator/);
  assert.match(catalog, /Owner by default/);
  assert.match(catalog, /fully audited/);
});

test("master impersonation authorization requires master permission and respects rank ceiling", async () => {
  const route = await read("src/app/api/auth/impersonation/route.ts");
  // Must check for master permission
  assert.match(route, /view:master_impersonation/);
  assert.match(route, /view:impersonation/);
  // Must enforce rank ceiling
  assert.match(route, /roleRank\(target\.rank\) >= roleRank\(actor\.rank\)/);
  // Must prevent Owner impersonation by non-Owner
  assert.match(route, /Owner accounts cannot be impersonated/);
  // Must prevent nesting
  assert.match(route, /already impersonating/);
  // Must generate impersonationId
  assert.match(route, /impersonationId/);
  assert.match(route, /randomBytes/);
});

test("master impersonation is fully auditable with mode, ids, and timestamps", async () => {
  const route = await read("src/app/api/auth/impersonation/route.ts");
  // Audit must include mode, impersonationId, session identifiers, start/end time
  assert.match(route, /mode,/);
  assert.match(route, /impersonationId/);
  assert.match(route, /actorSessionId/);
  assert.match(route, /startedAt/);
  assert.match(route, /endedAt/);
  assert.match(route, /durationMs/);
  assert.match(route, /auth\.impersonate/);
  assert.match(route, /auth\.impersonate_end/);
  assert.match(route, /critical/);
  // Detail must be JSON stringified with context
  assert.match(route, /JSON\.stringify/);
});

test("master impersonation allows mutations and full visibility, normal blocks", async () => {
  const authz = await read("src/server/authorization.ts");
  // Master should have full account access
  assert.match(authz, /master.*full account access/i);
  // Normal should be read-only
  assert.match(authz, /read-only/);
  // Master permissions should be target's effective, not filtered to view only
  assert.match(authz, /target's effective permissions/);
  // Normal permissions filtered to view only
  assert.match(authz, /p\.startsWith\("view:"\)/);

  // Settings route must allow master to update subject's settings
  const settingsRoute = await read("src/app/api/settings/route.ts");
  assert.match(settingsRoute, /effectiveUserId/);
  assert.match(settingsRoute, /impersonationMode === "master"/);
  assert.match(settingsRoute, /subject\.id/);
});

test("impersonation UI clearly communicates who is being impersonated, viewer, read-only, and disabled actions", async () => {
  const appShell = await read("src/components/layout/app-shell.tsx");
  assert.match(appShell, /Impersonating/);
  assert.match(appShell, /Master impersonating/);
  assert.match(appShell, /Read-only/);
  assert.match(appShell, /Full Access/);
  assert.match(appShell, /Viewing as/);
  assert.match(appShell, /Viewer:/);
  assert.match(appShell, /Actions disabled/);
  assert.match(appShell, /Full modification allowed/);
  assert.match(appShell, /impersonationId/);
  assert.match(appShell, /theme, appearance/);

  const indicator = await read("src/components/layout/impersonation-viewport-indicator.tsx");
  assert.match(indicator, /mode/);
  assert.match(indicator, /read_only/);
  assert.match(indicator, /master/);

  const globals = await read("src/app/globals.css");
  assert.match(globals, /data-impersonation-mode="master"/);
  assert.match(globals, /border-color:.*239 68 68/);
});

test("Owner is protected from accidental lockout via impersonation", async () => {
  const adminRoute = await read("src/app/api/staff/administration/route.ts");
  const impersonationRoute = await read("src/app/api/auth/impersonation/route.ts");
  const perms = await read("src/lib/permissions.ts");

  // Rank ceiling prevents managing Owner
  assert.match(adminRoute, /assertCeiling/);
  // Owner cannot be impersonated
  assert.match(impersonationRoute, /Owner accounts cannot be impersonated/);
  // Owner-only permissions are non-delegable
  assert.match(perms, /OWNER_ONLY/);
  assert.ok(load("src/lib/permissions.ts").OWNER_ONLY.includes("manage:permissions"));
});

test("production readiness: no demo data in production paths, proper persistence", async () => {
  const servicesIndex = await read("src/services/index.ts");
  // Production must use API services, not mock, for critical paths
  assert.match(servicesIndex, /IS_PRODUCTION \? apiAuthService : mockAuthService/);
  assert.match(servicesIndex, /IS_PRODUCTION \? apiStaffService : mockStaffService/);
  assert.match(servicesIndex, /IS_PRODUCTION \? apiPermissionsService : mockPermissionsService/);
  // Unavailable services must fail explicitly, not use mock in production
  assert.match(servicesIndex, /unavailableService/);

  const appShell = await read("src/components/layout/app-shell.tsx");
  // The dashboard stays behind external session validation; it never renders children before auth settles.
  assert.match(appShell, /status !== "authenticated"/);
  assert.match(appShell, /Session could not be verified/);
  const unavailable = await read("src/services/unavailable.ts");
  assert.match(unavailable, /ApiError\(501/);
  assert.match(unavailable, /not_implemented/);

  // Check that settings are persisted to DB, not just localStorage
  const settingsRoute = await read("src/app/api/settings/route.ts");
  assert.match(settingsRoute, /userSettings/);
  assert.match(settingsRoute, /getDb\(\)/);

  // Check that permissions are persisted to DB
  const permissionsRoute = await read("src/app/api/permissions/route.ts");
  assert.match(permissionsRoute, /permissionOverrides/);
  assert.match(permissionsRoute, /getDb\(\)/);
});

test("deep-link favicon verification: metadata applies to all routes", async () => {
  const rootLayout = await read("src/app/layout.tsx");
  // Root layout metadata applies to all routes including deep links
  assert.match(rootLayout, /export const metadata/);
  assert.match(rootLayout, /icons:/);
  // No duplicate implementations in portal layout
  const portalLayout = await read("src/app/(portal)/layout.tsx");
  assert.doesNotMatch(portalLayout, /icons:/);
  // Check that icon URL is remote and exact
  assert.ok(rootLayout.includes("https://res.cloudinary.com/dnhwhex3n/image/upload/v1790298242/bcf111fadf0920b14530e01d94c9af81-removebg-preview_cypsb5.png"));
});
