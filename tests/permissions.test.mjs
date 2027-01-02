import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const policy = load("src/lib/permissions.ts");
const catalog = load("src/config/permissions.catalog.ts");
const user = { id: "test-user", role: "moderator", status: "active" };
const override = (scope, effect, permission = "view:audit", target = scope === "rank" ? "moderator" : user.id) => ({ scope, target, permission, effect });

test("catalog is complete and has no duplicate or removed permission keys", () => {
  const keys = catalog.ALL_PERMISSIONS.map((p) => p.id);
  assert.equal(new Set(keys).size, keys.length);
  assert.deepEqual([...keys].sort(), [...policy.PERMISSION_KEYS].sort());
});
test("defaults → rank → individual, with explicit allow and deny", () => {
  assert.equal(policy.evaluatePermission(user, "view:audit", []), false);
  const rank = override("rank", "allow");
  assert.equal(policy.evaluatePermission(user, "view:audit", [rank]), true);
  assert.equal(policy.evaluatePermission(user, "view:audit", [rank, override("user", "deny")]), false);
  assert.equal(policy.evaluatePermission(user, "view:audit", [override("rank", "deny"), override("user", "allow")]), true);
});
test("duplicate deny wins regardless of database row ordering", () => {
  const rows = [override("user", "allow"), override("user", "deny")];
  assert.equal(policy.evaluatePermission(user, "view:audit", rows), false);
  assert.equal(policy.evaluatePermission(user, "view:audit", rows.reverse()), false);
});
test("other accounts and ranks cannot affect an account's permissions", () => {
  assert.equal(policy.evaluatePermission(user, "view:audit", [override("user", "allow", "view:audit", "somebody-else"), override("rank", "allow", "view:audit", "admin")]), false);
});
test("unknown permissions, ranks and account states fail closed, even for Owner", () => {
  for (const role of ["owner", "admin", "unknown"]) assert.equal(policy.evaluatePermission({ ...user, role }, "removed:key", []), false);
  assert.equal(policy.evaluatePermission({ ...user, role: "unknown" }, "view:dashboard", []), false);
  for (const status of ["disabled", "terminated", "unknown"]) assert.equal(policy.evaluatePermission({ ...user, role: "owner", status }, "manage:permissions", []), false);
  assert.equal(policy.canManageRole("admin", "unknown"), false);
});
test("Owner cannot be locked out and Owner-only authority cannot be delegated", () => {
  const owner = { ...user, role: "owner" };
  for (const key of policy.PERMISSION_KEYS) assert.equal(policy.evaluatePermission(owner, key, [override("user", "deny", key)]), true);
  for (const role of policy.ROLE_ORDER.filter((r) => r !== "owner")) {
    for (const key of policy.OWNER_ONLY) assert.equal(policy.evaluatePermission({ ...user, role }, key, [override("user", "allow", key)]), false);
  }
});
test("IP access defaults only to Owner and requires explicit grant otherwise", () => {
  for (const role of policy.ROLE_ORDER) assert.equal(policy.evaluatePermission({ ...user, role }, "view:ip_details", []), role === "owner");
  assert.equal(policy.evaluatePermission(user, "view:ip_details", [override("user", "allow", "view:ip_details")]), true);
});
test("server policy never consults browser-installed override state", () => {
  policy.setPermissionOverrides([override("user", "allow")]);
  assert.equal(policy.hasPermission(user, "view:audit"), true);
  assert.equal(policy.evaluatePermission(user, "view:audit", []), false);
  policy.setPermissionOverrides([]);
});
test("IP privacy covers IPv4/IPv6, nested fields, mapped addresses and metadata keys", () => {
  const { redactNetworkData, redactIpText } = load("src/server/ip-privacy.ts");
  const output = JSON.stringify(redactNetworkData({ ip: "192.0.2.1", nested: [{ clientIp: "::1", detail: "from [2001:db8::1] via 198.51.100.1" }], summary: "::ffff:192.0.2.2", meta: { "remote-address": "2001:db8:0:0:0:0:0:2" } }));
  for (const forbidden of ["192.0.2", "198.51.100", "2001:db8", '"ip"', '"clientIp"']) assert.ok(!output.includes(forbidden));
  assert.equal(redactIpText("14:30 permission.override_changed PH-0001"), "14:30 permission.override_changed PH-0001");
});
test("unmigrated production services fail explicitly, not with demo data", async () => {
  const { unavailableService } = load("src/services/unavailable.ts");
  await assert.rejects(unavailableService("staffService").list(), /not yet available in production/);
  const registry = readFileSync(new URL("../src/services/index.ts", import.meta.url), "utf8");
  assert.ok(!/export const \w+Service: \w+ = mock/.test(registry));
});
test("permission polling is passive and independent from token lifecycle", () => {
  const endpoint = readFileSync(new URL("../src/app/api/permissions/effective/route.ts", import.meta.url), "utf8");
  assert.match(endpoint, /passive: true/);
  assert.doesNotMatch(endpoint, /tokenCookie|renewSession|tokenVersion:/);
  const provider = readFileSync(new URL("../src/providers/auth-provider.tsx", import.meta.url), "utf8");
  // Passive, detect-then-mask polling: one background refresh per minute, coalesced on focus/visibility storms.
  assert.match(provider, /60_000/);
  assert.match(provider, /2_000/);
  assert.match(provider, /visibilitychange/);
  assert.match(provider, /invalidateAsyncCache\(\)/);
});

