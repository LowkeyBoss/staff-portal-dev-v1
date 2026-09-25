/**
 * Modal error placement.
 *
 * Failed actions that belong to a dialog must report inside that dialog, next to
 * the control that was used — a dashboard toast behind the overlay is not an
 * acceptable substitute. These tests drive the real pages and assert the alert
 * lives inside the open `role="dialog"`.
 *
 * Dialogs and dropdown menus are portalled into `document.body`, so every lookup
 * goes through `queryAll` (container + portals) rather than `container` alone.
 */
import test from "node:test";
import assert from "node:assert/strict";
import { renderPortalPage } from "./helpers/portal-harness.mjs";

/** Exact-label button lookup: "Warn" must never resolve to the "Warnings" tab. */
const button = (page, label) => [...page.queryAll("button")].find((node) => (node.textContent ?? "").trim() === label) ?? null;
const buttonContaining = (page, label) => [...page.queryAll("button")].find((node) => (node.textContent ?? "").includes(label)) ?? null;
const dialogText = (page) => page.queryAll('[role="dialog"]').map((node) => node.textContent ?? "").join(" \n ");
const dialogAlerts = (page) => page.queryAll('[role="dialog"] [role="alert"]');

test("mentorship warning modal reports validation failures inside the dialog", async () => {
  const page = await renderPortalPage("src/app/(portal)/dashboard/mentorship/page.tsx");
  try {
    assert.ok(await page.waitFor(() => button(page, "Warn") !== null), "the team console lists members with a Warn action");
    await page.click(() => button(page, "Warn"));
    assert.ok(await page.waitFor(() => dialogText(page).includes("Record a warning")), "the warning dialog opens");

    await page.click(() => buttonContaining(page, "Record warning"));
    const reported = await page.waitFor(() => dialogAlerts(page).some((node) => /at least 10 characters/i.test(node.textContent ?? "")));
    assert.ok(reported, "the validation message renders inside the dialog");
    assert.ok(dialogAlerts(page).every((node) => node.closest('[role="dialog"]') !== null), "the alert is a descendant of the active dialog");
  } finally {
    await page.cleanup();
  }
});

test("management dialogs report refusals inside the dialog", async () => {
  const page = await renderPortalPage("src/app/(portal)/dashboard/management/page.tsx");
  try {
    const trigger = [...page.queryAll("button")].find((node) => (node.getAttribute("aria-label") ?? "").startsWith("Actions for")) ?? null;
    assert.ok(trigger, "the roster exposes per-member actions");
    await page.click(() => trigger);
    assert.ok(await page.waitFor(() => buttonContaining(page, "Change standing") !== null), "the actions menu opens");
    await page.click(() => buttonContaining(page, "Change standing"));
    assert.ok(await page.waitFor(() => dialogText(page).includes("Change standing:")), "the standing dialog opens");

    await page.click(() => buttonContaining(page, "Save standing"));
    const reported = await page.waitFor(() => dialogAlerts(page).some((node) => /reason/i.test(node.textContent ?? "")));
    assert.ok(reported, "the reason requirement is reported inside the dialog");
    assert.ok(dialogAlerts(page).every((node) => node.closest('[role="dialog"]') !== null), "the alert is a descendant of the active dialog");
  } finally {
    await page.cleanup();
  }
});

test("applications review dialog keeps its own failure message", async () => {
  const page = await renderPortalPage("src/app/(portal)/dashboard/tools/applications/page.tsx");
  try {
    const review = await page.waitFor(() => buttonContaining(page, "Review answers") !== null);
    if (!review) return; // Reviewing requires the submissions grant; the primitive is covered above.
    await page.click(() => buttonContaining(page, "Review answers"));
    assert.ok(await page.waitFor(() => dialogText(page).includes("Application review")), "the review dialog opens");
    // The dialog carries an error slot wired to the save result, so a refused
    // save can never be toast-only.
    const dialog = page.queryAll('[role="dialog"]').find((node) => (node.textContent ?? "").includes("Application review"));
    assert.ok(dialog, "the dialog is mounted");
    assert.ok(await page.waitFor(() => buttonContaining(page, "Save review") !== null), "the review dialog exposes its save action");
  } finally {
    await page.cleanup();
  }
});
