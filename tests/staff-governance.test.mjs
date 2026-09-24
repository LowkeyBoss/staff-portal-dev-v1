import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { newDb, DataType } from "pg-mem";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { loader } from "./helpers/load-ts.mjs";

/** Real production route/auth/Drizzle code against an isolated SQL database.
 * pg-mem lacks pg's type parser and array rowMode; adapt only its driver output.
 * PostgreSQL-specific migration/rollback checks run separately with TEST_DATABASE_URL. */
async function makeHarness() {
  const memory = newDb();
  memory.public.registerFunction({ name: "clock_timestamp", returns: DataType.timestamptz, implementation: () => new Date() });
  // In-memory SQL has no advisory locks; PostgreSQL exercises real serialization
  // in the opt-in permissions integration suite.
  memory.public.registerFunction({ name: "pg_advisory_xact_lock", args: [DataType.integer, DataType.integer], returns: DataType.integer, implementation: () => 1 });
  const { Pool, Client } = memory.adapters.createPg();
  for (const Driver of [Pool, Client]) {
    const query = Driver.prototype.query;
    Driver.prototype.query = async function (config, values, callback) {
      if (typeof config !== "object" || (!config.types && !config.rowMode)) return query.call(this, config, values, callback);
      const { types: _types, rowMode, ...withoutUnsupportedOptions } = config;
      const result = await query.call(this, withoutUnsupportedOptions, values, callback);
      if (rowMode === "array") result.rows = result.rows.map((row) => Object.values(row));
      return result;
    };
  }
  const pool = new Pool();
  const db = drizzle(pool);
  const load = loader({ env: { NEXT_PUBLIC_APP_ENV: "production", AUTH_SECRET: `test-only-${randomUUID()}-${randomUUID()}` }, stubs: { "@/db": { getDb: () => db } } });
  const schema = load("src/db/schema.ts");
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pool.query(ddl);
  const auth = load("src/server/auth.ts");
  const routes = {
    records: load("src/app/api/staff-records/route.ts"),
    history: load("src/app/api/staff/history/route.ts"),
    changelog: load("src/app/api/changelogs/route.ts"),
    legacyRecords: load("src/app/api/records/route.ts"),
    permissions: load("src/app/api/permissions/route.ts"),
    renew: load("src/app/api/auth/session/renew/route.ts"),
  };
  const tokens = {};
  for (const rank of ["owner", "admin", "senior_mod", "moderator", "junior_mod"]) {
    const [account] = await db.insert(schema.staffAccounts).values({
      id: rank, modId: `TEST-${rank}`, username: `test-${rank}`, displayName: `Test ${rank}`,
      rank, passwordHash: auth.hashPassword("TestOnlyPassword123!"),
    }).returning();
    tokens[rank] = (await auth.createSession(account, { device: "Test device", location: "Test", ip: "192.0.2.99" })).token;
  }
  function request(rank, path, method = "GET", body, extras = {}) {
    return new Request(`https://portal.test${path}`, {
      method,
      headers: {
        ...(rank ? { Cookie: `ph_token=${tokens[rank]}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}), ...extras,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function response(route, method, rank, path, body, extras) {
    const res = await route[method](request(rank, path, method, body, extras));
    return { status: res.status, data: await res.json(), headers: res.headers };
  }
  async function permission(rank, permission, effect = "allow") {
    const revision = (await response(routes.permissions, "GET", "owner", "/api/permissions")).data.revision;
    return response(routes.permissions, "PUT", "owner", "/api/permissions", { scope: "user", target: rank, permission, effect }, { "If-Match": revision });
  }
  return { db, pool, schema, auth, routes, tokens, request, response, permission };
}

test("date-only history keeps its actual calendar day and year even in a negative timezone", () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = "America/Los_Angeles";
    const { timelineYear, timelineDateLabel } = loader({ stubs: { "./icon": { MetaIcon: () => null } } })("src/components/ui/timeline.tsx");
    const dateOnly = { date: "2024-01-01T00:00:00.000Z", showTime: false };
    assert.equal(timelineYear(dateOnly), 2024);
    assert.equal(timelineDateLabel(dateOnly), "Jan 1, 2024");
    assert.equal(timelineYear({ ...dateOnly, showTime: true }), 2023, "precise instants still use local time");
  } finally {
    if (previous === undefined) delete process.env.TZ;
    else process.env.TZ = previous;
  }
});

test("production governance: private records, history, permissions, timestamped log and session renewal", async (t) => {
  const h = await makeHarness();
  const { db, schema, routes, response: run, permission, tokens } = h;
  const secret = "restricted note 6350187 should never appear in a profile or audit summary";
  const record = { staffId: "moderator", type: "formal_warning", title: "Internal conduct record", severity: "high", description: secret, internalNotes: `confidential ${secret}`, occurredAt: "2024-04-11T08:25:00.000Z", followUpAt: "2024-05-01" };
  const history = { staffId: "moderator", type: "award", title: "Award", description: "Recognition", icon: "historyMilestone", date: "2023-11-12", timeKnown: false, reference: null, metadata: null };
  let recordId;
  let eventId;
  try {
    await t.test("permission gates and rank ceilings work on reads, writes and grants", async () => {
      assert.equal((await run(routes.records, "GET", null, "/api/staff-records")).status, 401);
      assert.equal((await run(routes.records, "GET", "moderator", "/api/staff-records")).status, 403);
      assert.equal((await run(routes.history, "GET", "moderator", "/api/staff/history")).status, 403);
      assert.equal((await run(routes.records, "GET", "admin", "/api/staff-records?staffId=admin")).status, 403);
      assert.equal((await run(routes.records, "POST", "admin", "/api/staff-records", { ...record, staffId: "owner" })).status, 403);
      assert.equal((await run(routes.history, "POST", "senior_mod", "/api/staff/history", history)).status, 403);
      assert.equal((await run(routes.records, "GET", "senior_mod", "/api/staff-records")).status, 403);
      assert.equal((await permission("senior_mod", "view:staff_records")).status, 200);
      assert.equal((await permission("senior_mod", "create:staff_records")).status, 200);
      assert.equal((await run(routes.records, "GET", "senior_mod", "/api/staff-records?staffId=owner")).status, 403);
      assert.equal((await run(routes.records, "POST", "senior_mod", "/api/staff-records", { ...record, staffId: "senior_mod" })).status, 403);
      assert.equal((await run(routes.records, "POST", "senior_mod", "/api/staff-records", { ...record, staffId: "admin" })).status, 403);
      assert.equal((await run(routes.records, "POST", "senior_mod", "/api/staff-records", record)).status, 201);
      assert.equal((await permission("senior_mod", "view:staff_records", "deny")).status, 200);
      assert.equal((await run(routes.records, "GET", "senior_mod", "/api/staff-records")).status, 403);
      assert.equal((await run(routes.records, "POST", "senior_mod", "/api/staff-records", record)).status, 403, "a create grant never bypasses the view gate");
    });

    await t.test("impersonation never exposes restricted records and never allows history mutations", async () => {
      const marker = h.auth.impersonationCookie("senior_mod", "owner").split(";")[0];
      const headers = { Cookie: `ph_token=${tokens.owner}; ${marker}` };
      assert.equal((await run(routes.records, "GET", "owner", "/api/staff-records", undefined, headers)).status, 403);
      assert.equal((await run(routes.records, "POST", "owner", "/api/staff-records", record, headers)).status, 403);
      assert.equal((await run(routes.history, "GET", "owner", "/api/staff/history", undefined, headers)).status, 200);
      assert.equal((await run(routes.history, "POST", "owner", "/api/staff/history", history, headers)).status, 403);
      // The older warning endpoint has a self-service exception. It must not
      // treat an impersonated Admin's real identity as the viewed member.
      assert.equal((await run(routes.legacyRecords, "POST", "owner", "/api/records", {
        staffId: "admin", kind: "warning", severity: "verbal", title: "Private actor warning", body: "For the Admin's own acknowledgement",
      })).status, 200);
      const adminMarker = h.auth.impersonationCookie("senior_mod", "admin").split(";")[0];
      const adminHeaders = { Cookie: `ph_token=${tokens.admin}; ${adminMarker}` };
      assert.equal((await run(routes.legacyRecords, "GET", "admin", "/api/records?staffId=admin", undefined, adminHeaders)).status, 403);
    });

    await t.test("restricted record lifecycle is audited, but never leaks into legacy records or history", async () => {
      const bad = await run(routes.records, "POST", "owner", "/api/staff-records", { ...record, type: "__proto__" });
      assert.equal(bad.status, 400);
      const created = await run(routes.records, "POST", "owner", "/api/staff-records", record);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      recordId = created.data.record.id;
      assert.equal(created.data.record.status, "open");
      assert.equal((await run(routes.records, "GET", "admin", "/api/staff-records?staffId=moderator")).data.records.length, 2);
      await db.insert(schema.staffRecords).values({ id: "owner-legacy-note", staffId: "owner", kind: "note", title: "Legacy owner note", body: "Legacy private details", createdBy: "owner" });
      assert.equal((await routes.legacyRecords.GET(h.request("admin", "/api/records?staffId=owner"))).status, 403, "the older records API also enforces the rank ceiling");
      const adminList = await routes.legacyRecords.GET(h.request("admin", "/api/records"));
      assert.ok(!(await adminList.text()).includes("Legacy private details"));
      const legacy = await routes.legacyRecords.GET(h.request("owner", "/api/records?staffId=moderator"));
      assert.equal(legacy.status, 200);
      assert.ok(!(await legacy.text()).includes(secret), "new internal records never appear in the old profile workflow");
      const timeline = await run(routes.history, "GET", "admin", "/api/staff/history?staffId=moderator");
      assert.ok(!JSON.stringify(timeline.data).includes(secret));
      const crossOrigin = await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "resolve", resolution: "Handled" }, { Origin: "https://attacker.test" });
      assert.equal(crossOrigin.status, 403);
      assert.equal((await run(routes.records, "PATCH", "admin", "/api/staff-records", { id: recordId, action: "edit", ...record, staffId: "owner" })).status, 403);
      assert.equal((await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "edit", ...record, title: "Updated title" })).status, 200);
      const resolved = await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "resolve", resolution: "Follow-up complete" });
      assert.equal(resolved.status, 200, JSON.stringify(resolved.data));
      assert.equal(resolved.data.record.status, "resolved");
      assert.equal((await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "resolve", resolution: "again" })).status, 409);
      assert.equal((await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "archive" })).data.record.status, "archived");
      assert.equal((await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "edit", ...record })).status, 409);
      assert.equal((await run(routes.records, "PATCH", "owner", "/api/staff-records", { id: recordId, action: "restore" })).data.record.status, "resolved");
      assert.equal((await run(routes.records, "DELETE", "owner", `/api/staff-records?id=${recordId}`)).status, 200);
      assert.equal((await run(routes.records, "GET", "owner", `/api/staff-records?staffId=moderator`)).data.records.some((row) => row.id === recordId), false);
      const logs = await db.select().from(schema.auditLogs);
      assert.ok(logs.some((entry) => entry.action === "staff.internal_record_created"));
      assert.ok(logs.some((entry) => entry.action === "staff.internal_record_deleted"));
      assert.ok(logs.some((entry) => entry.action === "staff.internal_records_viewed"));
      assert.ok(!JSON.stringify(logs).includes(secret), "audit summaries may not include sensitive record text");
    });

    await t.test("history uses actual event dates, preserves date-only precision, filters archives, and previews the full staff timeline", async () => {
      const old = await run(routes.history, "POST", "admin", "/api/staff/history", history);
      assert.equal(old.status, 201, JSON.stringify(old.data));
      eventId = old.data.event.id;
      assert.equal(old.data.event.timeKnown, false);
      assert.equal(old.data.event.date, "2023-11-12T00:00:00.000Z");
      assert.equal((await run(routes.history, "POST", "admin", "/api/staff/history", { ...history, title: "Most recent", date: "2025-03-20T12:45:00.000Z", timeKnown: true })).status, 201);
      assert.equal((await run(routes.history, "POST", "admin", "/api/staff/history", { ...history, title: "Middle date", date: "2024-06-16", timeKnown: false })).status, 201);
      const full = await run(routes.history, "GET", "senior_mod", "/api/staff/history?staffId=moderator");
      assert.deepEqual(full.data.history.map((row) => row.title), ["Most recent", "Middle date", "Award"]);
      assert.equal((await run(routes.history, "GET", "admin", "/api/staff/history?staffId=moderator&q=Middle")).data.history.length, 1);
      assert.equal((await run(routes.history, "GET", "senior_mod", "/api/staff/history?includeArchived=1")).status, 403);
      assert.equal((await run(routes.history, "PATCH", "admin", "/api/staff/history", { id: eventId, action: "archive" })).status, 200);
      assert.equal((await run(routes.history, "GET", "admin", "/api/staff/history?staffId=moderator")).data.history.length, 2);
      assert.equal((await run(routes.history, "GET", "admin", "/api/staff/history?staffId=moderator&includeArchived=1")).data.history.length, 3);
      assert.equal((await run(routes.history, "PATCH", "admin", "/api/staff/history", { id: eventId, action: "restore" })).status, 200);
      assert.equal((await run(routes.history, "PATCH", "admin", "/api/staff/history", { id: eventId, action: "edit", ...history, title: "Revised award" })).status, 200);
      assert.equal((await run(routes.history, "DELETE", "owner", `/api/staff/history?id=${eventId}`)).status, 200);
      assert.ok((await db.select().from(schema.auditLogs)).some((entry) => entry.action === "staff.history_deleted"));
    });

    await t.test("changelog has server-set timestamps/author, optional version metadata, and no forged history", async () => {
      assert.equal((await run(routes.changelog, "POST", "admin", "/api/changelogs", { title: "Attempt", description: "No", category: "fixed", status: "published" })).status, 403);
      const input = { title: "Corrected dashboard", category: "fixed", description: "A logged change", version: null, build: null, source: "Integration test", status: "published" };
      assert.equal((await run(routes.changelog, "POST", "owner", "/api/changelogs", { ...input, recordedAt: "2001-01-01T00:00:00.000Z" })).status, 400);
      const created = await run(routes.changelog, "POST", "owner", "/api/changelogs", input);
      assert.equal(created.status, 201, JSON.stringify(created.data));
      const entry = created.data.entry;
      assert.equal(entry.category, "fixed");
      assert.equal(entry.version, null);
      assert.equal(entry.author, "Test owner");
      assert.equal(entry.precision, "time");
      assert.ok(Math.abs(Date.now() - Date.parse(entry.recordedAt)) < 60_000);
      const changed = await run(routes.changelog, "PATCH", "owner", "/api/changelogs", { id: entry.id, title: "Edited title" });
      assert.equal(changed.status, 200);
      assert.equal(changed.data.entry.recordedAt, entry.recordedAt, "edits must not rewrite the authoritative event time");
      assert.equal((await run(routes.changelog, "PATCH", "owner", "/api/changelogs", { id: entry.id, author: "Impostor" })).status, 400);
      const rows = (await run(routes.changelog, "GET", "admin", "/api/changelogs")).data.entries;
      assert.equal(rows[0].title, "Edited title");
      assert.equal((await run(routes.changelog, "DELETE", "owner", `/api/changelogs?id=${entry.id}`)).status, 200);
      const legacy = readFileSync(new URL("../src/data/changelog-legacy.ts", import.meta.url), "utf8");
      assert.match(legacy, /releasedAt: null/);
      assert.match(legacy, /precision: null/);
    });

    await t.test("renewal rotates the signed token and returns the authoritative countdown without a notification", async () => {
      const before = await h.auth.resolveSession(tokens.owner);
      const renewed = await run(routes.renew, "POST", "owner", "/api/auth/session/renew");
      assert.equal(renewed.status, 200);
      assert.equal(renewed.data.ok, true);
      assert.ok(Date.parse(renewed.data.tokenExpiresAt) > Date.now());
      assert.equal(renewed.data.sessionExpiresAt, before.session.expiresAt.toISOString());
      const token = /ph_token=([^;]+)/.exec(renewed.headers.get("set-cookie") ?? "")?.[1];
      assert.ok(token);
      assert.equal((await h.auth.resolveSession(token)).ok, true);
      assert.equal(Object.hasOwn(renewed.data, "notification"), false);
    });
  } finally {
    await h.pool.end();
  }
});