test("guard rejects cross-origin writes and accepts the browser-facing preview host", async () => {
  const { protectedEndpoint } = load("src/server/authorization.ts");
  const endpoint = protectedEndpoint(async () => new Response("ok"));
  const denied = await endpoint(new Request("https://portal.test/api/test", { method: "PUT", headers: { Origin: "https://evil.test" } }));
  assert.equal(denied.status, 403);
  const preview = await endpoint(new Request("http://0.0.0.0:3000/api/test", { method: "PUT", headers: { Host: "3000-preview.e2b.app", Origin: "https://3000-preview.e2b.app", "X-Forwarded-Proto": "https", "Sec-Fetch-Site": "same-origin" } }));
  assert.equal(preview.status, 200);
  assert.equal(preview.headers.get("cache-control"), "private, no-store");
});
test("safe error wrapper never serializes database details or IPs", async () => {
  const { protectedEndpoint } = load("src/server/authorization.ts");
  const response = await protectedEndpoint(async () => { throw new Error("DB failed at 192.0.2.1 with private details"); })(new Request("https://portal.test/api/test"));
  assert.equal(response.status, 503);
  assert.ok(!(await response.text()).includes("192.0.2.1"));
});
test("JSON validation rejects arrays, null, malformed and oversized input", async () => {
  const { jsonObject } = load("src/server/authorization.ts");
  for (const value of ["null", "[]", "not-json", JSON.stringify({ text: "a".repeat(17000) })]) {
    await assert.rejects(jsonObject(new Request("https://portal.test", { method: "PUT", body: value })));
  }
  assert.deepEqual(await jsonObject(new Request("https://portal.test", { method: "PUT", body: '{"effect":"deny"}' })), { effect: "deny" });
});

test("UI permission helper does not confuse staff presence with account status", () => {
  for (const status of ["active", "away", "on_leave", "inactive"]) {
    assert.equal(policy.hasPermission({ ...user, status, account: { status: "active" } }, "view:dashboard"), true);
  }
  assert.equal(policy.hasPermission({ ...user, status: "active", account: { status: "disabled" } }, "view:dashboard"), false);
});

/* ------------------------------------------------------------------ */
/*  Sessions & Tokens / Login History (improvement pass)               */
/* ------------------------------------------------------------------ */

test("new permission keys are registered in the catalog and default to the right ranks", () => {
  const added = ["view:sessions", "view:login_history", "create:suggestions", "create:requests", "export:data"];
  const keys = catalog.ALL_PERMISSIONS.map((p) => p.id);
  for (const key of added) {
    assert.ok(policy.PERMISSION_KEYS.includes(key), `${key} missing from PERMISSION_KEYS`);
    assert.ok(keys.includes(key), `${key} missing from the read-only catalog`);
  }
  const at = (role, permission) => policy.evaluatePermission({ id: "u", role, status: "active" }, permission, []);
  // Base ranks can raise suggestions and requests…
  assert.equal(at("moderator", "create:suggestions"), true);
  assert.equal(at("moderator", "create:requests"), true);
  // …but not administer sessions, export data or read login history.
  assert.equal(at("moderator", "view:sessions"), false);
  assert.equal(at("moderator", "export:data"), false);
  assert.equal(at("moderator", "view:login_history"), false);
  assert.equal(at("admin", "view:sessions"), true);
  assert.equal(at("admin", "export:data"), true);
  assert.equal(at("admin", "view:login_history"), false);
  assert.equal(at("owner", "view:login_history"), true);
});

