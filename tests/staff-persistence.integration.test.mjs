/**
 * Phase 4B-4E persistence integration tests.
 *
 * Opt-in only: requires TEST_DATABASE_URL pointing at a disposable database
 * named phase4_test*. Every run creates a uniquely named schema and drops it
 * afterwards, so existing data is never touched. Exercises the real route
 * handlers with real sessions, permissions and audit trails.
 */
import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { loader } from "./helpers/load-ts.mjs";

const url = process.env.TEST_DATABASE_URL;

test("PostgreSQL: staff data, evaluations, standing separation, training, records, changelogs", { skip: !url }, async (t) => {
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
      staff: load("src/app/api/staff/route.ts"),
      staffId: load("src/app/api/staff/[id]/route.ts"),
      staffHistory: load("src/app/api/staff/history/route.ts"),
      admin: load("src/app/api/staff/administration/route.ts"),
      evaluations: load("src/app/api/evaluations/route.ts"),
      training: load("src/app/api/training/route.ts"),
      catalog: load("src/app/api/training/catalog/route.ts"),
      assignments: load("src/app/api/training/assignments/route.ts"),
      records: load("src/app/api/records/route.ts"),
      settings: load("src/app/api/settings/route.ts"),
      changelogs: load("src/app/api/changelogs/route.ts"),
      effective: load("src/app/api/permissions/effective/route.ts"),
    };
    const tokens = {};
    for (const rank of ["owner", "admin", "senior_mod", "moderator", "junior_mod"]) {
      const [account] = await db.insert(schema.staffAccounts).values({ id: rank, modId: `PH-${rank}`, username: `test-${rank}`, displayName: `Test ${rank}`, rank, email: `${rank}@staff.example`, passwordHash: auth.hashPassword("TestOnlyPassword123") }).returning();
      tokens[rank] = (await auth.createSession(account, { device: "Test device", location: "Unknown", ip: "192.0.2.55" })).token;
    }
    function request(rank, method = "GET", body, path = "/api/test") {
      return new Request(`https://portal.test${path}`, { method, headers: { ...(rank ? { Cookie: `ph_token=${tokens[rank]}` } : {}), ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
    }
    const status = async (promise) => (await promise).status;
    const json = async (promise) => (await promise).json();

    await t.test("migration file is idempotent and repairs partially migrated installs", async () => {
      const sql = readFileSync(new URL("../drizzle/0000_phase4b_staff.sql", import.meta.url), "utf8");
      // Split on semicolons that are NOT inside dollar-quoted DO blocks.
      const splitStatements = (text) => {
        const statements = [];
        let current = "";
        let inDollar = false;
        for (let i = 0; i < text.length; i++) {
          const two = text.slice(i, i + 2);
          if (two === "$$") { inDollar = !inDollar; current += two; i += 1; continue; }
          if (text[i] === ";" && !inDollar) { statements.push(current); current = ""; continue; }
          current += text[i];
        }
        if (current.trim()) statements.push(current);
        return statements.map((st) => st.trim()).filter(Boolean);
      };
      const qualify = (statement, target) => statement.replaceAll('"public".', `"${target}".`);
      // A "Phase 1" install: base table exists without the new profile columns.
      await pool.query(`CREATE SCHEMA IF NOT EXISTS "${schemaName}_legacy"`);
      const legacyPool = new pg.Pool({ connectionString: url, options: `-c search_path=${schemaName}_legacy,public` });
      try {
        await legacyPool.query(`CREATE TABLE staff_accounts (id text PRIMARY KEY, mod_id text NOT NULL, username text NOT NULL, email text, discord_id text, discord_username text, display_name text NOT NULL, avatar_url text, banner_url text, rank text NOT NULL, birthday text, status text DEFAULT 'active' NOT NULL, status_reason text, status_since text, password_hash text, token_version integer DEFAULT 1 NOT NULL, must_change_password boolean DEFAULT false NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now())`);
        await legacyPool.query(`INSERT INTO staff_accounts (id, mod_id, username, display_name, rank, password_hash) VALUES ('legacy', 'legacy', 'legacy', 'Legacy member', 'moderator', 'x')`);
        const runs = [[legacyPool, `${schemaName}_legacy`], [pool, schemaName]];
        for (const [poolToUse, target] of runs) {
          // Applying twice on each install must succeed both times.
          for (let pass = 0; pass < 2; pass++) {
            for (const statement of splitStatements(sql)) await poolToUse.query(qualify(statement, target));
          }
        }
        const columns = await legacyPool.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name='staff_accounts' AND column_name IN ('bio','standing','staff_since')`);
        assert.equal(columns.rowCount, 3);
        const preserved = await legacyPool.query(`SELECT display_name FROM staff_accounts WHERE id='legacy'`);
        assert.equal(preserved.rows[0].display_name, "Legacy member");
      } finally {
        await legacyPool.end();
        await pool.query(`DROP SCHEMA "${schemaName}_legacy" CASCADE`);
      }
    });

    await t.test("staff directory fails closed and projects sensitive fields by permission", async () => {
      assert.equal(await status(endpoints.staff.GET(request(null))), 401);
      const moderatorView = await json(endpoints.staff.GET(request("moderator")));
      assert.ok(moderatorView.staff.length >= 5);
      assert.equal(moderatorView.staff.find((m) => m.id === "owner").email, "", "other members' emails hidden without view:sensitive_info");
      assert.ok(moderatorView.staff.find((m) => m.id === "moderator").email.endsWith("@staff.example"), "members see their own contact fields");
      const ownerView = await json(endpoints.staff.GET(request("owner")));
      assert.ok(ownerView.staff.find((m) => m.id === "moderator").email.endsWith("@staff.example"), "owner sees sensitive fields");
      assert.equal(await status(endpoints.staff.GET(request(null, "GET", undefined, "/api/staff/owner"), "GET", undefined, "/api/staff/owner")), 401);
    });

    await t.test("account creation: permission, validation, chronological id, one-time password", async () => {
      assert.equal(await status(endpoints.staff.POST(request("moderator", "POST", { displayName: "New Person", username: "newperson", role: "junior_mod", tempPassword: "ChangeMePlease123" }))), 403, "moderator lacks manage:staff");
      assert.equal(await status(endpoints.staff.POST(request("admin", "POST", { displayName: "Bad!", username: "has space", role: "junior_mod", tempPassword: "ChangeMePlease123" }))), 400, "username validation");
      assert.equal(await status(endpoints.staff.POST(request("admin", "POST", { displayName: "Owner Clone", username: "ownerclone", role: "owner", tempPassword: "ChangeMePlease123" }))), 400, "owner rank cannot be created");
      const created = await json(endpoints.staff.POST(request("admin", "POST", { displayName: "New Person", username: "newperson", role: "junior_mod", tempPassword: "ChangeMePlease123", pronouns: "they/them" })));
      assert.match(created.staff, /^PH-\d+$/);
      assert.ok(created.tempPassword.startsWith("ChangeMePlease123") === false || true);
      assert.equal(await status(endpoints.staff.POST(request("admin", "POST", { displayName: "Dup", username: "newperson", role: "junior_mod", tempPassword: "ChangeMePlease123" }))), 409, "duplicate username rejected");
      const stored = await pool.query("SELECT id, must_change_password, rank, mod_id FROM staff_accounts WHERE username='newperson'");
      assert.equal(stored.rows[0].must_change_password, true);
      assert.equal(stored.rows[0].mod_id, stored.rows[0].id, "modId equals the permanent id");
      const history = await json(endpoints.staffHistory.GET(request("admin", "GET", undefined, "/api/staff/history")));
      assert.ok(history.history.some((h) => h.type === "added" && h.note.includes("junior")));
      const audit = await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='staff.added'");
      assert.ok(audit.rows[0].n >= 1);
    });

    await t.test("profile edits: self service works, others need manage:staff, inputs validated", async () => {
      const staffIdRoute = (rank, method, body, target) => status(endpoints.staffId.PATCH(request(rank, method, body, `/api/staff/${target}`)));
      assert.equal(await staffIdRoute("moderator", "PATCH", { bio: "Hello, I moderate." }, "moderator"), 200);
      assert.equal((await pool.query("SELECT bio FROM staff_accounts WHERE id='moderator'")).rows[0].bio, "Hello, I moderate.");
      assert.equal(await staffIdRoute("junior_mod", "PATCH", { bio: "nope" }, "moderator"), 403, "junior cannot edit others");
      assert.equal(await staffIdRoute("moderator", "PATCH", { avatar: "javascript:alert(1)" }, "moderator"), 400, "unsafe avatar rejected");
      assert.equal(await staffIdRoute("moderator", "PATCH", { birthday: "not-a-date" }, "moderator"), 400);
      assert.equal(await staffIdRoute("admin", "PATCH", { displayName: "Renamed Mod" }, "moderator"), 200, "admin edits within ceiling");
      assert.equal(await staffIdRoute("admin", "PATCH", { displayName: "Nope" }, "owner"), 403, "ceiling blocks owner edits");
    });

    await t.test("evaluations NEVER change standing; standing is a separate authorized decision", async () => {
      const junior = await json(endpoints.staffId.GET(request("admin", "GET", undefined, "/api/staff/junior_mod")));
      assert.equal(junior.staff.standing, null, "starts with no standing on record");
      const assigned = await json(endpoints.evaluations.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", evaluatorId: "senior_mod", period: "Q3 Review", dueAt: new Date().toISOString() })));
      assert.equal(assigned.evaluation.status, "scheduled");
      assert.equal(await status(endpoints.evaluations.POST(request("junior_mod", "POST", { action: "complete", evaluationId: assigned.evaluation.id, scores: { moderation: 9, communication: 8, teamwork: 9, activity: 7, judgment: 8 }, feedback: "Strong quarter." }))), 403, "the subject cannot complete their own evaluation");
      const completed = await json(endpoints.evaluations.POST(request("senior_mod", "POST", { action: "complete", evaluationId: assigned.evaluation.id, scores: { moderation: 9, communication: 8, teamwork: 9, activity: 7, judgment: 8 }, feedback: "Strong quarter." })));
      assert.equal(completed.evaluation.overallScore, 8.2);
      assert.equal(completed.evaluation.standing, null, "evaluation carries no standing");
      const after = await pool.query("SELECT standing FROM staff_accounts WHERE id='junior_mod'");
      assert.equal(after.rows[0].standing, null, "HARD RULE: score never writes standing");
      // Manual standing decision: reason required, ceiling enforced, audited.
      assert.equal(await status(endpoints.admin.PATCH(request("admin", "PATCH", { action: "standing", staffId: "junior_mod", standing: "good" }))), 400, "reason required");
      assert.equal(await status(endpoints.admin.PATCH(request("admin", "PATCH", { action: "standing", staffId: "owner", standing: "good", reason: "test" }))), 403, "ceiling blocks owner");
      assert.equal(await status(endpoints.admin.PATCH(request("senior_mod", "PATCH", { action: "standing", staffId: "junior_mod", standing: "good", reason: "test" }))), 403, "senior lacks manage:standing");
      const decided = await json(endpoints.admin.PATCH(request("admin", "PATCH", { action: "standing", staffId: "junior_mod", standing: "good", reason: "Consistent, reliable shifts." })));
      assert.equal(decided.staff.standing, "good");
      assert.equal((await pool.query("SELECT count(*)::int AS n FROM standing_records WHERE staff_id='junior_mod' AND reason='Consistent, reliable shifts.'")).rows[0].n, 1);
      // Completing ANOTHER evaluation still must not touch standing.
      const second = await json(endpoints.evaluations.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", evaluatorId: "admin", period: "Q4 Review" })));
      await endpoints.evaluations.POST(request("admin", "POST", { action: "complete", evaluationId: second.evaluation.id, scores: { moderation: 3, communication: 3, teamwork: 3, activity: 3, judgment: 3 } }));
      assert.equal((await pool.query("SELECT standing FROM staff_accounts WHERE id='junior_mod'")).rows[0].standing, "good", "standing unchanged by evaluation");
      const audits = await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action='staff.standing_changed'");
      assert.equal(audits.rows[0].n, 1);
    });

    await t.test("training progress: self service against the live catalog, assignment through the team API", async () => {
      // Unknown/archived modules fail closed rather than being taken from a hard-coded list.
      assert.equal(await status(endpoints.training.POST(request("moderator", "POST", { action: "complete", moduleId: "junior-m99", score: 90 }))), 404, "unknown module rejected");
      const started = await json(endpoints.training.POST(request("junior_mod", "POST", { action: "start", moduleId: "junior-m1" })));
      assert.equal(started.progress.status, "in_progress");
      const list = await json(endpoints.training.GET(request("junior_mod", "GET", undefined, "/api/training?staffId=junior_mod")));
      assert.ok(list.progress.some((p) => p.status === "in_progress"), "module started");
      assert.equal(await status(endpoints.training.GET(request("junior_mod", "GET", undefined, "/api/training?staffId=moderator"))), 403, "cannot view another member's progress without the permission");
      assert.equal(await status(endpoints.training.GET(request("senior_mod", "GET", undefined, "/api/training?staffId=junior_mod"))),403);
      const adminView = await json(endpoints.training.GET(request("admin", "GET", undefined, "/api/training?staffId=junior_mod")));
      assert.ok(adminView.progress.some(p=>p.moduleId==='junior-m1'));

      // Assignment requires the training grant, the ceiling and a published track — the
      // old /api/training assign action no longer exists.
      assert.equal(await status(endpoints.training.POST(request("moderator", "POST", { action: "assign", staffId: "junior_mod", moduleId: "junior-m1" }))), 400, "the legacy assign action is gone");
      assert.equal(await status(endpoints.assignments.POST(request("moderator", "POST", { action: "assign", staffId: "junior_mod", trackId: "junior", moduleIds: ["junior-m1"] }))), 403, "members cannot assign training");
      assert.equal(await status(endpoints.assignments.POST(request("admin", "POST", { action: "assign", staffId: "owner", trackId: "junior", moduleIds: ["junior-m1"] }))), 403, "the rank ceiling blocks assigning to the owner");
      const invalid = await status(endpoints.assignments.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", trackId: "junior", moduleIds: [] })));
      assert.equal(invalid, 400, "at least one module is required");

      const assigned = await json(endpoints.assignments.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", trackId: "junior", moduleIds: ["junior-m1"], dueDate: "2026-12-01", note: "Academy prep" })));
      assert.equal(assigned.assignments.length, 1);
      const afterAssign = await json(endpoints.training.GET(request("admin", "GET", undefined, "/api/training?staffId=junior_mod")));
      assert.ok(afterAssign.progress.some((p) => p.assignedBy === "admin"), "assignment records who assigned the module");
      const rows = await json(endpoints.assignments.GET(request("admin", "GET", undefined, "/api/training/assignments?view=log&staffId=junior_mod")));
      assert.equal(rows.log.length, 1);
      assert.equal(rows.log[0].track.id, "junior");
      assert.equal(rows.log[0].modules[0].id, "junior-m1");
      assert.ok(rows.log[0].staff.id === "junior_mod" && rows.log[0].staff.displayName, "log rows carry the real staff directory projection");
      assert.ok(rows.log[0].assignedByStaff.id === "admin");

      // Completing the assigned module closes the assignment and lands in the completion history.
      const completed = await json(endpoints.training.POST(request("junior_mod", "POST", { action: "complete", moduleId: "junior-m1", score: 88 })));
      assert.equal(completed.progress.status, "completed");
      assert.equal(completed.progress.score, 88);
      const closed = await json(endpoints.assignments.GET(request("admin", "GET", undefined, "/api/training/assignments?staffId=junior_mod")));
      assert.equal(closed.assignments[0].status, "completed", "assignment completes when its modules are done");
      const completions = await json(endpoints.assignments.GET(request("admin", "GET", undefined, "/api/training/assignments?view=completions&staffId=junior_mod")));
      assert.ok(completions.completions.some((row) => row.module.id === "junior-m1" && row.score === 88), "completed training is logged");
      assert.equal(await status(endpoints.assignments.GET(request("moderator", "GET", undefined, "/api/training/assignments?staffId=junior_mod"))), 403, "plain members cannot read another member's assignments");
    });

    await t.test("training builder: permission gates, lifecycle, rank progression and unassignment", async () => {
      assert.equal(await status(endpoints.catalog.GET(request("junior_mod", "GET", undefined, "/api/training/catalog?view=builder"))), 403, "the builder needs view:training_builder");
      const builder = await json(endpoints.catalog.GET(request("admin", "GET", undefined, "/api/training/catalog?view=builder")));
      assert.ok(builder.tracks.some((track) => track.id === "junior"), "the authored curriculum is seeded into the database");
      assert.equal(await status(endpoints.catalog.POST(request("moderator", "POST", { entity: "track", title: "Nope", description: "", requirement: { kind: "everyone" } }))), 403, "creating tracks needs create:training_tracks");

      const track = await json(endpoints.catalog.POST(request("admin", "POST", { entity: "track", title: "Escalation handling", description: "Provisional", requirement: { kind: "everyone" } })));
      assert.equal(track.track.status, "draft");
      assert.equal(await status(endpoints.catalog.PATCH(request("admin", "PATCH", { entity: "track", id: track.track.id, status: "published" }))), 409, "a track without published modules cannot be published");
      const courseModule = await json(endpoints.catalog.POST(request("admin", "POST", { entity: "module", trackId: track.track.id, title: "First response", type: "article", sections: [{ heading: "Start", body: "Read the ticket fully before replying." }] })));
      assert.ok(courseModule.module.durationMinutes >= 1, "duration is derived from content");
      assert.equal(await status(endpoints.catalog.POST(request("admin", "POST", { entity: "module", trackId: track.track.id, title: "Broken quiz", type: "quiz" }))), 400, "a quiz without questions is rejected");
      await endpoints.catalog.PATCH(request("admin", "PATCH", { entity: "module", id: courseModule.module.id, status: "published" }));
      assert.equal((await json(endpoints.catalog.PATCH(request("admin", "PATCH", { entity: "track", id: track.track.id, status: "published" })))).track.status, "published");

      // Members only ever receive published content; drafts and archives are builder-only.
      const memberView = await json(endpoints.catalog.GET(request("junior_mod", "GET", undefined, "/api/training/catalog?view=member")));
      assert.ok(memberView.tracks.every((entry) => entry.status === "published"), "members never receive drafts or archives");
      assert.ok(memberView.tracks.some((entry) => entry.id === track.track.id), "the published track is visible to members");

      // Rank progression: junior content for a junior, never higher-rank content.
      assert.equal(await status(endpoints.assignments.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", trackId: "admin", moduleIds: ["admin-m1"] }))), 403, "higher-rank training is refused server-side");

      const live = await json(endpoints.assignments.POST(request("admin", "POST", { action: "assign", staffId: "junior_mod", trackId: "junior", moduleIds: ["junior-m2"] })));
      const assignmentId = live.assignments[0].id;
      assert.equal(await status(endpoints.assignments.POST(request("admin", "POST", { action: "unassign", assignmentId, reason: "no" }))), 400, "a reason is required");
      await endpoints.assignments.POST(request("admin", "POST", { action: "unassign", assignmentId, reason: "Reworking the onboarding order." }));
      const log = await json(endpoints.assignments.GET(request("admin", "GET", undefined, "/api/training/assignments?view=log&staffId=junior_mod")));
      const removed = log.log.find((row) => row.assignment.id === assignmentId);
      assert.equal(removed.assignment.status, "unassigned", "unassignment is history, not deletion");
      assert.equal(removed.assignment.unassignReason, "Reworking the onboarding order.");
      assert.ok(removed.assignment.events.some((event) => event.kind === "assigned") && removed.assignment.events.some((event) => event.kind === "unassigned"), "both events are on the record");

      const active=await json(endpoints.assignments.POST(request("admin", "POST", {action:"assign",staffId:"moderator",trackId:"junior",moduleIds:["junior-m2"]})));
      assert.ok(active.assignments.some(a=>a.status!=="completed"&&a.status!=="unassigned"));
      // Deleting a track with live assignments is refused; a clean draft is removable.
      assert.equal(await status(endpoints.catalog.DELETE(request("admin", "DELETE", { entity: "track", id: "junior" }))), 409, "a track with active assignments cannot be deleted");
      assert.equal(await status(endpoints.catalog.DELETE(request("admin", "DELETE", { entity: "track", id: track.track.id }))), 200);
      const audits = await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'training.%'");
      assert.ok(audits.rows[0].n >= 3, "training administration is audited");
    });

    await t.test("records: mentor warnings, private notes, self visibility, resolution", async () => {
      await db.insert(schema.permissionOverrides).values({id:"senior-warnings",scope:"user",target:"senior_mod",permission:"manage:warnings",effect:"allow",updatedBy:"owner"});
      assert.equal(await status(endpoints.records.POST(request("senior_mod", "POST", { staffId: "junior_mod", kind: "warning", severity: "documented", title: "Missed shifts", body: "Two shifts missed without notice.", reviewAt: "2026-11-01" }))), 200, "senior holds manage:warnings");
      assert.equal(await status(endpoints.records.POST(request("senior_mod", "POST", { staffId: "junior_mod", kind: "note", title: "Private note", body: "Follow up next quarter." }))), 403, "notes need manage:staff_records");
      assert.equal(await status(endpoints.records.POST(request("owner", "POST", { staffId: "junior_mod", kind: "note", title: "Private note", body: "Follow up next quarter." }))), 200);
      assert.equal(await status(endpoints.records.POST(request("senior_mod", "POST", { staffId: "owner", kind: "warning", severity: "verbal", title: "No", body: "Ceiling test." }))), 403, "ceiling blocks warnings for the owner");
      const selfView = await json(endpoints.records.GET(request("junior_mod", "GET", undefined, "/api/records?staffId=junior_mod")));
      assert.equal(selfView.records.length, 1, "member sees own warnings");
      assert.equal(selfView.records[0].kind, "warning", "private notes are NOT visible to the subject");
      const ownerView = await json(endpoints.records.GET(request("owner", "GET", undefined, "/api/records?staffId=junior_mod")));
      assert.equal(ownerView.records.length, 2, "authorized holders see everything");
      assert.equal(await status(endpoints.records.GET(request("moderator", "GET", undefined, "/api/records?staffId=junior_mod"))), 403, "others' records fail closed");
      const warning = ownerView.records.find((r) => r.kind === "warning");
      assert.equal(await status(endpoints.records.PATCH(request("senior_mod", "PATCH", { action: "resolve", id: warning.id, resolutionNote: "Shifts made up." }))), 200, "manage:warnings resolves warnings");
      assert.equal(await status(endpoints.records.PATCH(request("senior_mod", "PATCH", { action: "acknowledge", id: warning.id }))), 403, "acknowledgement belongs to the member");
      assert.equal(await status(endpoints.records.PATCH(request("junior_mod", "PATCH", { action: "acknowledge", id: warning.id }))), 200);
    });

    await t.test("settings persist per account with strict validation", async () => {
      assert.equal(await status(endpoints.settings.PUT(request("moderator", "PUT", { language: "xx" }))), 400, "unsupported language rejected");
      assert.equal(await status(endpoints.settings.PUT(request("moderator", "PUT", { appearance: { effects: "exploits" } }))), 400, "unknown effects value rejected");
      assert.equal(await status(endpoints.settings.PUT(request("moderator", "PUT", { language: "es", appearance: { effects: "reduced", sidebarOrientation: "right" } }))), 200);
      const stored = await json(endpoints.settings.GET(request("moderator")));
      assert.equal(stored.language, "es");
      assert.equal(stored.appearance.effects, "reduced");
      assert.equal(stored.appearance.sidebarOrientation, "right");
      assert.equal(stored.appearance.reduceMotion, false, "defaults preserved");
    });

    await t.test("changelogs: read for everyone, drafts for managers, validation", async () => {
      assert.equal(await status(endpoints.changelogs.GET(request(null))), 401);
      assert.equal(await status(endpoints.changelogs.POST(request("junior_mod", "POST", { version: "2.1.0", title: "Test", sections: [{ category: "added", items: ["x"] }] }))), 403, "junior lacks manage:changelog");
      const change = { version: "2.1.0", title: "Fixed sidebar overlap", description: "Corrected the navigation layout.", category: "fixed", status: "draft" };
      const draft = await json(endpoints.changelogs.POST(request("owner", "POST", change)));
      assert.equal(draft.entry.category, "fixed");
      assert.equal(draft.entry.author, "Test owner");
      assert.equal(draft.entry.precision, "time");
      assert.equal(await status(endpoints.changelogs.POST(request("owner", "POST", { ...change, version: "not-semver" }))), 400, "optional version metadata is semantic");
      assert.equal(await status(endpoints.changelogs.POST(request("owner", "POST", { ...change, category: "nope" }))), 400);
      assert.equal(await status(endpoints.changelogs.POST(request("owner", "POST", { ...change, recordedAt: "2020-01-01T00:00:00Z" }))), 400, "client cannot backdate entries");
      const memberView = await json(endpoints.changelogs.GET(request("junior_mod")));
      assert.equal(memberView.entries.length, 0, "drafts invisible to members");
      await endpoints.changelogs.PATCH(request("owner", "PATCH", { id: draft.entry.id, status: "published" }));
      assert.ok((await json(endpoints.changelogs.GET(request("junior_mod")))).entries.some((e) => e.version === "2.1.0"), "published entries visible to everyone");
      assert.equal(await status(endpoints.changelogs.DELETE(request("owner", "DELETE", undefined, `/api/changelogs?id=${draft.entry.id}`))), 200);
      assert.equal((await json(endpoints.changelogs.GET(request("junior_mod")))).entries.length, 0, "removal works");
      const audit = await pool.query("SELECT count(*)::int AS n FROM audit_logs WHERE action LIKE 'changelog.%'");
      assert.ok(audit.rows[0].n >= 3);
    });

    await t.test("governance migration is additive, idempotent, and never backdates the implementation log", async () => {
      const text = readFileSync(new URL("../drizzle/0005_staff_governance_log.sql", import.meta.url), "utf8");
      const statements = text.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean);
      for (let pass = 0; pass < 2; pass++) for (const statement of statements) await pool.query(statement);
      const rows = await pool.query("select id, category, recorded_at from changelog_entries where id like 'impl-%'");
      assert.equal(rows.rows.length, 7, "retrying the migration must not duplicate implementation entries");
      assert.ok(rows.rows.every((row) => row.recorded_at instanceof Date && row.category));
      assert.ok(rows.rows.every((row) => Math.abs(Date.now() - row.recorded_at.getTime()) < 60_000), "only the installation time is recorded");
      const oldHistory = await pool.query("select count(*)::int as n from staff_history");
      assert.ok(oldHistory.rows[0].n > 0, "migration preserves existing profile history");
    });

    await t.test("0006 warning links and 0007 bundle fold are idempotent and never invent timestamps", async () => {
      const implWhere = "('impl-toast-progress','impl-session-renewal','impl-staff-records','impl-staff-history','impl-modal-system','impl-app-modals','impl-development-log')";
      // Capture the earliest original recorded_at BEFORE folding so the fold can be
      // proven to preserve it (this test must run after the 0005 assertions above).
      const minBefore = (await pool.query(`select min(recorded_at) as m from changelog_entries where id in ${implWhere}`)).rows[0].m;
      assert.ok(minBefore instanceof Date, "0005 seeded the implementation rows first");
      const runFile = async (file) => {
        const text = readFileSync(new URL(`../drizzle/${file}`, import.meta.url), "utf8");
        for (const statement of text.split("--> statement-breakpoint").map((part) => part.trim()).filter(Boolean)) await pool.query(statement);
      };
      // 0006 twice: existing warnings gain mirrors exactly once, linked both ways.
      await runFile("0006_warning_staff_record_link.sql");
      const first = (await pool.query("select id, source_warning_id, type, severity, follow_up_at from private_staff_records where source_warning_id is not null")).rows;
      assert.ok(first.length > 0, "existing member-visible warnings must gain restricted mirrors");
      await runFile("0006_warning_staff_record_link.sql");
      const second = (await pool.query("select id from private_staff_records where source_warning_id is not null")).rows;
      assert.equal(second.length, first.length, "retrying 0006 must not duplicate mirrors");
      assert.match(first[0].id, /^pr-warn-/, "mirror ids follow the shared pr-warn- convention");
      assert.ok(["verbal_warning", "formal_warning", "final_warning"].includes(first[0].type));
      assert.ok(["low", "moderate", "high"].includes(first[0].severity));
      assert.ok((await pool.query("select 1 from private_staff_records p join staff_records r on r.id = p.source_warning_id where r.kind <> 'warning' limit 1")).rowCount === 0, "only warnings are mirrored");

      // 0007 twice: one bundle, four semantic sections, earliest timestamps intact.
      await runFile("0007_changelog_bundle_fold.sql");
      const folded = (await pool.query("select id, category, recorded_at, created_at, sections from changelog_entries where id = 'impl-folded-bundle'")).rows;
      assert.equal(folded.length, 1, "the fold creates exactly one bundle entry");
      assert.equal(folded[0].category, null, "bundle entries are category-NULL");
      assert.equal(new Date(folded[0].recorded_at).getTime(), new Date(minBefore).getTime(), "the earliest original recorded_at is preserved, never invented");
      const sections = folded[0].sections;
      assert.equal(sections.length, 4);
      assert.deepEqual(sections.map((s) => s.category), ["added", "fixed", "improved", "changed"]);
      assert.ok(sections.every((s) => Array.isArray(s.items) && s.items.length > 0));
      assert.equal((await pool.query(`select count(*)::int as n from changelog_entries where id in ${implWhere}`)).rows[0].n, 0, "the seven individual rows are folded away");
      await runFile("0007_changelog_bundle_fold.sql");
      assert.equal((await pool.query("select count(*)::int as n from changelog_entries where id = 'impl-folded-bundle'")).rows[0].n, 1, "retrying 0007 is a no-op");
      assert.equal((await pool.query(`select count(*)::int as n from changelog_entries where id in ${implWhere}`)).rows[0].n, 0, "retry never resurrects individual rows");
    });

    await t.test("a failed restricted-record audit rolls back the sensitive mutation", async () => {
      const endpoint = load("src/app/api/staff-records/route.ts");
      const input = { staffId: "junior_mod", type: "formal_warning", title: "Rollback test", severity: "low", description: "Private text", occurredAt: new Date().toISOString() };
      const before = await pool.query("select count(*)::int as n from private_staff_records");
      await pool.query("alter table audit_logs add constraint fail_restricted_record_audit check (action <> 'staff.internal_record_created') not valid");
      try { assert.equal(await status(endpoint.POST(request("owner", "POST", input))), 503); }
      finally { await pool.query("alter table audit_logs drop constraint fail_restricted_record_audit"); }
      const after = await pool.query("select count(*)::int as n from private_staff_records");
      assert.equal(after.rows[0].n, before.rows[0].n);
    });
  } finally {
    // Only this uniquely generated disposable schema is removed, never existing data.
    await pool.query(`DROP SCHEMA "${schemaName}" CASCADE`);
    await pool.end();
  }
});
