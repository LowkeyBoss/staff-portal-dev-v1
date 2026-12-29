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
  assert.equal(manager.forms.length, 4, "the demo seed has four materially different synthetic form examples");
  assert.ok(manager.forms.every((form) => form.isDemo && /fictional demo|synthetic/i.test(`${form.title} ${form.description}`)), "sample forms must be visibly marked as fictional demo data");
  assert.equal(new Set(manager.forms.map((form) => form.title)).size, 4);
  assert.deepEqual(new Set(manager.forms.map((form) => form.status)), new Set(["published", "archived", "draft"]));
  assert.ok(new Set(manager.forms.flatMap((form) => form.questions.map((question) => question.type))).size >= 6, "examples should exercise materially different question formats");
  const published = manager.forms.find((form) => form.id === manager.settings.activeFormId);
  assert.ok(published);
  assert.equal(published.status, "published");

  const diagnosticRow=store.getState().applicationSubmissions.find(s=>s.id==='DEMO-APP-SEED-SUB-001');
  diagnosticRow.sourceMetadata={...diagnosticRow.sourceMetadata,privateDiagnostic:'192.0.2.19'};
  const before = await applicationsService.listSubmissions();
  assert.ok(!JSON.stringify(before).includes('192.0.2.19'));assert.equal(diagnosticRow.sourceMetadata.privateDiagnostic,'192.0.2.19');
  assert.equal(before.length, 6);
  assert.ok(before.every((submission) => submission.isDemo), "sample responses must be marked as demo data");
  const seededCounts = Object.fromEntries(["PH-0009", "PH-0011", "PH-0015"].map((staffId) => [staffId, before.filter((submission) => submission.applicantStaffId === staffId).length]));
  assert.deepEqual(seededCounts, { "PH-0009": 1, "PH-0011": 2, "PH-0015": 3 });
  for (const submission of before) {
    const source = manager.forms.find((form) => form.id === submission.formId);
    assert.ok(source, "every sample history must point to a known seeded form");
    assert.equal(submission.formVersion, submission.formSnapshot.versionLabel);
    assert.equal(submission.formVersion, source.versionLabel);
    assert.deepEqual(submission.formSnapshot.questions, source.questions, "snapshots retain exact question IDs, labels, and types");
    assert.deepEqual(Object.keys(submission.answers).sort(), source.questions.map((question) => question.id).sort());
    assert.equal(new Date(submission.submittedAt).toISOString(), submission.submittedAt, "sample timestamps must be fixed valid ISO values");
    assert.match(submission.applicantName, /^Synthetic Applicant /);
    assert.match(submission.applicantEmail, /@example\.invalid$/);
  }
  for (const [staffId, count] of Object.entries(seededCounts)) {
    assert.equal((await applicationsService.getProfileHistory(staffId)).length, count);
  }
  const opsSeed = before.find((submission) => submission.id === "DEMO-APP-SEED-SUB-001");
  assert.equal(opsSeed.answers["ops-first-step"], "review-guidance", "the immutable snapshot keeps the exact stored choice ID");
  assert.equal(opsSeed.answers["ops-second-review"], true, "the immutable snapshot keeps the exact stored boolean");
  const opsHistory = (await applicationsService.getProfileHistory("PH-0009"))[0];
  assert.equal(opsHistory.formId, opsSeed.formId);
  assert.equal(opsHistory.formVersion, opsSeed.formVersion);
  assert.equal(opsSeed.formSnapshot.source, "dashboard_builder");
  assert.equal(opsSeed.source, "custom_website");
  assert.equal(opsHistory.formSource, opsSeed.formSnapshot.source);
  assert.equal(opsHistory.source, opsSeed.source);
  assert.deepEqual(opsHistory.formSourceMetadata, opsSeed.formSnapshot.sourceMetadata);
  assert.deepEqual(opsHistory.sourceMetadata, opsSeed.sourceMetadata);
  assert.equal(opsHistory.responseCount, Object.values(opsSeed.answers).filter((value) => value !== null && value !== undefined && value !== "").length);
  assert.equal(opsHistory.submittedAt, opsSeed.submittedAt);
  assert.deepEqual(opsHistory.answers.map((answer) => answer.questionId), opsSeed.formSnapshot.questions.map((question) => question.id));
  assert.equal(opsHistory.answers.find((answer) => answer.questionId === "ops-first-step").answer, "Review the current guidance");
  assert.equal(opsHistory.answers.find((answer) => answer.questionId === "ops-second-review").answer, "Yes");
  const immutableSeed = structuredClone(before.find((submission) => submission.id === "DEMO-APP-SEED-SUB-002"));
  assert.ok(immutableSeed);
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
  assert.equal((await applicationsService.getPublic()).form.id, published.id, "publishing a version must not activate it implicitly");
  await applicationsService.set({ activeFormId: draft.id });
  assert.equal((await applicationsService.getPublic()).form.id, draft.id, "activation is a separate availability action");

  const limitedPayload = { applicantName: "One-Time Applicant", applicantEmail: "one.time@example.invalid", answers: answersFor(updatedDraft.questions), companyWebsite: "" };
  await applicationsService.submitPublic(limitedPayload);
  await applicationsService.submitPublic(limitedPayload);
  const limited = (await applicationsService.listSubmissions()).filter((submission) => submission.applicantEmail === limitedPayload.applicantEmail);
  assert.equal(limited.length, 1, "repeat submissions must be blocked when disabled on that exact form version");
  assert.equal(limited[0].formId, draft.id);
  assert.equal(limited[0].formVersion, "99-test");
  assert.equal(limited[0].formSnapshot.title, updatedDraft.title);
  const immutableAfter = (await applicationsService.listSubmissions()).find((submission) => submission.id === immutableSeed.id);
  assert.deepEqual(immutableAfter.formSnapshot, immutableSeed.formSnapshot, "editing a later version must not rewrite a historical form snapshot");
  assert.deepEqual(immutableAfter.answers, immutableSeed.answers);
  assert.equal(immutableAfter.formVersion, immutableSeed.formVersion);
  assert.equal(immutableAfter.submittedAt, immutableSeed.submittedAt);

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
  const governance=load('src/services/mock/governance.ts').mockPermissionsService;
  login(senior.id);await assert.rejects(applicationsService.getProfileHistory(owner.id),DemoAccessError);
  login();await governance.setOverride({scope:'user',target:senior.id,permission:'view:staff_applications',effect:'allow'},owner.id);login(senior.id);
  assert.deepEqual(await applicationsService.getProfileHistory(owner.id),[],"a history grant cannot bypass consent");
  await assert.rejects(applicationsService.get(), DemoAccessError, "form definitions are server/service-gated separately from staff-history permission");
  await assert.rejects(applicationsService.listSubmissions(), DemoAccessError, "submission contents require their own view permission");

  const administrator = seed.staff.find((member) => member.role === "admin" && member.account.status === "active");
  assert.ok(administrator);
  login(administrator.id);
  assert.ok(await applicationsService.get());
  assert.ok((await applicationsService.listSubmissions()).some(row=>row.id===linkedSubmission.id));
  assert.deepEqual(await applicationsService.getPrivacy(), { showHistory: false, editable: true }, "admin privacy defaults to private");
  assert.deepEqual(await applicationsService.setPrivacy(true), { showHistory: true, editable: true });
  assert.deepEqual(await applicationsService.getPrivacy(), { showHistory: true, editable: true }, "privacy changes persist through the demo service");
  await applicationsService.getProfileHistory(administrator.id); // self access is not gated by consent
  await applicationsService.setPrivacy(false);
  assert.deepEqual(await applicationsService.getProfileHistory(owner.id),[]);
  login();await governance.setOverride({scope:"user",target:administrator.id,permission:"view:staff_applications_bypass",effect:"allow"},owner.id);login(administrator.id);
  await applicationsService.getProfileHistory(owner.id); // explicit administrator bypass is audited
  assert.ok(store.getState().audit.some((entry) => entry.action === "application.history_viewed_bypass" && entry.targetId === owner.id));

  window.localStorage.setItem("ph.impersonation", "true");
  await assert.rejects(applicationsService.getProfileHistory(owner.id), DemoAccessError, "application history must be blocked during impersonation");
  assert.deepEqual(await applicationsService.getPrivacy(), { showHistory: false, editable: false }, "privacy must not be changed while impersonating");
  await assert.rejects(applicationsService.setPrivacy(true), DemoAccessError);
  window.localStorage.removeItem("ph.impersonation");
  login();
});

test("application answer validation rejects impossible calendar dates", () => {
  const question = { id: "start-date", type: "date", prompt: "Start date", helpText: "", required: true, options: [] };
  assert.deepEqual(validateApplicationAnswers([question], { "start-date": "02-31-2026" }), { "start-date": "Choose a valid date." });
  assert.deepEqual(validateApplicationAnswers([question], { "start-date": "02-28-2026" }), {});
});