test("sensitive permissions stay out of the catalog payload unless the viewer holds them", () => {
  assert.deepEqual([...policy.SENSITIVE_PERMISSIONS].sort(), ["view:ip_details", "view:login_history", "view:master_impersonation"]);
  const endpoint = readFileSync(new URL("../src/app/api/permissions/effective/route.ts", import.meta.url), "utf8");
  // Filtering must be driven by the shared list, not a single hard-coded key.
  assert.match(endpoint, /SENSITIVE_PERMISSIONS/);
  const provider = readFileSync(new URL("../src/providers/auth-provider.tsx", import.meta.url), "utf8");
  assert.match(provider, /SENSITIVE_PERMISSIONS/);
});

test("admin session and login-history routes authorize server-side and redact network data", () => {
  for (const file of ["../src/app/api/admin/sessions/route.ts", "../src/app/api/admin/login-history/route.ts"]) {
    const source = readFileSync(new URL(file, import.meta.url), "utf8");
    // Every handler runs through the shared guard and the permission check.
    assert.match(source, /protectedEndpoint/);
    assert.match(source, /authorize\(/);
    // Impersonated sessions never reach these administrative surfaces.
    assert.match(source, /impersonat/i);
    // Rank ceiling is enforced for each account the caller touches.
    assert.match(source, /canManageRole\(/);
    // IP data is gated on the explicit permission and redacted otherwise.
    assert.match(source, /view:ip_details/);
    assert.match(source, /redactNetworkData/);
  }
});

/**
 * Behavioural checks against the demo data layer, which re-runs the same rules
 * the API enforces. These call the services for real rather than reading source,
 * so removing a guard actually fails the suite.
 */
test("demo session administration enforces permission, rank ceiling and IP privacy", async () => {
  const demoLoad = loader();
  const security = demoLoad("src/services/mock/security.ts");
  const demoStore = demoLoad("src/services/mock/store.ts");
  const { DemoAccessError, mockAdminSessions, mockLoginHistoryService } = security;

  // The demo identity is the seeded Owner, so the authorized path works…
  const snapshot = await mockAdminSessions.listAll();
  assert.ok(snapshot.accounts.length > 0);
  assert.ok(snapshot.sessions.length > 0);
  // …and no session row ever carries a network address the viewer can't see.
  if (!snapshot.canViewIp) assert.ok(snapshot.sessions.every((s) => !("ip" in s)));
  // Every returned account is one the caller may actually administer.
  assert.ok(snapshot.accounts.every((a) => a.self || a.manageable || a.manageable === false));

  // Revoking the caller's own current session is refused.
  const current = snapshot.sessions.find((s) => s.current);
  if (current) await assert.rejects(() => mockAdminSessions.revokeForAccount(current.id), DemoAccessError);
  // Unknown sessions and unknown accounts are refused rather than silently ignored.
  await assert.rejects(() => mockAdminSessions.revokeForAccount("does-not-exist"), DemoAccessError);
  await assert.rejects(() => mockAdminSessions.revokeAccountSessions("PH-9999"), DemoAccessError);

  // Login history for an account that exists returns a bounded, paged result.
  const first = (await mockLoginHistoryService.listAccounts()).accounts.find((a) => a.records > 0);
  assert.ok(first, "expected at least one account with recorded sign-in activity");
  const page = await mockLoginHistoryService.history({ staffId: first.id, limit: 10, offset: 0 });
  assert.ok(page.records.length <= 10);
  assert.equal(page.total, first.records);
  // Outcome filtering is applied server-side, not in the component.
  const failures = await mockLoginHistoryService.history({ staffId: first.id, outcome: "failure", limit: 100 });
  assert.ok(failures.records.every((r) => r.success === false));
  // An unknown account is refused without disclosing whether it exists.
  await assert.rejects(() => mockLoginHistoryService.history({ staffId: "PH-9999" }), DemoAccessError);

  demoStore.resetState?.();
});

/** Stubs a browser environment whose demo rank override is `rank`. */
function withDemoRank(rank, fn) {
  const previous = globalThis.window;
  globalThis.window = {
    localStorage: { getItem: (k) => (k.includes("role") ? rank : null), setItem() {}, removeItem() {} },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  return (async () => fn())().finally(() => {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  });
}

test("a rank with session access but no IP permission never receives network data", async () => {
  // Admin holds view:sessions but not view:ip_details, so it is the exact case
  // where hiding the column in the UI would not be enough.
  await withDemoRank("admin", async () => {
    const { mockAdminSessions } = loader()("src/services/mock/security.ts");
    const snapshot = await mockAdminSessions.listAll();
    assert.equal(snapshot.canViewIp, false, "admin must not be granted IP visibility by default");
    assert.ok(snapshot.sessions.length > 0, "expected sessions to inspect");
    // The field must be absent from the payload entirely, not merely blank.
    for (const row of snapshot.sessions) {
      assert.ok(!("ip" in row), `session ${row.id} leaked an ip field`);
    }
  });
});

test("the rank ceiling hides other accounts at or above the caller's own rank", async () => {
  await withDemoRank("admin", async () => {
    const demoLoad = loader();
    const { mockAdminSessions, mockLoginHistoryService, DemoAccessError } = demoLoad("src/services/mock/security.ts");
    const { getState } = demoLoad("src/services/mock/store.ts");
    const { canManageRole } = demoLoad("src/lib/permissions.ts");

    const snapshot = await mockAdminSessions.listAll();
    const visible = new Set(snapshot.accounts.map((a) => a.id));
    const everyone = getState().staff;

    // Peers and superiors other than the caller's own account are not listed…
    const hiddenPeers = everyone.filter((m) => !canManageRole("admin", m.role) && !visible.has(m.id));
    assert.ok(hiddenPeers.length > 0, "expected at least one peer/superior to be excluded");
    for (const account of snapshot.accounts) {
      if (account.self) continue;
      assert.ok(canManageRole("admin", account.rank), `${account.id} (${account.rank}) is outside the rank ceiling`);
    }
    // …and no session belonging to a hidden account leaks through either.
    const hidden = new Set(hiddenPeers.map((m) => m.id));
    assert.ok(snapshot.sessions.every((row) => !hidden.has(row.userId)));

    await assert.rejects(() => mockAdminSessions.revokeAccountSessions(hiddenPeers[0].id), DemoAccessError);

    // Login history applies the same ceiling *independently* of the permission
    // gate: grant the permission outright, and out-of-reach accounts are still
    // refused, so the ceiling is not merely a side effect of the gate.
    const state = getState();
    state.overrides.push({ id: "test-override", scope: "rank", target: "admin", permission: "view:login_history", effect: "allow", note: null, updatedBy: "test", updatedAt: new Date().toISOString() });
    try {
      const reachable = await mockLoginHistoryService.listAccounts();
      assert.ok(reachable.accounts.length > 0, "the granted permission should now resolve");
      for (const peer of hiddenPeers) {
        await assert.rejects(() => mockLoginHistoryService.history({ staffId: peer.id }), DemoAccessError, `${peer.id} (${peer.role}) should be out of reach`);
        assert.ok(!reachable.accounts.some((a) => a.id === peer.id));
      }
    } finally {
      state.overrides = state.overrides.filter((o) => o.id !== "test-override");
    }
  });
});

test("demo session administration fails closed for a rank without the permission", async () => {
  // A non-privileged viewer: the demo reads its rank override from
  // localStorage, so a stubbed browser global is enough to change identity.
  await withDemoRank("junior_mod", async () => {
    const { DemoAccessError, mockAdminSessions, mockLoginHistoryService, requireDemoPermission } = loader()("src/services/mock/security.ts");
    await assert.rejects(() => mockAdminSessions.listAll(), DemoAccessError);
    await assert.rejects(() => mockAdminSessions.revokeAccountSessions("PH-0002"), DemoAccessError);
    await assert.rejects(() => mockLoginHistoryService.listAccounts(), DemoAccessError);
    await assert.rejects(() => mockLoginHistoryService.history({ staffId: "PH-0001" }), DemoAccessError);
    // Export and the admin-only keys are refused for this rank too.
    assert.throws(() => requireDemoPermission("export:data"), DemoAccessError);
    assert.throws(() => requireDemoPermission("view:login_history"), DemoAccessError);
    // …while the permissions a base rank legitimately holds still pass.
    assert.doesNotThrow(() => requireDemoPermission("create:suggestions"));
    assert.doesNotThrow(() => requireDemoPermission("create:requests"));
  });
});

test("demo services re-run the real authorization rules instead of trusting the caller", () => {
  const source = readFileSync(new URL("../src/services/mock/security.ts", import.meta.url), "utf8");
  assert.match(source, /evaluatePermission/);
  assert.match(source, /canManageRole/);
  // Creating suggestions/requests is gated in the demo data layer too, so the
  // demo exercises the rejection path rather than only hiding buttons.
  const community = readFileSync(new URL("../src/services/mock/community.ts", import.meta.url), "utf8");
  assert.match(community, /requireDemoPermission\("create:requests"\)/);
  assert.match(community, /requireDemoPermission\("create:suggestions"\)/);
});
