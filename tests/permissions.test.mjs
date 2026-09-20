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
  assert.match(provider, /15_000/);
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
