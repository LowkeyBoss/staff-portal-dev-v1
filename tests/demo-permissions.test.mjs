import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

/** Stubs a browser identity: optional rank override (any key containing "role")
 * plus an explicit signed-in session (`ph.session` holds the user id). */
async function asIdentity({ rank, userId } = {}, fn) {
  const previous = globalThis.window;
  const storage = new Map();
  if (userId) storage.set("ph.session", JSON.stringify({ userId }));
  globalThis.window = {
    localStorage: {
      getItem: (k) => (storage.has(k) ? storage.get(k) : (k.includes("role") ? rank ?? null : null)),
      setItem: (k, v) => storage.set(k, v),
      removeItem: (k) => storage.delete(k),
    },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  try {
    return await fn();
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
}

test("demo governance surfaces enforce the production permission contract", async (t) => {
  const load = loader();
  const { APP_CONFIG } = load("src/config/app.config.ts");
  // Authorization is what's under test — skip the simulated latency.
  APP_CONFIG.mock.minDelayMs = 0;
  APP_CONFIG.mock.maxDelayMs = 0;
  const store = load("src/services/mock/store.ts");
  const assign=async(target,permission,effect)=>asIdentity({},()=>load('src/services/mock/governance.ts').mockPermissionsService.setOverride({scope:'rank',target,permission,effect},'PH-0001'));
  const security = load("src/services/mock/security.ts");
  const governance = load("src/services/mock/governance.ts");
  const teamService = load("src/services/mock/teams.ts");
  const evaluationService = load("src/services/mock/performance.ts");
  const trainingService = load("src/services/mock/training.ts");
  const staffService = load("src/services/mock/staff.ts");
  const announcementService = load("src/services/mock/feed.ts");
  const community = load("src/services/mock/community.ts");
  const { DemoAccessError } = security;
  const warningInput = (staffId, extra = {}) => ({ staffId, severity: "documented", reason: "Missed assigned coverage twice.", expectations: "Cover every assigned shift or arrange a swap.", reviewDate: null, ...extra });

  await t.test("warnings: any-of issuance, strict rank ceiling, mirror filing and acknowledgement ownership", async () => {
    store.resetState();
    await asIdentity({ rank: "junior_mod" }, async () => {
      await assert.rejects(() => governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001"), DemoAccessError, "junior holds none of the warning-authority permissions");
    });
    await asIdentity({ rank: "senior_mod" }, async () => {
      const created = await governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001");
      assert.ok(created.recordId, "the member-visible warning carries its linked record id");
      const state = store.getState();
      const mirror = state.privateRecords.find((r) => r.id === created.recordId);
      assert.ok(mirror, "issuing a warning files the restricted Staff Record mirror");
      assert.equal(mirror.sourceWarningId, created.id);
      assert.equal(mirror.id, `pr-warn-${created.id}`);
      assert.equal(mirror.type, "formal_warning");
      assert.equal(mirror.severity, "moderate");
      assert.match(mirror.description, /Missed assigned coverage twice\./);
      // Ceiling: a senior may not issue against an equal or above rank.
      await assert.rejects(() => governance.mockMentorshipService.issueWarning(warningInput("PH-0005"), "PH-0001"), DemoAccessError, "same-rank targets are above the mentor ceiling");
      await assert.rejects(() => governance.mockMentorshipService.issueWarning(warningInput("PH-0001"), "PH-0001"), DemoAccessError, "owner is above the mentor ceiling");
    });
    await asIdentity({}, async () => {
      const created = await governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001"); // owner, PH-0001
      assert.ok(created.recordId, "owner is exempt from the rank ceiling");
    });
    await asIdentity({ rank: "moderator" }, async () => {
      await assert.rejects(() => governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001"), DemoAccessError, "moderator default grants no warning authority");
      store.getState().overrides.push({ id: "PO-test-warn", scope: "rank", target: "moderator", permission: "team:issue_warning", effect: "allow", note: null, updatedBy: "PH-0001", updatedAt: new Date().toISOString() });
      try {
        const created = await governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001");
        assert.ok(created.recordId, "an explicit team:issue_warning grant is enough to issue below-rank warnings");
        store.getState().overrides.find((o) => o.id === "PO-test-warn").effect = "deny";
        await assert.rejects(() => governance.mockMentorshipService.issueWarning(warningInput("PH-0015"), "PH-0001"), DemoAccessError, "revoking the grant restores the deny");
      } finally {
        store.getState().overrides = store.getState().overrides.filter((o) => o.id !== "PO-test-warn");
      }
    });
    // Acknowledgement: the subject freely; anyone else needs manage:staff_records.
    await asIdentity({ userId: "PH-0019" }, async () => {
      const own = store.getState().warnings.find((w) => w.staffId === "PH-0019");
      await governance.mockMentorshipService.acknowledgeWarning(own.id, "PH-0019");
      assert.ok(store.getState().warnings.find((w) => w.id === own.id).acknowledgedAt, "a member acknowledges their own warning");
      const others = store.getState().warnings.find((w) => w.staffId !== "PH-0019");
      await assert.rejects(() => governance.mockMentorshipService.acknowledgeWarning(others.id, "PH-0019"), DemoAccessError, "acknowledging someone else's warning needs manage:staff_records");
    });
    await assign('admin','manage:staff_records','deny');
    await asIdentity({ userId: "PH-0002" }, async () => {
      const others = store.getState().warnings.find((w) => w.staffId !== "PH-0002");
      await assert.rejects(() => governance.mockMentorshipService.acknowledgeWarning(others.id, "PH-0002"), DemoAccessError, "manage:staff_records is owner-level — admins cannot acknowledge others' warnings either");
    });
    await assign('admin','manage:staff_records','allow');
    await asIdentity({}, async () => {
      const others = store.getState().warnings.find((w) => w.staffId !== "PH-0001");
      await governance.mockMentorshipService.acknowledgeWarning(others.id, "PH-0001");
      assert.ok(store.getState().warnings.find((w) => w.id === others.id).acknowledgedAt, "owner holds manage:staff_records");
    });
  });

  await t.test("warning reads: self free, manage:warnings or view:staff_records above, recordId only for restricted holders", async () => {
    store.resetState();
    await asIdentity({ userId: "PH-0019" }, async () => {
      const own = await governance.mockMentorshipService.listWarnings("PH-0019");
      assert.ok(own.length >= 1);
      assert.ok(own.every((w) => !("recordId" in w)), "self readers never receive the restricted record pointer");
      await assert.rejects(() => governance.mockMentorshipService.listWarnings("PH-0014"), DemoAccessError, "a member cannot read another member's warnings");
    });
    await asIdentity({ rank: "moderator" }, async () => {
      await assert.rejects(() => governance.mockMentorshipService.listWarnings("PH-0019"), DemoAccessError, "moderator holds neither records nor warnings read permission");
    });
    await assign('senior_mod','manage:warnings','allow');
    await assign('senior_mod','view:staff_records','deny');
    await asIdentity({ rank: "senior_mod" }, async () => {
      // manage:warnings but NOT view:staff_records: warnings-only, no recordId, rank ceiling.
      const junior = await governance.mockMentorshipService.listWarnings("PH-0019");
      assert.ok(junior.length >= 1, "senior warnings list must not 403");
      assert.ok(junior.every((w) => !("recordId" in w)), "restricted record pointers stay hidden from warnings-only readers");
      await assert.rejects(() => governance.mockMentorshipService.listWarnings("PH-0005"), DemoAccessError, "same-rank reads fail the strict ceiling");
      const all = await governance.mockMentorshipService.listWarnings();
      assert.ok(all.some(w=>w.staffId==="PH-0019"), "unfiltered read retains lower subjects");
      assert.ok(all.every((w) => { const target = store.getState().staff.find((s) => s.id === w.staffId); return target && target.role !== "owner" && target.role !== "admin" && target.role !== "senior_mod"; }), "list view only includes members strictly below the reader");
    });
    await assign('senior_mod','view:staff_records','allow');
    await asIdentity({ rank: "admin" }, async () => {
      const junior = await governance.mockMentorshipService.listWarnings("PH-0019");
      assert.ok(junior.length >= 1);
      assert.ok(junior.some((w) => w.recordId), "view:staff_records holders receive the record pointer");
    });
  });

  await t.test("audit log and statistics need view:audit; network detail needs view:ip_details", async () => {
    store.resetState();
    await asIdentity({ rank: "junior_mod" }, async () => {
      await assert.rejects(() => governance.mockAuditService.list(), DemoAccessError);
      await assert.rejects(() => governance.mockAuditService.stats(), DemoAccessError, "aggregates fail closed with the list");
    });
    await asIdentity({ rank: "admin" }, async () => {
      const rows = await governance.mockAuditService.list({ limit: 50 });
      assert.ok(rows.length > 0);
      for (const row of rows) assert.ok(!("ip" in row), "admin sees the trail without network detail");
      const stats = await governance.mockAuditService.stats();
      assert.ok(stats.total > 0, "admin holds view:audit for aggregates");
    });
    await asIdentity({}, async () => {
      const rows = await governance.mockAuditService.list({ limit: 20 });
      assert.ok(rows.some((row) => row.ip), "owner holds view:ip_details and keeps recorded network detail");
    });
  });

  await t.test("sessions: own-only listing, own-only revocation, rotate and account-status management", async () => {
    store.resetState();
    await asIdentity({}, async () => {
      const rows = await governance.mockSessionService.list();
      assert.ok(rows.length > 0);
      assert.ok(rows.every((row) => row.userId === "PH-0001"), "self-service sessions never include another account");
      assert.ok(rows.every((row) => row.ip), "owner holds view:ip_details");
      // Another member's session id is a silent no-op (the UPDATE is caller-scoped).
      await governance.mockSessionService.revoke("ses-4", "PH-0001");
      assert.ok(store.getState().sessions.some((s) => s.id === "ses-4"), "another account's session cannot be revoked");
      await assert.rejects(() => governance.mockSessionService.revoke("ses-current", "PH-0001"), /currently using/, "the current session cannot be revoked");
      await governance.mockSessionService.revoke("ses-2", "PH-0001");
      assert.ok(!store.getState().sessions.some((s) => s.id === "ses-2"), "own non-current session revokes");
      await governance.mockSessionService.revokeOthers("PH-0001", "PH-0001");
      const state = store.getState();
      assert.ok(!state.sessions.some((s) => s.userId === "PH-0001" && !s.current), "sign-out-others clears the caller's other sessions");
      assert.ok(state.sessions.some((s) => s.userId !== "PH-0001"), "sign-out-others never touches other accounts");
    });
    await asIdentity({ userId: "PH-0002" }, async () => {
      const rows = await governance.mockSessionService.list();
      assert.ok(rows.every((row) => row.userId === "PH-0002"), "session list follows the signed-in account, not the argument");
      assert.ok(rows.every((row) => !("ip" in row)), "admin sessions are stripped of ip without view:ip_details");
    });
    await asIdentity({ rank: "junior_mod" }, async () => {
      await assert.rejects(() => governance.mockSessionService.rotateTokenVersion("PH-0015", "PH-0001"), DemoAccessError, "rotation needs manage:sessions");
      await assert.rejects(() => governance.mockSessionService.setAccountStatus("PH-0015", "disabled", "test", "PH-0001"), DemoAccessError, "account status needs manage:account_status");
    });
    await asIdentity({ rank: "admin" }, async () => {
      const before = store.getState().staff.find((s) => s.id === "PH-0015").account.tokenVersion;
      assert.equal(await governance.mockSessionService.rotateTokenVersion("PH-0015", "PH-0001"), before + 1, "admin rotates a below-rank account");
      await assert.rejects(() => governance.mockSessionService.rotateTokenVersion("PH-0002", "PH-0001"), DemoAccessError, "peer admins sit at the ceiling");
      await assert.rejects(() => governance.mockSessionService.setAccountStatus("PH-0001", "disabled", "test", "PH-0001"), /own account/, "nobody disables themselves");
      await governance.mockSessionService.setAccountStatus("PH-0015", "disabled", "policy test", "PH-0001");
      assert.equal(store.getState().staff.find((s) => s.id === "PH-0015").account.status, "disabled");
      await assert.rejects(() => governance.mockSessionService.setAccountStatus("PH-0002", "disabled", "test", "PH-0001"), DemoAccessError, "peer admins sit at the account-status ceiling");
    });
  });

  await t.test("team operations: commend, bulletins and the missed-evaluation sweep", async () => {
    store.resetState();
    await asIdentity({ rank: "junior_mod" }, async () => {
      await assert.rejects(() => teamService.mockTeamService.commend({ staffId: "PH-0015", title: "Nice", body: "Well done." }, "PH-0001"), DemoAccessError, "team:commend gates commendations");
      await assert.rejects(() => teamService.mockTeamService.postBulletin(store.getState().teams[0].id, "Update", "PH-0001"), DemoAccessError, "team:post_bulletin gates the board");
      await assert.rejects(() => teamService.mockTeamService.removeBulletin(store.getState().teams[0].id, store.getState().teams[0].bulletins[0]?.id ?? "BL-x"), DemoAccessError, "deleting bulletins needs the same grant");
      await assert.rejects(() => teamService.mockTeamService.create({ name: "New team" }, "PH-0001"), DemoAccessError, "manage:teams gates team creation");
      await assert.rejects(() => teamService.mockTeamService.sweepMissed("PH-0001"), DemoAccessError, "manage:evaluations gates the sweep");
    });
    await assign('senior_mod','team:post_bulletin','allow');
    await asIdentity({ rank: "senior_mod" }, async () => {
      const c = await teamService.mockTeamService.commend({ staffId: "PH-0015", title: "Great event", body: "Calm, kind voice work." }, "PH-0001");
      assert.equal(c.staffId, "PH-0015");
      const teamId = store.getState().teams[0].id;
      await teamService.mockTeamService.postBulletin(teamId, "Review week reminder", "PH-0001");
      assert.ok(store.getState().teams[0].bulletins.some((b) => b.body === "Review week reminder"));
    });
    await asIdentity({ rank: "admin" }, async () => {
      // A closed, missed quarter slot so the sweep deterministically files warnings.
      store.getState().schedules.push({
        id: "ES-SWEEP-TEST", staffId: "PH-0015", mentorId: "PH-0005", year: 2026, quarter: 1,
        scheduledFor: new Date("2026-03-15T12:00:00.000Z").toISOString(), published: true, completed: false,
        evaluationId: null, missed: false, createdAt: new Date().toISOString(),
      });
      const flagged = await teamService.mockTeamService.sweepMissed("PH-0001");
      assert.equal(flagged, 1, "admin holds manage:evaluations and the sweep runs");
      const created = store.getState().warnings.find((w) => w.staffId === "PH-0005" && w.reason.includes("Q1 2026"));
      assert.ok(created, "the sweep records the documented warning");
      const mirror = store.getState().privateRecords.find((r) => r.sourceWarningId === created.id);
      assert.ok(mirror && created.recordId === mirror.id, "sweep warnings file the same restricted mirror as the Team Manager flow");
      assert.equal(mirror.severity, "moderate");
    });
  });

  await t.test("evaluations: schedule/complete behind manage:evaluations, acknowledgement own-or-manage", async () => {
    store.resetState();
    const evaluations = await evaluationService.mockEvaluationService.listAll();
    const other = evaluations.find((e) => e.staffId !== "PH-0019" && e.evaluatorId !== "PH-0019");
    assert.ok(other, "expected a seed evaluation");
    await asIdentity({ userId: "PH-0019" }, async () => {
      await assert.rejects(() => evaluationService.mockEvaluationService.schedule({ staffId: "PH-0015", evaluatorId: "PH-0019", date: "2026-12-01T17:00:00.000Z", period: "Q4 Review" }), DemoAccessError, "schedule needs manage:evaluations");
      await assert.rejects(() => evaluationService.mockEvaluationService.complete(other.id, { scores: { moderation: 1, communication: 1, teamwork: 1, activity: 1, judgment: 1 } }), DemoAccessError, "completing someone else's evaluation needs manage:evaluations");
      await assert.rejects(() => evaluationService.mockEvaluationService.acknowledge(other.id), DemoAccessError, "acknowledging another member's evaluation needs manage:evaluations");
      const own = evaluations.find((e) => e.staffId === "PH-0019");
      if (own) {
        await evaluationService.mockEvaluationService.acknowledge(own.id);
        assert.equal(store.getState().evaluations.find((e) => e.id === own.id).acknowledged, true, "members acknowledge their own evaluation");
      }
    });
    await asIdentity({ rank: "admin" }, async () => {
      await evaluationService.mockEvaluationService.schedule({ staffId: "PH-0015", evaluatorId: "PH-0002", date: "2026-12-01T17:00:00.000Z", period: "Q4 Review" });
      assert.ok(store.getState().evaluations.some((e) => e.period === "Q4 Review" && e.staffId === "PH-0015"));
      await evaluationService.mockEvaluationService.acknowledge(other.id);
      assert.equal(store.getState().evaluations.find((e) => e.id === other.id).acknowledged, true, "manage:evaluations acknowledges on the member's behalf");
    });
  });

  await t.test("training, staff administration, announcements and community triage", async () => {
    store.resetState();
    const probeAssign = { staffId: "PH-0015", trackId: "junior", moduleIds: ["junior-m1"], dueDate: null, note: null };
    await asIdentity({ rank: "senior_mod" }, async () => {
      await assert.rejects(() => trainingService.mockTrainingService.assign(probeAssign), DemoAccessError, "senior holds neither assign:training nor team:assign_training");
      await assert.rejects(() => staffService.mockStaffService.add({ username: "newmod", displayName: "New", discordUsername: "new", discordId: "123456789012345678", tempPassword: "Temporary123", role: "junior_mod", pronouns: "", timezone: "UTC" }, "PH-0001"), DemoAccessError, "manage:staff gates hiring");
      await assert.rejects(() => staffService.mockStaffService.changeRole("PH-0015", "moderator", "PH-0001", null), DemoAccessError, "manage:staff gates rank changes");
      await assert.rejects(() => staffService.mockStaffService.changeStanding("PH-0015", "good", 8, "PH-0001", null), DemoAccessError, "senior lacks manage:standing");
      await assert.rejects(() => staffService.mockStaffService.setStatus("PH-0015", "on_leave", "PH-0001", null), DemoAccessError, "manage:staff gates leave");
      await assert.rejects(() => staffService.mockStaffService.remove("PH-0015", "PH-0001", null), DemoAccessError, "manage:staff gates removal");
      await assert.rejects(() => announcementService.mockAnnouncementService.create({ title: "Test", content: "Body", priority: "normal", pinned: false }, "PH-0001"), DemoAccessError, "manage:announcements gates announcements");
      const approved = await community.mockRequestService.updateStatus(store.getState().requests[0].id, "approved", "PH-0001", null);
      assert.equal(approved.status, "approved", "manage:requests allows senior triage");
      await assert.rejects(() => community.mockSuggestionService.updateStatus(store.getState().suggestions[0].id, "in_development"), DemoAccessError, "manage:suggestions is admin-level");
    });
    await asIdentity({ rank: "admin" }, async () => {
      await trainingService.mockTrainingService.assign(probeAssign);
      assert.ok(store.getState().trainingProgress.some((p) => p.staffId === "PH-0015" && p.moduleId === "junior-m1" && p.assignedBy === "PH-0001"));
      await assert.rejects(() => trainingService.mockTrainingService.assign({ ...probeAssign, staffId: "PH-0002" }), DemoAccessError, "rank ceiling blocks assigning training to a peer admin");
      await staffService.mockStaffService.add({ username: "newmod", displayName: "New", discordUsername: "new", discordId: "123456789012345678", tempPassword: "Temporary123", role: "junior_mod", pronouns: "", timezone: "UTC" }, "PH-0002");
      assert.ok(store.getState().staff.some((s) => s.username === "newmod"));
      await assert.rejects(() => staffService.mockStaffService.add({ username: "newowner", displayName: "Owner?", discordUsername: "own", discordId: "123456789012345679", tempPassword: "Temporary123", role: "owner", pronouns: "", timezone: "UTC" }, "PH-0002"), /below your own/, "admins cannot mint owners");
      await assert.rejects(() => staffService.mockStaffService.changeRole("PH-0015", "owner", "PH-0002", null), /rank you can assign/, "role assignment respects assignableRoles");
      await staffService.mockStaffService.changeStanding("PH-0015", "good", 8.4, "PH-0002", null);
      assert.equal(store.getState().staff.find((s) => s.id === "PH-0015").standing, "good");
      await announcementService.mockAnnouncementService.create({ title: "Test", content: "Body", priority: "normal", pinned: false }, "PH-0002");
      assert.ok(store.getState().announcements.some((a) => a.title === "Test" && a.authorId === "PH-0002"));
      await community.mockSuggestionService.updateStatus(store.getState().suggestions[0].id, "in_development");
      assert.equal(store.getState().suggestions[0].status, "in_development");
    });
  });

  await t.test("individual mentor pairing is retired: no service surface remains", async () => {
    store.resetState();
    for (const method of ["listMentorships", "assignMentor", "extendAssignment", "graduate", "endAssignment"]) {
      assert.equal(governance.mockMentorshipService[method], undefined, `mentorshipService.${method} must be gone (item 2: manual mentor assignment removed)`);
    }
    assert.equal(store.getState().mentorships, undefined, "the mock store no longer keeps a mentorship pair list");
    assert.ok(store.getState().staff.every((member) => !("mentorId" in member)), "staff records carry no individual mentor field");
  });

  await t.test("training assignment enforces permissions, the rank ceiling and the rank progression", async () => {
    store.resetState();
    const junior = () => store.getState().staff.find((s) => s.id === "PH-0019");
    const input = { staffId: "PH-0019", trackId: "junior", moduleIds: ["junior-m1"], dueDate: null, note: null };

    await asIdentity({ rank: "junior_mod" }, async () => {
      await assert.rejects(() => trainingService.mockTrainingService.assign(input), DemoAccessError, "plain members cannot assign training");
      await assert.rejects(() => trainingService.mockTrainingService.unassign("TA-SEED-1", "no longer needed"), DemoAccessError, "plain members cannot unassign training");
    });

    await asIdentity({ rank: "senior_mod" }, async () => {
      await assert.rejects(() => trainingService.mockTrainingService.assign(input), DemoAccessError, "assigning needs assign:training, which seniors do not hold");
      const rows = await trainingService.mockTrainingService.listAssignmentLog();
      assert.ok(Array.isArray(rows), "seniors can read the team training log");
    });

    await asIdentity({ rank: "admin" }, async () => {
      // Rank progression: a junior moderator can never be given a higher-rank module.
      await assert.rejects(
        () => trainingService.mockTrainingService.assign({ ...input, trackId: "admin", moduleIds: ["admin-m1"] }),
        /rank|progression|eligible/i,
        "a track above the member's rank is refused server-side, not only in the picker",
      );
      const created = await trainingService.mockTrainingService.assign(input);
      assert.ok(created.some((row) => row.trackId === "junior" && row.moduleIds.includes("junior-m1")), "an eligible module is assigned");
      const active = await trainingService.mockTrainingService.listAssignments({ staffId: "PH-0019", status: "active" });
      assert.ok(active.length > 0, "the assignment is listed for the member");
      const overview = await trainingService.mockTrainingService.memberOverview("PH-0019");
      assert.ok(overview.assigned.length > 0, "the member overview surfaces the active assignment");
      // Unassignment keeps history and requires a reason.
      const assignment = active[0];
      await assert.rejects(() => trainingService.mockTrainingService.unassign(assignment.id, "no"), /reason/i, "a short reason is refused");
      await trainingService.mockTrainingService.unassign(assignment.id, "Priorities changed for this quarter");
      const log = await trainingService.mockTrainingService.listAssignmentLog({ staffId: "PH-0019" });
      const removed = log.find((row) => row.assignment.id === assignment.id);
      assert.equal(removed.assignment.status, "unassigned", "the removed assignment stays in the log as history");
      assert.match(removed.assignment.unassignReason, /Priorities changed/, "the reason is recorded");
      assert.ok(removed.assignment.events.some((event) => event.kind === "unassigned"), "the event log records the removal");
      assert.equal(junior().mentorId, undefined, "no mentor field is written by the training flow");
    });
  });

  await t.test("the Training Builder is permission-gated, enforces lifecycle rules and hides archived content from members", async () => {
    store.resetState();
    await asIdentity({ rank: "senior_mod" }, async () => {
      await assert.rejects(() => trainingService.mockTrainingService.listCatalog(), DemoAccessError, "view:training_builder is admin-level");
    });
    await asIdentity({ rank: "admin" }, async () => {
      const catalog = await trainingService.mockTrainingService.listCatalog();
      assert.ok(catalog.some((track) => track.status === "draft"), "the builder sees drafts");
      assert.ok(catalog.some((track) => track.status === "archived"), "the builder sees archived content");

      const created = await trainingService.mockTrainingService.saveTrack({ title: "Advanced appeal writing", description: "Draft track", requirement: { kind: "rank", role: "moderator" } });
      assert.equal(created.status, "draft", "a new track always starts as a draft");
      await assert.rejects(() => trainingService.mockTrainingService.setTrackStatus(created.id, "published"), /module/i, "a track without published modules cannot be published");

      const lesson = await trainingService.mockTrainingService.saveModule({
        trackId: created.id, title: "Appeal intake", type: "lesson",
        sections: [{ heading: "Intake", body: "Read the appeal, check the evidence, then decide whether it is in scope. ".repeat(20) }],
      });
      assert.equal(lesson.status, "draft", "a new module starts as a draft");
      assert.ok(lesson.durationMinutes >= 1, "duration is derived from the authored content");
      await assert.rejects(
        () => trainingService.mockTrainingService.saveModule({ trackId: created.id, title: "Broken quiz", type: "quiz", quiz: [] }),
        /question/i,
        "a quiz without questions is refused",
      );
      await trainingService.mockTrainingService.setModuleStatus(lesson.id, "published");
      const published = await trainingService.mockTrainingService.setTrackStatus(created.id, "published");
      assert.equal(published.status, "published");

      // Members see the published course, never the drafts or archive.
      await asIdentity({ rank: "moderator" }, async () => {
        const visible = await trainingService.mockTrainingService.getTracks();
        assert.ok(visible.some((track) => track.id === created.id), "published tracks reach members");
        assert.ok(visible.every((track) => track.status === "published"), "drafts and archived tracks are never served to members");
      });

      await trainingService.mockTrainingService.setTrackStatus(created.id, "archived");
      await asIdentity({ rank: "moderator" }, async () => {
        const visible = await trainingService.mockTrainingService.getTracks();
        assert.ok(!visible.some((track) => track.id === created.id), "an archived track disappears from the member view");
      });
      await assert.rejects(() => trainingService.mockTrainingService.deleteTrack("junior"), /active assignment/i, "delete is refused while a track has active assignments");
      await trainingService.mockTrainingService.setTrackStatus(created.id, "draft");
      await trainingService.mockTrainingService.deleteTrack(created.id);
      const after = await trainingService.mockTrainingService.listCatalog();
      assert.ok(!after.some((track) => track.id === created.id), "a track with no active assignments can be deleted");
    });
  });

  store.resetState();
});

test("permissionInfo fails closed with an explicit description for unknown keys", () => {
  const catalog = loader()("src/config/permissions.catalog.ts");
  const info = catalog.permissionInfo("made:up:permission");
  assert.ok(info.description && info.description.trim().length > 0, "fallback must never be a blank description");
  assert.match(info.description, /fail closed/i);
  assert.equal(info.label, "made:up:permission");
});

test("demo store folds the implementation log into one bundle and backfills warning mirrors on load", () => {
  const storage = new Map();
  const previous = globalThis.window;
  globalThis.window = {
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v), removeItem: (k) => storage.delete(k) },
    sessionStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  try {
    const loadA = loader();
    const storeA = loadA("src/services/mock/store.ts");
    const { IMPLEMENTATION_CHANGES } = loadA("src/lib/development-log.ts");
    storeA.resetState();
    // Rewrite the persisted store back to the pre-fold legacy shape.
    const legacy = JSON.parse(storage.get("ph.mock-store"));
    const base = Date.parse("2026-06-01T12:00:00.000Z");
    legacy.developmentLog = IMPLEMENTATION_CHANGES.map((change, index) => ({
      ...change, recordedAt: new Date(base + index * 60_000).toISOString(), precision: "time",
      status: "published", version: null, build: null, source: "Demo initialization", author: null,
      createdAt: new Date(base + index * 60_000).toISOString(), updatedAt: new Date(base + index * 60_000).toISOString(),
    }));
    legacy.privateRecords = [];
    legacy.warnings.forEach((warning) => { delete warning.recordId; });
    storage.set("ph.mock-store", JSON.stringify(legacy));

    const loadB = loader(); // fresh module instance reads the legacy store
    const storeB = loadB("src/services/mock/store.ts");
    const folded = storeB.getState();
    const implIds = new Set(IMPLEMENTATION_CHANGES.map((change) => change.id));
    assert.equal(folded.developmentLog.filter((entry) => implIds.has(entry.id)).length, 0, "the seven individual rows are folded away");
    const bundle = folded.developmentLog.find((entry) => entry.id === "impl-folded-bundle");
    assert.ok(bundle, "one bundle entry represents the implementation pass");
    assert.equal(bundle.category, null);
    assert.equal(bundle.sections.length, 4);
    assert.deepEqual(bundle.sections.map((s) => s.category), ["added", "fixed", "improved", "changed"]);
    assert.equal(bundle.recordedAt, new Date(base).toISOString(), "the earliest original timestamp is preserved — never invented");
    assert.equal(bundle.title, "Staff Records, Staff History and shared dialog systems");
    for (const warning of folded.warnings) {
      const mirror = folded.privateRecords.find((record) => record.sourceWarningId === warning.id);
      assert.ok(mirror, `warning ${warning.id} gains its restricted mirror on load`);
      assert.equal(mirror.id, `pr-warn-${warning.id}`);
      assert.equal(warning.recordId, mirror.id, "the link is recorded on both sides");
      assert.equal(mirror.title, warning.reason.slice(0, 140));
      assert.equal(mirror.occurredAt, warning.createdAt, "backfill keeps the warning's own timestamps");
    }
    // Idempotency: a fresh load of the already-folded store changes nothing.
    const bundleCount = folded.developmentLog.filter((entry) => entry.id === "impl-folded-bundle").length;
    const mirrorCount = folded.privateRecords.filter((record) => record.sourceWarningId).length;
    const loadC = loader();
    const again = loadC("src/services/mock/store.ts").getState();
    assert.equal(again.developmentLog.filter((entry) => entry.id === "impl-folded-bundle").length, bundleCount);
    assert.equal(again.privateRecords.filter((record) => record.sourceWarningId).length, mirrorCount, "mirror backfill never duplicates");
  } finally {
    if (previous === undefined) delete globalThis.window;
    else globalThis.window = previous;
  }
});

test("UI permission surfaces and loading labels match the audit contract (source scan)", () => {
  // Deliverable 5: no loading labels made of ellipsis text — icons/spinners only.
  const ellipsisFiles = [
    "src/app/(portal)/dashboard/tools/calendar/page.tsx",
    "src/app/(portal)/dashboard/tools/handbook/page.tsx",
    "src/app/(portal)/dashboard/tools/resources/page.tsx",
    "src/components/domain/document-workbench.tsx",
  ];
  for (const file of ellipsisFiles) {
    const text = source(file);
    assert.ok(!/\?\s*"[^"\n]*…"\s*:/.test(text), `${file} still renders an ellipsis loading label`);
    assert.ok(!/"(?:Saving|Creating|Publishing|Acknowledging|Loading|Deleting)…"/.test(text), `${file} still contains a hardcoded ellipsis label`);
  }
  assert.ok(!/"Publish…"/.test(source("src/components/domain/document-workbench.tsx")), "Publish opens a dialog without teasing an ellipsis label");

  // Deliverable 4: the audit detail modal never shows filler placeholders.
  const auditPage = source("src/app/(portal)/dashboard/audit/page.tsx");
  assert.ok(!auditPage.includes("No specific target"), "target block is conditional");
  assert.ok(!auditPage.includes("No additional detail was recorded"), "detail block is conditional");
  assert.ok(!auditPage.includes("Not recorded"), "ip block is conditional");
  assert.match(auditPage, /can\("view:ip_details"\) && open\.ip/, "ip renders only with the permission AND a recorded value");

  // Deliverable 7: production tool list includes the two new guarded surfaces.
  const toolsPage = source("src/app/(portal)/dashboard/tools/page.tsx");
  assert.match(toolsPage, /"appearance", "sessions", "login-history"/, "sessions and login-history are production tools");
  assert.match(toolsPage, /"training-builder"\]/, "the Training Builder is a production tool, not demo-only");
  assert.ok((toolsPage.match(/can\("view:audit"\) \? auditService\.stats\(\)/g) ?? []).length >= 2, "both the summary and the export gate audit stats on view:audit");

  // Deliverable 3/9: mentorship warning UI — Warn gate and record deep link.
  const mentorship = source("src/app/(portal)/dashboard/mentorship/page.tsx");
  assert.ok(mentorship.includes('canAny(["team:issue_warning", "manage:warnings"])'), "Warn button opens for either warning authority");
  assert.ok(mentorship.includes("staff-records?record=${encodeURIComponent(warning.recordId)}"), "warning cards link to the restricted record");
  assert.ok(mentorship.includes('can("view:staff_records")'), "the deep link is gated on the restricted view");
  assert.ok(mentorship.includes("files a linked, restricted Staff Record"), "Warn modal copy explains the link");

  // Deliverable 7: management dropdown items carry their own permission gates.
  const management = source("src/app/(portal)/dashboard/management/page.tsx");
  assert.ok(management.includes('disabled={!can("manage:staff")}'), "Add/remove/rank/leave gated on manage:staff");
  assert.ok(management.includes('disabled={!can("manage:standing")}'), "standing gated on manage:standing");
  assert.ok(management.includes('disabled={!can("manage:evaluations")}'), "evaluation gated on manage:evaluations");
  assert.ok(management.includes('disabled={!can("manage:account_status")}'), "disable/terminate gated on manage:account_status");
  assert.ok(management.includes('disabled={!can("manage:sessions")}'), "rotate gated on manage:sessions");

  // Teams bulletin UI carries the team:post_bulletin grant.
  const teams = source("src/app/(portal)/dashboard/teams/page.tsx");
  assert.ok(teams.includes('can("team:post_bulletin")'), "bulletin composer is permission-gated");

  // Deliverable 1: every tool subpage shares the canonical back-nav default.
  assert.match(source("src/components/domain/tool-page.tsx"), /backLabel = "Back to Tools"/);
});
