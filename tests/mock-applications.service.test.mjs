import { test } from "node:test";
import assert from "node:assert/strict";

function makeStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

globalThis.window = { localStorage: makeStorage(), sessionStorage: makeStorage() };
const { loader } = await import("./helpers/load-ts.mjs");
const load = loader({ stubs: {} });
const { applicationsService } = load("src/services/index.ts");
const store = load("src/services/mock/store.ts");
const { DemoAccessError } = load("src/services/mock/security.ts");
const { validateApplicationAnswers } = load("src/lib/applications.ts");

function login(staffId = null) {
  if (staffId) window.localStorage.setItem("ph.session", JSON.stringify({ userId: staffId }));
  else window.localStorage.removeItem("ph.session");
}

function answersFor(questions) {
  return Object.fromEntries(questions.map((question) => {
    switch (question.type) {
      case "short_text":
      case "long_text": {
        const base = "I want to help build a welcoming and supportive community for everyone.";
        const min = question.minLength ?? 0;
        return [question.id, base.slice(0, question.maxLength ?? base.length).padEnd(Math.min(min, question.maxLength ?? min), "x")];
      }
      case "single_choice": return [question.id, question.options[0].id];
      case "multiple_choice": {
        const count = Math.max(1, question.minSelections ?? 1);
        return [question.id, question.options.slice(0, Math.min(count, question.maxSelections ?? question.options.length)).map((option) => option.id)];
      }
      case "yes_no": return [question.id, true];
      case "date": return [question.id, "2026-09-23"];
      case "number": {
        const min = question.min ?? 0;
        const max = question.max ?? min + 1;
        return [question.id, Math.min(Math.max(1, min), max)];
      }
      default: throw new Error(`Unhandled question type: ${question.type}`);
    }
  }));
}

