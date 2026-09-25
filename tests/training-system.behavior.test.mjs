/**
 * Training system behaviour: the policy library, the demo service contract and
 * the Settings → Interface link-preview preference.
 *
 * These run the real TypeScript modules in-process (no rendering), so the
 * assertions are about behaviour: who may assign what, what a member can see,
 * what happens to history when an assignment is removed, and how the new
 * preference fails closed.
 */
import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { browserDom, mount, serviceRegistry } from "./helpers/dom.mjs";
import { loader } from "./helpers/load-ts.mjs";

/** Stubs a browser identity: rank override + optional signed-in session. */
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

test("training policy: rank progression is one-way and archived content is builder-only", async (t) => {
  const load = loader();
  const policy = load("src/lib/training.ts");
  const tracks = load("src/data/training.ts");

  const junior = { id: "PH-0019", role: "junior_mod" };
  const admin = { id: "PH-0002", role: "admin" };

  await t.test("requirement helpers describe who a track is for", () => {
    assert.equal(policy.requirementLabel({ requirement: { kind: "everyone" } }), "Everyone");
    assert.equal(policy.requirementLabel({ requirement: { kind: "rank", role: "moderator" } }), "Moderator and above");
    assert.equal(policy.meetsRankRequirement({ requirement: { kind: "everyone" } }, "junior_mod"), true);
    assert.equal(policy.meetsRankRequirement({ requirement: { kind: "rank", role: "admin" } }, "junior_mod"), false);
    assert.equal(policy.meetsRankRequirement({ requirement: { kind: "rank", role: "moderator" } }, "admin"), true);
  });

  await t.test("a member may receive their own rank or lower, never higher", () => {
    const juniorTrack = tracks.TRAINING_TRACKS.find((track) => track.requirement.kind === "rank" && track.requirement.role === "junior_mod");
    const adminTrack = tracks.TRAINING_TRACKS.find((track) => track.requirement.kind === "rank" && track.requirement.role === "admin");
    assert.ok(juniorTrack && adminTrack, "the authored curriculum has a junior and an admin track");

    assert.equal(policy.isWithinRankProgression(juniorTrack, "junior_mod"), true, "own-rank training is assignable");
    assert.equal(policy.isWithinRankProgression(adminTrack, "junior_mod"), false, "higher-rank training never is");
    assert.equal(policy.isWithinRankProgression(adminTrack, "admin"), true);

    const check = policy.checkModuleAssignable(adminTrack, junior);
    assert.equal(check.ok, false);
    assert.match(check.reason, /rank|above/i);
    assert.equal(policy.checkModuleAssignable(juniorTrack, junior).ok, true);
    assert.equal(policy.checkModuleAssignable(juniorTrack, admin).ok, true, "an admin may still refresh lower-rank training");
  });

  await t.test("named eligibility grants a track without changing its rank requirement", () => {
    const track = { requirement: { kind: "rank", role: "admin" }, eligibleStaffIds: ["PH-0019"], status: "published" };
    assert.equal(policy.isEligibleForTrack(track, { id: "PH-0019", role: "junior_mod" }), true);
    assert.equal(policy.isEligibleForTrack(track, { id: "PH-0015", role: "junior_mod" }), false);
    const check = policy.checkModuleAssignable(track, { id: "PH-0019", role: "junior_mod" });
    assert.equal(check.ok, true, "explicit eligibility satisfies the requirement check");
    assert.equal(policy.isWithinRankProgression(track, "junior_mod"), false, "but the module picker still filters by rank");
  });

  await t.test("published visibility hides drafts and archives; the builder sees everything", () => {
    const publishedLesson = () => [{ id: "m1", status: "published", order: 1, type: "article", title: "Module", sections: [], quiz: [] }];
    const draftLesson = () => [{ id: "m1", status: "draft", order: 1, type: "article", title: "Module", sections: [], quiz: [] }];
    const sample = [
      { id: "a", status: "published", order: 1, requirement: { kind: "everyone" }, eligibleStaffIds: [], modules: publishedLesson() },
      { id: "b", status: "draft", order: 2, requirement: { kind: "everyone" }, eligibleStaffIds: [], modules: draftLesson() },
      { id: "c", status: "archived", order: 3, requirement: { kind: "everyone" }, eligibleStaffIds: [], modules: publishedLesson() },
    ];
    const visible = policy.visibleTracksFor(sample, { id: "PH-0019", role: "junior_mod" });
    assert.deepEqual(visible.map((track) => track.id), ["a"], "members only ever see published content");
    assert.deepEqual(policy.builderTracks(sample).map((track) => track.id).sort(), ["a", "b", "c"], "the builder sees drafts and archives");
    assert.deepEqual(policy.visibleTracksFor(sample, { id: "PH-0002", role: "admin" }, { includeDrafts: true }).map((track) => track.id).sort(), ["a", "b"], "includeDrafts is for authoring surfaces only, and never restores archives");
  });

  await t.test("completion time is derived from content", () => {
    const short = policy.estimateModuleMinutes({ sections: [{ heading: "A", body: "One short paragraph." }] });
    const long = policy.estimateModuleMinutes({ sections: [{ heading: "A", body: "word ".repeat(900) }] });
    assert.ok(short >= 1);
    assert.ok(long > short, "longer content estimates longer");
  });
});

