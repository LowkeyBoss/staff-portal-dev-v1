import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loader } from "./helpers/load-ts.mjs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

function renderHistoryCard() {
  const element = (tag) => function Stub({ children, ...props }) {
    return React.createElement(tag, props, children);
  };
  const load = loader({ stubs: {
    "@/components/ui/badge": { Badge: element("span") },
    "@/components/ui/modal": { Modal: ({ open, children }) => open ? children : null },
    "@/components/ui/button": { Button: element("button") },
    "@/components/ui/feedback": { EmptyState: element("div"), ErrorState: element("div"), SkeletonCard: element("div") },
    "@/lib/utils": { formatDate: (value) => value },
    "lucide-react": { ClipboardList: element("span"), LockKeyhole: element("span"), ShieldCheck: element("span") },
  } });
  const { ApplicationHistoryCard } = load("src/components/domain/application-history-panel.tsx");
  const markup = renderToStaticMarkup(React.createElement(ApplicationHistoryCard, { item: {
    submissionId: "submission-1",
    formId: "form-1",
    formTitle: "Imported moderator form",
    formVersion: "2.1",
    formSource: "google_forms",
    formSourceMetadata: { sourceVersion: "Original 8", sourceId: "form-source-4" },
    source: "custom_website",
    sourceMetadata: { sourceId: "response-source-9" },
    submittedAt: "2026-09-20T10:00:00.000Z",
    responseCount: 1,
    status: "reviewing",
    isDemo: false,
    answers: [{ questionId: "q-1", prompt: "A private question", type: "long_text", answer: "Private answer must stay collapsed." }],
  } }));
  return markup;
}

test("profile history card starts collapsed and keeps original form and response provenance distinct", () => {
  const markup = renderHistoryCard();
  assert.match(markup, /aria-haspopup="dialog"/);
  assert.match(markup, />View answers</);
  assert.doesNotMatch(markup, /Private answer must stay collapsed|A private question/);
  assert.match(markup, /Form · Google Forms/);
  assert.match(markup, /Response · Custom website/);
  assert.match(markup, /original form version Original 8/);
  assert.match(markup, /original form record form-source-4/);
  assert.match(markup, /response record response-source-9/);
  assert.match(markup, /1 response/);
});

test("shared select-menu trigger is a typed, invalid-aware combobox and delegates popup behavior to the overlay primitive", () => {
  const load = loader({ stubs: {
    "@/lib/utils": { cn: (...parts) => parts.filter(Boolean).join(" ") },
    "./form": { inputClasses: (_invalid, classes) => classes },
    "./icon": { MetaIcon: () => null },
    "./popover": { FloatingPanel: () => null },
    "./overlay-manager": { moveFocusFromOverlayTrigger: () => true },
    "./menu-styles": { MENU_CONTENT_CLASS: "menu", MENU_GROUP_CLASS: "group", MENU_OPTION_CLASS: "option", MENU_SEARCH_CLASS: "search" },
  } });
  const { SelectMenu } = load("src/components/ui/select-menu.tsx");
  const markup = renderToStaticMarkup(React.createElement(SelectMenu, {
    value: "first",
    onChange() {},
    ariaLabel: "Response type",
    invalid: true,
    options: [{ value: "first", label: "First option" }, { value: "second", label: "Second option" }],
  }));
  assert.match(markup, /<button[^>]*type="button"/);
  assert.match(markup, /role="combobox"/);
  assert.match(markup, /aria-haspopup="listbox"/);
  assert.match(markup, /aria-expanded="false"/);
  assert.match(markup, /aria-invalid="true"/);
  assert.match(markup, /aria-label="Response type"/);

  const source = read("src/components/ui/select-menu.tsx");
  assert.match(source, /onEscape=\{\(\) => \{ close\(\); restoreTriggerFocus\(\); \}\}/);
  assert.match(source, /e\.key === "ArrowDown"/);
  assert.match(source, /e\.key === "ArrowUp"/);
  assert.match(source, /e\.key === "Enter"/);
  assert.match(source, /e\.key === "Tab"/);
  assert.match(source, /aria-activedescendant=\{activeOptionId\}/);
  const popover = read("src/components/ui/popover.tsx");
  assert.match(popover, /<OverlayParent id=\{overlayId\}>/);
  assert.match(popover, /createPortal\([\s\S]*?document\.body/);
  assert.match(popover, /setOnOutside\(\(\) => onCloseRef\.current\?\.\(\)\)/);
});

test("application editor has reversible dirty-state, draft preview, reordering, duplication, and guarded submission controls", () => {
  const page = read("src/app/(portal)/dashboard/tools/applications/page.tsx");
  assert.match(page, /const requestCloseEditor = \(\) => \{\s*if \(busy\) return;/);
  assert.match(page, /beforeunload/);
  assert.match(page, /Discard unsaved form changes\?/);
  assert.match(page, /const previewDraft = \(\) => onPreview\(/);
  assert.match(page, /Preview changes/);
  assert.match(page, /const duplicateQuestion = \(index: number\)/);
  assert.match(page, /id: `q-\$\{randomId\(\)\}`/);
  assert.match(page, /Move question \$\{index \+ 1\} up/);
  assert.match(page, /Move option \$\{optionIndex \+ 1\} down/);
  assert.match(page, /Placeholder \(optional\)/);
  assert.match(page, /Choice questions need at least two options/);
  assert.match(page, /<Button type="submit"/);
  assert.match(page, /<SelectMenu<ApplicationSubmissionStatus>/);
});

test("source adapters retain original form, response, version, timestamp, and import/link metadata", () => {
  const load = loader();
  const { ApplicationSourceAdapterRegistry } = load("src/lib/application-sources.ts");
  const registry = new ApplicationSourceAdapterRegistry([{
    source: "google_forms",
    adaptForm(original) {
      return {
        source: "google_forms",
        input: { versionLabel: "8", title: "Imported form", description: "", questions: [], settings: { introMessage: "", confirmationMessage: "", allowMultipleSubmissions: true } },
        sourceMetadata: { sourceId: "form-8", sourceVersion: "8", sourceUrl: "https://example.invalid/form", originalSnapshot: original },
      };
    },
    adaptSubmission(original) {
      return {
        source: "google_forms",
        input: { applicantName: "Example", applicantEmail: "example@example.invalid", answers: { originalQuestion: "verbatim" } },
        sourceMetadata: { sourceId: "response-9", importedAt: "2026-09-20T12:00:00.000Z", importMetadata: { linkedFormId: "form-8" }, originalSnapshot: original },
        submittedAt: "2025-11-03T15:30:00.000Z",
      };
    },
  }]);
  const originalForm = { items: [{ title: "Legacy question wording" }], vendorField: "preserve me" };
  const originalResponse = { answers: { originalQuestion: "verbatim" }, vendorTimestamp: "2025-11-03T15:30:00.000Z" };
  const canonicalForm = { id: "form-8" };
  const form = registry.adaptForm("google_forms", originalForm);
  const submission = registry.adaptSubmission("google_forms", originalResponse, canonicalForm);
  assert.equal(form.source, "google_forms");
  assert.equal(form.sourceMetadata.sourceVersion, "8");
  assert.deepEqual(form.sourceMetadata.originalSnapshot, originalForm);
  assert.equal(submission.sourceMetadata.importMetadata.linkedFormId, "form-8");
  assert.equal(submission.sourceMetadata.sourceId, "response-9");
  assert.equal(submission.submittedAt, "2025-11-03T15:30:00.000Z");
  assert.deepEqual(submission.sourceMetadata.originalSnapshot, originalResponse);
  assert.equal(registry.has("google_forms"), true);
});
