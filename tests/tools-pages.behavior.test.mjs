/**
 * Tools navigation contract + Staff Records regression.
 *
 * Every page the Tools hub links to must render the same "← Back to Tools"
 * shell (same label, icon, target and placement) and must mount without a render
 * error. The Staff Records case is a direct regression guard: `ResolveDialog`
 * resets its draft during render and used to loop on mount ("Too many
 * re-renders") when no record was selected.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { renderPortalPage } from "./helpers/portal-harness.mjs";

const TOOL_PAGES = [
  ["src/app/(portal)/dashboard/tools/permissions/page.tsx", "/dashboard/tools/permissions"],
  ["src/app/(portal)/dashboard/tools/handbook/page.tsx", "/dashboard/tools/handbook"],
  ["src/app/(portal)/dashboard/tools/resources/page.tsx", "/dashboard/tools/resources"],
  ["src/app/(portal)/dashboard/tools/articles/page.tsx", "/dashboard/tools/articles"],
  ["src/app/(portal)/dashboard/tools/calendar/page.tsx", "/dashboard/tools/calendar"],
  ["src/app/(portal)/dashboard/tools/teams/page.tsx", "/dashboard/tools/teams"],
  ["src/app/(portal)/dashboard/tools/staff-records/page.tsx", "/dashboard/tools/staff-records"],
  ["src/app/(portal)/dashboard/tools/staff-history/page.tsx", "/dashboard/tools/staff-history"],
  ["src/app/(portal)/dashboard/tools/applications/page.tsx", "/dashboard/tools/applications"],
  ["src/app/(portal)/dashboard/tools/sessions/page.tsx", "/dashboard/tools/sessions"],
  ["src/app/(portal)/dashboard/tools/training/page.tsx", "/dashboard/tools/training"],
  ["src/app/(portal)/dashboard/tools/login-history/page.tsx", "/dashboard/tools/login-history"],
  ["src/app/(portal)/dashboard/audit/page.tsx", "/dashboard/audit"],
  ["src/app/(portal)/dashboard/analytics/page.tsx", "/dashboard/analytics"],
  ["src/app/(portal)/dashboard/mentorship/page.tsx", "/dashboard/mentorship"],
];

/** The hub's own back-link contract: identical wording, icon and target everywhere. */
function assertBackToTools(rendered, url) {
  const links = [...rendered.container.querySelectorAll("a")].filter((anchor) => (anchor.textContent ?? "").trim() === "Back to Tools");
  assert.equal(links.length, 1, `${url} must render exactly one "Back to Tools" link (found ${links.length})`);
  const link = links[0];
  assert.equal(link.getAttribute("href"), "/dashboard/tools", `${url} back link must target the Tools hub`);
  assert.notEqual(link.querySelector("svg, span"), null, `${url} back link must render the icon`);
  assert.match(link.className, /mb-4/, `${url} back link must keep the shared spacing`);
  assert.match(link.className, /text-sm/, `${url} back link must keep the shared typography`);
}

for (const [file, path] of TOOL_PAGES) {
  test(`${path} mounts and keeps the shared Back to Tools shell`, async () => {
    const rendered = await renderPortalPage(file, { url: `https://portal.test${path}` });
    try {
      assert.deepEqual(rendered.errors, [], `${path} must not throw while rendering`);
      assert.equal(rendered.container.querySelector("[data-render-error]"), null);
      assertBackToTools(rendered, path);
      assert.ok(rendered.text().length > 40, `${path} must render content`);
    } finally {
      await rendered.cleanup();
    }
  });
}

