import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const { classifyApplicationHistory } = load("src/lib/application-history-state.ts");
const { presentApplicationAnswer } = load("src/lib/application-history.ts");

const record = (submissionId = "DEMO-APP-SEED-SUB-001") => ({
  submissionId, formId: "DEMO-APP-FORM-01", formTitle: "Fictional Demo Form", formVersion: "1.4",
  formSource: "google_forms", formSourceMetadata: { sourceVersion: "original-8", sourceId: "legacy-form-4" },
  source: "custom_website", sourceMetadata: { sourceId: "response-12" }, submittedAt: "2026-05-18T16:20:00.000Z",
  responseCount: 1, status: "accepted", isDemo: true,
  answers: [{ questionId: "ops-motivation", prompt: "What would you help with?", type: "long_text", answer: "A synthetic answer." }],
});

test("profile application history keeps pending, empty, one/many, denied and error states distinct", () => {
  assert.deepEqual(classifyApplicationHistory({ data: null, loading: true, error: null }), { kind: "pending" });
  assert.deepEqual(classifyApplicationHistory({ data: [], loading: false, error: null }), { kind: "empty" });
  assert.deepEqual(classifyApplicationHistory({ data: [record()], loading: false, error: null }), { kind: "records", items: [record()] });
  assert.deepEqual(classifyApplicationHistory({ data: [record(), record("DEMO-APP-SEED-SUB-002")], loading: false, error: null }).items.map((item) => item.submissionId), ["DEMO-APP-SEED-SUB-001", "DEMO-APP-SEED-SUB-002"]);
  assert.deepEqual(classifyApplicationHistory({ data: [record()], loading: false, error: "Private", errorCode: "privacy_restricted" }), { kind: "privacy-denied" }, "stale response data never wins over a privacy denial");
  assert.deepEqual(classifyApplicationHistory({ data: null, loading: false, error: "Denied", errorStatus: 403 }), { kind: "permission-denied" });
  assert.deepEqual(classifyApplicationHistory({ data: null, loading: false, error: "Read-only", errorCode: "impersonation_read_only" }), { kind: "impersonation-blocked" });
  assert.deepEqual(classifyApplicationHistory({ data: null, loading: false, error: "Network unavailable", errorCode: "network_error" }), { kind: "error", message: "Network unavailable" });
  assert.equal(classifyApplicationHistory({ data: null, loading: false, error: null }).kind, "error", "missing data is not silently converted into an empty history");
});

test("history answers use one snapshot-aware demo/production presentation without mutating stored values", () => {
  const choice = { type: "single_choice", options: [{ id: "review-guidance", label: "Review the current guidance" }] };
  const multi = { type: "multiple_choice", options: [{ id: "event-outline", label: "Write a short event outline" }, { id: "event-host", label: "Prepare host notes" }] };
  const yesNo = { type: "yes_no", options: [] };
  const text = { type: "long_text", options: [] };
  const storedMultiple = ["event-outline", "event-host"];

  assert.equal(presentApplicationAnswer(choice, "review-guidance"), "Review the current guidance");
  assert.deepEqual(presentApplicationAnswer(multi, storedMultiple), ["Write a short event outline", "Prepare host notes"]);
  assert.equal(presentApplicationAnswer(yesNo, true), "Yes");
  assert.equal(presentApplicationAnswer(text, "A verbatim synthetic response."), "A verbatim synthetic response.");
  assert.deepEqual(storedMultiple, ["event-outline", "event-host"], "presentation must not rewrite the immutable submission values");
});

test("profile tab delegates to the shared service, suppresses impersonated reads, and has no privacy editor", () => {
  const source = readFileSync(new URL("../src/components/domain/profile-applications-tab.tsx", import.meta.url), "utf8");
  assert.match(source, /applicationsService\.getProfileHistory\(staffId\)/);
  assert.match(source, /enabled:\s*!readOnly/);
  assert.match(source, /classifyApplicationHistory\(history\)/);
  assert.match(source, /history\.reload\(\)/);
  assert.doesNotMatch(source, /setPrivacy|Application history privacy|<Switch/);
  const profile = readFileSync(new URL("../src/components/domain/staff-profile-view.tsx", import.meta.url), "utf8");
  assert.match(profile, /const applicationsVisible = isSelf \|\| can\("view:staff_applications"\) \|\| can\("view:staff_applications_bypass"\)/);
});

test("history presentation is labeled, responsive, exact-versioned, and visibly synthetic", () => {
  const panel = readFileSync(new URL("../src/components/domain/application-history-panel.tsx", import.meta.url), "utf8");
  assert.match(panel, /role="status" aria-label="Loading application history" aria-busy="true"/);
  assert.match(panel, /role="alert"/);
  assert.match(panel, /No response data was returned/);
  assert.match(panel, /formSourceVersion = sourceMetadataText\(item\.formSourceMetadata, "sourceVersion"\)/);
  assert.match(panel, /responseSourceVersion = sourceMetadataText\(item\.sourceMetadata, "sourceVersion"\)/);
  assert.match(panel, /Version \{item\.formVersion\}\{formSourceVersion \? `/);
  assert.match(panel, /Form · \{applicationSourceLabel\(item\.formSource\)\}/);
  assert.match(panel, /Response · \{applicationSourceLabel\(item\.source\)\}/);
  assert.match(panel, /aria-haspopup="dialog"/);
  assert.match(panel, /<Modal open=\{expanded\}/);
  assert.match(panel, /View answers/);
  assert.match(panel, /setExpanded\(true\)/);
  assert.match(panel, /key=\{answer\.questionId\}/);
  assert.match(panel, /Synthetic demo/);
  assert.match(panel, /not a real staff application or employment history/);
  assert.match(panel, /hidden during impersonation/);
  assert.match(panel, /read-only impersonation view/);
  assert.match(panel, /break-words/);
  assert.match(panel, /sm:p-5/);
});

test("privacy is owned by Privacy & Security settings and uses the shared persistent service", () => {
  const settings = readFileSync(new URL("../src/app/(portal)/dashboard/settings/page.tsx", import.meta.url), "utf8");
  const profile = readFileSync(new URL("../src/app/(portal)/dashboard/profile/page.tsx", import.meta.url), "utf8");
  assert.match(settings, /settings\.section\.account/);
  assert.match(settings, /label: t\("settings\.section\.security"\)/);
  assert.match(settings, /Privacy settings moved from Account → Privacy & Security/);
  assert.match(settings, /applicationsService\.getPrivacy\(\)/);
  assert.match(settings, /applicationsService\.setPrivacy\(showHistory\)/);
  assert.match(settings, /label="Show my birthday"/);
  assert.match(settings, /checked=\{user\.birthdayVisible\}/);
  const profileSection = settings.slice(settings.indexOf("function AccountProfileSection()"), settings.indexOf("function AccountPrivacySection()"));
  assert.doesNotMatch(profileSection, /birthdayVisible|Show my birthday|Birthday visibility/);
  assert.match(profileSection, /<LanguageCard \/>/);
  assert.doesNotMatch(profile, /Application history privacy|applicationsService\.setPrivacy|let authorized staff view my application history|birthdayVisible|Show my birthday/i);
});