test("demo training service: assignment, history and completion behaviour", async (t) => {
  const load = loader();
  const { APP_CONFIG } = load("src/config/app.config.ts");
  APP_CONFIG.mock.minDelayMs = 0;
  APP_CONFIG.mock.maxDelayMs = 0;
  const store = load("src/services/mock/store.ts");
  const security = load("src/services/mock/security.ts");
  const training = load("src/services/mock/training.ts");
  const { DemoAccessError } = security;

  await t.test("the seeded log exposes per-member assignments with names and progress", async () => {
    store.resetState();
    await asIdentity({ rank: "admin" }, async () => {
      const log = await training.mockTrainingService.listAssignmentLog();
      assert.ok(log.length >= 3, "the demo seeds active and completed assignments");
      const active = log.filter((row) => row.assignment.status === "active");
      assert.ok(active.length > 0, "at least one active assignment");
      const row = active[0];
      assert.ok(row.staff && row.staff.displayName, "each row names the member");
      assert.ok(row.assignedByStaff && row.assignedByStaff.displayName, "and who assigned it");
      assert.ok(row.assignment.assignedAt, "with the assignment date");
      assert.ok(row.modules.length === row.assignment.moduleIds.length, "the specific modules are included");
      assert.ok(row.progress >= 0 && row.progress <= 100, "progress is a percentage");
    });
  });

  await t.test("assigning, completing and unassigning keep an auditable history", async () => {
    store.resetState();
    await asIdentity({ rank: "admin" }, async () => {
      const track = (await training.mockTrainingService.listCatalog()).find((entry) => entry.id === "junior");
      const published = track.modules.filter((entry) => entry.status === "published").slice(0, 2);
      assert.ok(published.length === 2, "the junior track has at least two published modules");
      const [first, second] = published;

      const created = await training.mockTrainingService.assign({ staffId: "PH-0019", trackId: track.id, moduleIds: published.map((entry) => entry.id), dueDate: null, note: "Follow the checklist." });
      const assignment = created.find((row) => row.moduleIds.includes(first.id));
      assert.equal(assignment.status, "active");

      const before = await training.mockTrainingService.memberOverview("PH-0019");
      assert.ok(before.assigned.some((entry) => entry.module.id === first.id), "the module shows as currently assigned");

      await asIdentity({ rank: "junior_mod", userId: "PH-0019" }, async () => {
        const overview = await training.mockTrainingService.memberOverview("PH-0019");
        assert.ok(overview.required.length > 0, "outstanding modules are listed for the member themselves");
        assert.ok(overview.locked.length > 0, "rank-locked modules are listed for transparency");
        await training.mockTrainingService.completeModule("PH-0019", first.id, 92);
      });

      await asIdentity({ rank: "admin" }, async () => {
        const completions = await training.mockTrainingService.listCompletions({ staffId: "PH-0019" });
        const finished = completions.find((row) => row.module.id === first.id);
        assert.ok(finished, "the completion appears in the completed-training history");
        assert.equal(finished.score, 92);
        assert.ok(finished.completedAt);
        assert.ok(finished.track.title && finished.module.title, "history rows carry the track and module titles");

        const log = await training.mockTrainingService.listAssignmentLog({ staffId: "PH-0019" });
        const row = log.find((entry) => entry.assignment.id === assignment.id);
        assert.ok(row.assignment.events.some((event) => event.kind === "module_completed"), "the assignment log records the completion");
        assert.equal(row.completedModules, 1, "one of the two assigned modules is complete");
        assert.equal(row.progress, 50, "progress follows the completed modules");
        assert.equal(row.assignment.status, "active", `the assignment stays active while ${second.id} is outstanding`);

        await training.mockTrainingService.unassign(assignment.id, "Training priorities changed for this quarter");
        const after = await training.mockTrainingService.listAssignmentLog({ staffId: "PH-0019" });
        const removed = after.find((entry) => entry.assignment.id === assignment.id);
        assert.equal(removed.assignment.status, "unassigned", "removed assignments stay in the log as history");
        assert.equal(removed.assignment.unassignReason, "Training priorities changed for this quarter");
        assert.ok(removed.assignment.events.some((event) => event.kind === "unassigned"), "the removal is in the event log");
        const completionsAfter = await training.mockTrainingService.listCompletions({ staffId: "PH-0019" });
        assert.ok(completionsAfter.some((entry) => entry.module.id === first.id), "completed work is not withdrawn when an assignment is removed");
      });
    });
  });

  await t.test("permissions and the rank ceiling gate every write", async () => {
    store.resetState();
    const input = { staffId: "PH-0019", trackId: "junior", moduleIds: ["junior-m1"], dueDate: null, note: null };
    await asIdentity({ rank: "senior_mod" }, async () => {
      await assert.rejects(() => training.mockTrainingService.assign(input), DemoAccessError, "seniors cannot assign");
      await assert.rejects(() => training.mockTrainingService.listCatalog(), DemoAccessError, "seniors cannot open the builder");
      assert.ok(Array.isArray(await training.mockTrainingService.listAssignmentLog()), "seniors can read the team training log");
    });
    await asIdentity({ rank: "admin" }, async () => {
      await assert.rejects(() => training.mockTrainingService.assign({ ...input, staffId: "PH-0002" }), DemoAccessError, "the ceiling blocks assigning training to a peer admin");
      await assert.rejects(() => training.mockTrainingService.assign({ ...input, trackId: "admin", moduleIds: ["admin-m1"] }), /rank|progression|eligible/i, "rank progression is enforced server-side");
      await assert.rejects(() => training.mockTrainingService.unassign("TA-SEED-1", "no"), /reason/i, "a reason is required to unassign");
    });
  });

  await t.test("builder lifecycle: draft → publish → archive, and delete only with no live assignment", async () => {
    store.resetState();
    await asIdentity({ rank: "admin" }, async () => {
      const catalog = await training.mockTrainingService.listCatalog();
      assert.ok(catalog.some((track) => track.status === "draft"), "drafts are visible in the builder");
      assert.ok(catalog.some((track) => track.status === "archived"), "archived content is visible in the builder");

      await asIdentity({ rank: "junior_mod", userId: "PH-0019" }, async () => {
        const member = await training.mockTrainingService.getTracks();
        assert.ok(member.every((track) => track.status === "published"), "members never receive drafts or archives");
      });

      const track = await training.mockTrainingService.saveTrack({ title: "Escalation handling", description: "Draft", requirement: { kind: "everyone" } });
      assert.equal(track.status, "draft");
      await assert.rejects(() => training.mockTrainingService.setTrackStatus(track.id, "published"), /module/i, "a track with no published module cannot be published");
      const lesson = await training.mockTrainingService.saveModule({ trackId: track.id, title: "First response", type: "article", sections: [{ heading: "Start", body: "Read the ticket fully before replying." }] });
      assert.ok(lesson.durationMinutes >= 1, "duration is derived, not supplied");
      await training.mockTrainingService.setModuleStatus(lesson.id, "published");
      assert.equal((await training.mockTrainingService.setTrackStatus(track.id, "published")).status, "published");
      await assert.rejects(() => training.mockTrainingService.deleteTrack("junior"), /active assignment/i, "a track with live assignments cannot be deleted");
      await training.mockTrainingService.deleteTrack(track.id);
      assert.ok(!(await training.mockTrainingService.listCatalog()).some((entry) => entry.id === track.id), "a clean track can be deleted");
    });
  });
});

