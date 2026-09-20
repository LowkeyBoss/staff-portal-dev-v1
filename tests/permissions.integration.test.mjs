import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { loader } from "./helpers/load-ts.mjs";

const url = process.env.TEST_DATABASE_URL;

test("PostgreSQL: authoritative permissions, privacy, live sessions and concurrent governance edits", { skip: !url }, async (t) => {
  // Opt-in ONLY. Never read DATABASE_URL or any .env file. Require a disposable DB.
  assert.match(new URL(url).pathname, /^\/phase4_test[a-zA-Z0-9_]*$/);
  const schemaName = `phase4_test_${randomUUID().replaceAll("-", "")}`;
  const pool = new pg.Pool({ connectionString: url, options: `-c search_path=${schemaName},public` });
  await pool.query(`CREATE SCHEMA "${schemaName}"`);
  const env = { NEXT_PUBLIC_APP_ENV: "production", AUTH_SECRET: randomUUID() + randomUUID() };
  const db = drizzle(pool);
  const load = loader({ env, stubs: { "@/db": { getDb: () => db } } });
  try {
    const schema = load("src/db/schema.ts");
    const ddl = await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema));
    for (const statement of ddl) await pool.query(statement.replaceAll('"public".', `"${schemaName}".`));
    const auth = load("src/server/auth.ts");
    const endpoints = {
      permissions: load("src/app/api/permissions/route.ts"),
      effective: load("src/app/api/permissions/effective/route.ts"),
      targets: load("src/app/api/permissions/targets/route.ts"),
      audit: load("src/app/api/audit/route.ts"),
      sessions: load("src/app/api/auth/sessions/route.ts"),
      impersonation: load("src/app/api/auth/impersonation/route.ts"),
      password: load("src/app/api/auth/password/route.ts"),
      login: load("src/app/api/auth/login/route.ts"),
    };
    const accounts = {};
    const tokens = {};
    for (const rank of ["owner", "admin", "moderator", "junior_mod"]) {
      [accounts[rank]] = await db.insert(schema.staffAccounts).values({ id: rank, modId: `TEST-${rank}`, username: `test-${rank}`, displayName: `Test ${rank}`, rank, passwordHash: auth.hashPassword("TestOnlyPassword123") }).returning();
      tokens[rank] = (await auth.createSession(accounts[rank], { device: "Test device", location: "Unknown", ip: "192.0.2.55" })).token;
    }
    function request(rank, method = "GET", body, revision, cookie = "") {
      return new Request("https://portal.test/api/test", { method, headers: { ...(rank ? { Cookie: `ph_token=${tokens[rank]}; ${cookie}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}), ...(revision ? { "If-Match": revision } : {}) }, body: body ? JSON.stringify(body) : undefined });
    }
    const effective = async (rank, cookie) => {
      const response = await endpoints.effective.GET(request(rank, "GET", undefined, undefined, cookie));
      assert.equal(response.status, 200); return response.json();
    };
    async function edit(input, revision) {
      revision ??= (await (await endpoints.permissions.GET(request("owner"))).json()).revision;
      return endpoints.permissions.PUT(request("owner", "PUT", input, revision));
    }
    const grant = (permission, effect = "allow", target = "moderator") => ({ scope: "user", target, permission, effect });

    await t.test("unauthenticated and forged client roles/actor IDs cannot administer permissions", async () => {
      assert.equal((await endpoints.permissions.GET(request(null))).status, 401);
      assert.equal((await endpoints.permissions.PUT(request("admin", "PUT", { ...grant("manage:permissions"), actorId: "owner", rank: "owner" }))).status, 403);
      assert.equal((await endpoints.targets.GET(request("moderator"))).status, 403);
    });
    await t.test("unknown keys, Owner delegation, malformed bodies and invalid targets are rejected", async () => {
      for (const input of [grant("removed:key"), grant("manage:permissions"), grant("view:audit", "allow", "owner"), { ...grant("view:audit"), scope: "unknown" }]) assert.equal((await edit(input)).status, 400);
      assert.equal((await edit(grant("view:audit", "allow", "missing"))).status, 404);
      assert.equal((await endpoints.permissions.PUT(new Request("https://portal.test/api/test", { method: "PUT", headers: { Cookie: `ph_token=${tokens.owner}` }, body: "null" }))).status, 400);
    });
    await t.test("permission writes persist and audit atomically without rotating or revoking sessions", async () => {
      const before = await pool.query("select token_version from staff_accounts where id='moderator'");
      assert.equal((await edit(grant("view:audit"))).status, 200);
      assert.ok((await effective("moderator")).permissions.includes("view:audit"));
      assert.equal((await pool.query("select token_version from staff_accounts where id='moderator'")).rows[0].token_version, before.rows[0].token_version);
      assert.equal((await pool.query("select count(*)::int as n from auth_sessions where revoked_at is not null")).rows[0].n, 0);
      assert.ok((await pool.query("select count(*)::int as n from audit_logs where action='permission.override_changed'")).rows[0].n >= 1);
    });
    await t.test("passive polling does not touch idle time, renew or change cookies", async () => {
      await pool.query("update auth_sessions set last_active_at=now()-interval '5 minutes' where user_id='moderator'");
      const before = (await pool.query("select last_active_at from auth_sessions where user_id='moderator'")).rows[0].last_active_at;
      const response = await endpoints.effective.GET(request("moderator"));
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal((await pool.query("select last_active_at from auth_sessions where user_id='moderator'")).rows[0].last_active_at.getTime(), before.getTime());
    });
    await t.test("IP redaction is server-side across fields; catalog omits unavailable IP permission", async () => {
      await db.insert(schema.auditLogs).values({ id: "ip-fixture", actorName: "Test actor", action: "auth.login", summary: "Source 192.0.2.77", detail: "Remote [2001:db8::1]", ip: "198.51.100.12", meta: { ip: "203.0.113.4" } });
      const member = await endpoints.audit.GET(request("moderator"));
      const text = await member.text();
      for (const value of ['"ip"', "192.0.2.77", "2001:db8::1", "198.51.100.12", "203.0.113.4"]) assert.ok(!text.includes(value));
      assert.ok(!JSON.stringify((await effective("moderator")).catalog).includes("view:ip_details"));
      assert.ok((await (await endpoints.audit.GET(request("owner"))).text()).includes("198.51.100.12"));
      assert.equal((await edit(grant("view:ip_details"))).status, 200);
      assert.ok((await (await endpoints.audit.GET(request("moderator"))).text()).includes("198.51.100.12"));
      assert.equal((await edit(grant("view:ip_details", "deny"))).status, 200);
      assert.ok(!(await (await endpoints.audit.GET(request("moderator"))).text()).includes("198.51.100.12"));
    });
    await t.test("revocation affects the SAME token and next API call without logout", async () => {
      const tokenBefore = tokens.moderator;
      const oldRevision = (await effective("moderator")).revision;
      assert.equal((await edit(grant("view:audit", "deny"))).status, 200);
      const next = await effective("moderator");
      assert.notEqual(next.revision, oldRevision);
      assert.ok(!next.permissions.includes("view:audit"));
      assert.equal((await endpoints.audit.GET(request("moderator"))).status, 403);
      assert.equal(tokens.moderator, tokenBefore);
      assert.equal((await auth.resolveSession(tokenBefore)).ok, true);
    });
    await t.test("concurrent writes reject stale revision rather than silently losing updates", async () => {
      const revision = (await (await endpoints.permissions.GET(request("owner"))).json()).revision;
      const results = await Promise.all([edit(grant("view:analytics"), revision), edit(grant("view:mentorship"), revision)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    });
    await t.test("audit failure rolls back permission edits", async () => {
      await pool.query("alter table audit_logs add constraint fail_test_audit check (action <> 'permission.override_changed') not valid");
      assert.equal((await edit(grant("view:birthdays", "deny"))).status, 503);
      assert.ok((await effective("moderator")).permissions.includes("view:birthdays"));
      await pool.query("alter table audit_logs drop constraint fail_test_audit");
    });
    await t.test("administration requires current permissions AND resource rank ceiling", async () => {
      assert.equal((await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "owner", status: "disabled" }))).status, 403);
      assert.equal((await edit(grant("manage:account_status", "deny", "admin"))).status, 200);
      assert.equal((await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "moderator", status: "disabled" }))).status, 403);
      assert.equal((await edit(grant("manage:account_status"))).status, 200);
      assert.equal((await endpoints.sessions.PATCH(request("moderator", "PATCH", { staffId: "junior_mod", status: "disabled" }))).status, 403);
      await edit(grant("manage:account_status", "allow", "admin"));
      await pool.query("update staff_accounts set discord_id='109999999999999999' where id='junior_mod'");
      const grantResponse = await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "junior_mod", status: "disabled", reason: "Review 192.0.2.33" }));
      assert.equal(grantResponse.status, 200);
      const granted = await grantResponse.json();
      assert.ok(granted.user.discordId && granted.user.accountStatus === "disabled");
      await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "junior_mod", status: "active" }));
      await edit(grant("view:sensitive_info", "deny", "admin"));
      const denied = await (await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "junior_mod", status: "disabled", reason: "Review 192.0.2.33" }))).json();
      assert.equal(denied.user.discordId, null);
      await endpoints.sessions.PATCH(request("admin", "PATCH", { staffId: "junior_mod", status: "active" }));
      await edit(grant("view:sensitive_info", "allow", "admin"));
    });
    await t.test("impersonation is read-only, constrained and revalidated after revocation", async () => {
      const start = await endpoints.impersonation.POST(request("admin", "POST", { staffId: "moderator" }));
      assert.equal(start.status, 200);
      const cookie = start.headers.get("set-cookie").split(";")[0];
      assert.equal((await endpoints.sessions.POST(request("admin", "POST", { others: true }, undefined, cookie))).status, 403);
      assert.equal((await endpoints.password.POST(request("admin", "POST", { current: "TestOnlyPassword123", next: "TestOnlyPassword456" }, undefined, cookie))).status, 403);
      assert.equal((await endpoints.permissions.PUT(request("admin", "PUT", grant("view:audit"), undefined, cookie))).status, 403);
      const snapshot = await effective("admin", cookie);
      assert.ok(snapshot.permissions.every((p) => p.startsWith("view:") && p !== "view:ip_details"));
      assert.equal((await edit(grant("view:impersonation", "deny", "admin"))).status, 200);
      assert.equal((await effective("admin", cookie)).invalidImpersonation, true);
      assert.equal((await endpoints.impersonation.DELETE(request("admin", "DELETE", undefined, undefined, cookie))).status, 200);
    });
    await t.test("current rank is authoritative even while token claims retain the previous rank", async () => {
      // Earlier administration subtests rotated this account's token version; use a fresh session.
      const [juniorAccount] = (await db.select().from(schema.staffAccounts)).filter((r) => r.id === "junior_mod");
      tokens.junior_mod = (await auth.createSession(juniorAccount, { device: "Test device", location: "Unknown", ip: null })).token;
      const tokenBefore = tokens.junior_mod;
      assert.ok(!(await effective("junior_mod")).permissions.includes("manage:sessions"));
      await pool.query("update staff_accounts set rank='admin' where id='junior_mod'");
      const snapshot = await effective("junior_mod");
      assert.equal(snapshot.user.rank, "admin");
      assert.ok(snapshot.permissions.includes("manage:sessions"));
      assert.equal(tokens.junior_mod, tokenBefore);
      await pool.query("update staff_accounts set rank='junior_mod' where id='junior_mod'");
    });
    await t.test("unchanged effective permissions preserve the Owner's screen revision", async () => {
      const before = await effective("owner");
      assert.equal((await edit(grant("view:calendar", "deny"))).status, 200);
      assert.equal((await effective("owner")).revision, before.revision);
    });
    await t.test("blocked-account responses redact IPs and malformed login bodies are rejected", async () => {
      await pool.query("update staff_accounts set status='disabled', status_reason='Review source 192.0.2.90 and [2001:db8::10]' where id='moderator'");
      const blocked = await endpoints.effective.GET(request("moderator"));
      assert.equal(blocked.status, 401);
      assert.ok(!(await blocked.text()).includes("192.0.2.90"));
      const login = await endpoints.login.POST(request(null, "POST", { identifier: "test-moderator", password: "TestOnlyPassword123" }));
      assert.equal(login.status, 403);
      const text = await login.text();
      assert.ok(!text.includes("192.0.2.90") && !text.includes("2001:db8::10"));
      assert.equal((await endpoints.login.POST(request(null, "POST", { identifier: {}, password: [] }))).status, 400);
      await pool.query("update staff_accounts set status='active', status_reason=null where id='moderator'");
    });
    await t.test("status, first-password change, and idle timeout fail closed", async () => {
      await pool.query("update staff_accounts set must_change_password=true where id='admin'");
      assert.equal((await endpoints.sessions.POST(request("admin", "POST", { others: true }))).status, 403);
      assert.equal((await endpoints.password.POST(request("admin", "POST", { current: "TestOnlyPassword123", next: "TestOnlyPassword456" }))).status, 200);
      for (const status of ["disabled", "terminated", "unrecognized"]) {
        await pool.query("update staff_accounts set status=$1 where id='moderator'", [status]);
        assert.equal((await endpoints.effective.GET(request("moderator"))).status, 401);
      }
      await pool.query("update staff_accounts set status='active' where id='moderator'");
      await pool.query("update auth_sessions set last_active_at=now()-interval '2 hours' where user_id='moderator'");
      assert.equal((await endpoints.effective.GET(request("moderator"))).status, 401);
    });
  } finally {
    // Only this uniquely generated disposable schema is removed, never existing data.
    await pool.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await pool.end();
  }
});