test("demo applications preserve versioned snapshots, duplicate policy, notifications and profile privacy", async () => {
  store.resetState();
  login(); // Owner demo account
  const seed = store.getState();
  const owner = seed.staff.find((member) => member.role === "owner" && member.account.status === "active");
  assert.ok(owner, "seed should have an active demo owner");

  const manager = await applicationsService.get();
  assert.ok(manager.forms.length >= 2);
  assert.ok(manager.forms.every((form) => form.isDemo), "sample forms must be marked as demo data");
  const published = manager.forms.find((form) => form.id === manager.settings.activeFormId);
  assert.ok(published);
  assert.equal(published.status, "published");

  const before = await applicationsService.listSubmissions();
  assert.ok(before.every((submission) => submission.isDemo), "sample responses must be marked as demo data");
  const firstEmail = "repeat.applicant@example.invalid";
  const payload = { applicantName: "Sample Applicant", applicantEmail: firstEmail, answers: answersFor(published.questions), companyWebsite: "" };
  await applicationsService.submitPublic(payload);
  await applicationsService.submitPublic(payload);
  const repeated = (await applicationsService.listSubmissions()).filter((submission) => submission.applicantEmail === firstEmail);
  assert.equal(repeated.length, 2, "a form configured for multiple applications should accept more than one response per person");
  assert.ok(repeated.every((submission) => submission.formId === published.id && submission.formVersion === published.versionLabel));
  assert.ok(repeated.every((submission) => submission.formSnapshot.questions.map((question) => question.id).join(",") === published.questions.map((question) => question.id).join(",")));

  await assert.rejects(
    applicationsService.saveForm(published.id, { ...published, updatedAt: published.updatedAt }),
    (error) => error instanceof DemoAccessError && /immutable/i.test(error.message),
  );

  const version = await applicationsService.duplicateForm(published.id, "99-test");
  const draft = version.forms.find((form) => form.versionLabel === "99-test");
  assert.ok(draft && draft.status === "draft");
  const saved = await applicationsService.saveForm(draft.id, {
    ...draft,
    updatedAt: draft.updatedAt,
    settings: { ...draft.settings, allowMultipleSubmissions: false },
  });
  const updatedDraft = saved.forms.find((form) => form.id === draft.id);
  assert.ok(updatedDraft);
  await applicationsService.transitionForm(draft.id, "publish");

  const limitedPayload = { applicantName: "One-Time Applicant", applicantEmail: "one.time@example.invalid", answers: answersFor(updatedDraft.questions), companyWebsite: "" };
  await applicationsService.submitPublic(limitedPayload);
  await applicationsService.submitPublic(limitedPayload);
  const limited = (await applicationsService.listSubmissions()).filter((submission) => submission.applicantEmail === limitedPayload.applicantEmail);
  assert.equal(limited.length, 1, "repeat submissions must be blocked when disabled on that exact form version");
  assert.equal(limited[0].formId, draft.id);
  assert.equal(limited[0].formVersion, "99-test");
  assert.equal(limited[0].formSnapshot.title, updatedDraft.title);

  const notificationCount = seed.notifications.filter((notification) => notification.userId === owner.id).length;
  await applicationsService.set({ open: false });
  assert.equal((await applicationsService.getPublic()).open, false);
  assert.ok(store.getState().notifications.filter((notification) => notification.userId === owner.id).length > notificationCount, "closing applications should notify the owner");
  await applicationsService.set({ open: true });
  assert.equal((await applicationsService.getPublic()).open, true);

  const applicant = seed.staff.find((member) => member.email && member.account.status === "active");
  assert.ok(applicant?.email, "sample staff should have an email for the profile-link test");
  const linkedPayload = { applicantName: applicant.displayName, applicantEmail: applicant.email, answers: answersFor(updatedDraft.questions), companyWebsite: "" };
  await applicationsService.submitPublic(linkedPayload);
  const linkedSubmission = (await applicationsService.listSubmissions()).find((submission) => submission.applicantEmail.toLowerCase() === applicant.email.toLowerCase());
  assert.ok(linkedSubmission);

  await applicationsService.updateSubmission({ id: linkedSubmission.id, applicantStaffId: applicant.id, status: "reviewing" });
  const afterLink = store.getState().notifications.filter((notification) => notification.userId === applicant.id && notification.title === "Application response linked").length;
  assert.equal(afterLink, 1);
  await applicationsService.updateSubmission({ id: linkedSubmission.id, status: "reviewing" });
  assert.equal(store.getState().notifications.filter((notification) => notification.userId === applicant.id && notification.title === "Application status updated").length, 0, "an unchanged review status should not send a duplicate notification");
  await applicationsService.updateSubmission({ id: linkedSubmission.id, status: "shortlisted" });
  assert.equal(store.getState().notifications.filter((notification) => notification.userId === applicant.id && notification.title === "Application status updated").length, 1);
  assert.ok((await applicationsService.getProfileHistory(applicant.id)).some((item) => item.submissionId === linkedSubmission.id));

  const senior = seed.staff.find((member) => member.role === "senior_mod" && member.account.status === "active");
  assert.ok(senior);
  login(senior.id);
  await assert.rejects(applicationsService.getProfileHistory(owner.id), DemoAccessError, "a senior viewer cannot bypass disabled profile history consent");
  const administrator = seed.staff.find((member) => member.role === "admin" && member.account.status === "active");
  assert.ok(administrator);
  login(administrator.id);
  await applicationsService.getProfileHistory(owner.id);
  assert.ok(store.getState().audit.some((entry) => entry.action === "application.history_viewed_bypass" && entry.targetId === owner.id));

  window.localStorage.setItem("ph.impersonation", "true");
  await assert.rejects(applicationsService.getProfileHistory(owner.id), DemoAccessError, "application history must be blocked during impersonation");
  window.localStorage.removeItem("ph.impersonation");
  login();
});

test("application answer validation rejects impossible calendar dates", () => {
  const question = { id: "start-date", type: "date", prompt: "Start date", helpText: "", required: true, options: [] };
  assert.deepEqual(validateApplicationAnswers([question], { "start-date": "2026-02-31" }), { "start-date": "Choose a valid date." });
  assert.deepEqual(validateApplicationAnswers([question], { "start-date": "2026-02-28" }), {});
});