test("Settings → Interface: the link preview preference defaults off and fails closed", async () => {
  const load = loader();
  const { DEFAULT_APPEARANCE } = load("src/lib/types.ts");
  const { normalizeAppearance } = load("src/lib/appearance.ts");

  assert.equal(DEFAULT_APPEARANCE.linkPreviewBehavior, "disabled", "the preference is disabled by default");
  assert.equal(normalizeAppearance({}).linkPreviewBehavior, "disabled");
  assert.equal(normalizeAppearance({ linkPreviewBehavior: "hover" }).linkPreviewBehavior, "hover");
  // Unknown or malformed values never enable a feature: fail closed.
  assert.equal(normalizeAppearance({ linkPreviewBehavior: "always" }).linkPreviewBehavior, "disabled");
  assert.equal(normalizeAppearance({ linkPreviewBehavior: 1 }).linkPreviewBehavior, "disabled");
  // The retired fake browser toggle is still stripped from stored state.
  assert.ok(!("linkPreview" in normalizeAppearance({ linkPreview: true })), "the retired browser-status toggle stays removed");
});

test("link destination previews: off by default, in-portal card only when the account opts in", async () => {
  const { DEFAULT_APPEARANCE } = loader()("src/lib/types.ts");
  const restoreGlobals = () => {
    for (const key of ["window", "document", "HTMLElement", "Node", "Event", "MouseEvent", "KeyboardEvent", "requestAnimationFrame", "cancelAnimationFrame", "localStorage", "sessionStorage", "IS_REACT_ACT_ENVIRONMENT", "getComputedStyle", "MutationObserver", "ResizeObserver", "IntersectionObserver"]) {
      delete globalThis[key];
    }
  };

  /** Mounts the real ThemeProvider + LinkPreviewLayer with a chosen stored preference. */
  const setup = async (preference) => {
    const dom = browserDom("https://portal.test/dashboard");
    const services = serviceRegistry().services;
    // The provider loads the account preference on mount; this stub is that
    // stored preference, so the layer is exercised through the real provider.
    services.settingsService.load = async () => ({ appearance: { ...DEFAULT_APPEARANCE, linkPreviewBehavior: preference } });
    services.settingsService.saveAppearance = async () => undefined;
    const load = loader({ stubs: { "@/services": services } });
    const theme = load("src/providers/theme-provider.tsx");
    const { LinkPreviewLayer } = load("src/components/domain/link-preview.tsx");
    const rendered = await mount(
      React.createElement(
        theme.ThemeProvider,
        null,
        React.createElement(
          React.Fragment,
          null,
          React.createElement("a", { href: "/dashboard/tools/training" }, "Training Builder"),
          React.createElement("a", { href: "https://example.com", target: "_blank" }, "External"),
          React.createElement(LinkPreviewLayer, null),
        ),
      ),
      { settleMs: 500, steps: 5 },
    );
    const hover = async (selector) => {
      const anchor = rendered.container.querySelector(selector);
      anchor.dispatchEvent(new globalThis.MouseEvent("pointerover", { bubbles: true, clientX: 40, clientY: 40 }));
      await rendered.settle(400);
    };
    return { rendered, hover, dom };
  };

  // Default (disabled): the layer attaches nothing, so no card can ever appear.
  {
    const { rendered, hover, dom } = await setup("disabled");
    try {
      assert.equal(document.querySelector("[data-link-preview]"), null, "no preview exists while the preference is off");
      await hover('a[href="/dashboard/tools/training"]');
      assert.equal(document.querySelector("[data-link-preview]"), null, "hovering changes nothing while the preference is off");
    } finally {
      await rendered.unmount();
      dom.restore();
      restoreGlobals();
    }
  }

  // Opted in: the in-portal card names the destination, dismisses with Escape,
  // and never claims off-portal links.
  {
    const { rendered, hover, dom } = await setup("hover");
    try {
      await hover('a[href="/dashboard/tools/training"]');
      const card = await rendered.waitFor(() => document.querySelector("[data-link-preview]"));
      assert.ok(card, "the in-portal card appears on hover when the account enables it");
      const text = document.querySelector("[data-link-preview]").textContent;
      assert.match(text, /Tools › Training/, "the card names the destination derived from the link itself");
      assert.match(text, /Portal path \/dashboard\/tools\/training/, "and shows the exact portal path it will open");
      assert.equal(document.querySelector("[data-link-preview]").getAttribute("role"), "tooltip");
      document.dispatchEvent(new globalThis.KeyboardEvent("keydown", { key: "Escape" }));
      assert.ok(await rendered.waitFor(() => !document.querySelector("[data-link-preview]")), "Escape dismisses the card");
      await hover('a[href^="https://example.com"]');
      assert.equal(document.querySelector("[data-link-preview]"), null, "new-tab/off-portal links are never previewed by the portal");
    } finally {
      await rendered.unmount();
      dom.restore();
      restoreGlobals();
    }
  }
});