test("Staff Records mounts, lists records and opens the resolve dialog without looping", async () => {
  const rendered = await renderPortalPage("src/app/(portal)/dashboard/tools/staff-records/page.tsx", { url: "https://portal.test/dashboard/tools/staff-records" });
  try {
    assert.deepEqual(rendered.errors, [], "the page must mount cleanly (the ResolveDialog reset previously looped on mount)");
    const text = rendered.text();
    assert.match(text, /Staff Records/);
    assert.match(text, /Verbal warning|Final warning|Documented warning/, "seeded warning records must be listed");

    // Open a record, then its resolve dialog: the draft reset must run once, not on every render.
    await rendered.click(() => [...rendered.container.querySelectorAll("button")].find((button) => /View record/.test(button.textContent ?? "")));
    await rendered.settle(300, 3);
    const resolve = rendered.queryAll("button").find((button) => (button.textContent ?? "").trim() === "Resolve");
    assert.ok(resolve, "an open record must offer the resolve action");
    await rendered.click(() => resolve);
    await rendered.settle(400, 3);
    assert.deepEqual(rendered.errors, [], "opening the resolve dialog must not re-enter the render loop");
    assert.equal(rendered.container.querySelector("[data-render-error]"), null);
    assert.match(rendered.bodyText(), /Resolve staff record/, "the dialog must render its own contextual form");
    assert.match(rendered.bodyText(), /Outcome \/ resolution/, "the dialog must expose its own resolution input");
  } finally {
    await rendered.cleanup();
  }
});

test("Settings exposes the Tools back link only when opened from the Tools hub", async () => {
  const direct = await renderPortalPage("src/app/(portal)/dashboard/settings/page.tsx", { url: "https://portal.test/dashboard/settings" });
  try {
    assert.deepEqual(direct.errors, []);
    assert.equal([...direct.container.querySelectorAll("a")].filter((a) => (a.textContent ?? "").trim() === "Back to Tools").length, 0, "plain Settings visits keep their own navigation");
  } finally {
    await direct.cleanup();
  }

  const fromTools = await renderPortalPage("src/app/(portal)/dashboard/settings/page.tsx", { url: "https://portal.test/dashboard/settings?section=appearance&from=tools" });
  try {
    assert.deepEqual(fromTools.errors, []);
    assertBackToTools(fromTools, "/dashboard/settings?from=tools");
    assert.match(fromTools.text(), /Appearance|Theme/i, "the deep link must open the appearance section");
  } finally {
    await fromTools.cleanup();
  }
});

test("every tool page reachable from the hub is declared in the hub's production gate list", async () => {
  const { readFileSync } = await import("node:fs");
  const hub = readFileSync("src/app/(portal)/dashboard/tools/page.tsx", "utf8");
  for (const [, path] of TOOL_PAGES) {
    const href = path.replace("/dashboard", "");
    assert.ok(hub.includes(`href: "/dashboard${href}"`), `the Tools hub must link ${path}`);
  }
});

test("Training Builder shows drafts and archives; the member Training page and overviews never do", async () => {
  // The management tool is the only place archived/draft content is listed.
  const builder = await renderPortalPage("src/app/(portal)/dashboard/tools/training/page.tsx");
  try {
    const listed = await builder.waitFor(() => builder.bodyText().includes("Legacy onboarding (archived example)"));
    assert.ok(listed, "the Training Builder lists the archived track");
    assert.ok(builder.bodyText().includes("Event Host Certification (example draft)"), "and the draft track");
    // Archive controls are present for a curator, with the draft/archived statuses labelled.
    assert.ok(builder.bodyText().includes("Archived"), "the archived status is labelled in the tool");
    assert.ok(builder.bodyText().includes("Draft"), "the draft status is labelled in the tool");
    assert.ok(builder.errors.length === 0, `the builder must mount cleanly: ${builder.errors.join(" | ")}`);
  } finally {
    await builder.cleanup();
  }

  const member = await renderPortalPage("src/app/(portal)/dashboard/training/page.tsx");
  try {
    const text = member.bodyText();
    assert.ok(!text.includes("Legacy onboarding (archived example)"), "archived tracks are hidden from the member Training page");
    assert.ok(!text.includes("Event Host Certification (example draft)"), "draft tracks are hidden from the member Training page");
  } finally {
    await member.cleanup();
  }
});
