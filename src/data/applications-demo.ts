import type { ApplicationForm, ApplicationSubmission, ApplicationStatusEvent } from "@/lib/applications";

/** Bump independently from the entire mock database so application fixtures can migrate without erasing other demo work. */
export const APPLICATION_DEMO_SEED_VERSION = 3;
export const LEGACY_DEMO_APPLICATION_FORM_IDS = ["DEMO-APP-FORM-02", "DEMO-APP-FORM-01", "DEMO-APP-FORM-DRAFT"] as const;
export const LEGACY_DEMO_APPLICATION_SUBMISSION_IDS = ["DEMO-APP-SUB-001", "DEMO-APP-SUB-002"] as const;
export const LEGACY_DEMO_APPLICATION_EVENT_IDS = ["DEMO-APP-EVENT-01", "DEMO-APP-EVENT-00"] as const;

const at = (value: string) => new Date(value).toISOString();
const baseSettings = {
  introMessage: "This is a fictional sample form used only to demonstrate the staff-portal workflow.",
  confirmationMessage: "Synthetic demo response recorded. No real applicant or review team is involved.",
  allowMultipleSubmissions: true,
};

/** Four distinct synthetic form examples. Question IDs and labels are snapshot data. */
export function demoApplicationForms(): ApplicationForm[] {
  return [
    {
      id: "DEMO-APP-SEED-FORM-OPS-14",
      historyKey: "DEMO-APP-SEED-HISTORY-OPS",
      versionLabel: "1.4",
      title: "Community Operations Contributor — Fictional Demo",
      description: "Synthetic example about following published community guidance and working with a review team. No real staff history is represented.",
      status: "published",
      questions: [
        { id: "ops-motivation", type: "long_text", prompt: "What parts of community operations would you like to help with?", helpText: "Describe interests in general terms; do not include private member information.", required: true, options: [], minLength: 20, maxLength: 1200 },
        { id: "ops-scenario", type: "long_text", prompt: "A busy discussion becomes difficult to follow. How would you help restore clarity while following the published guidance?", helpText: "Focus on process, respectful communication, and when to ask for review.", required: true, options: [], maxLength: 1200 },
        { id: "ops-first-step", type: "single_choice", prompt: "Which first step is most useful when a decision is unclear?", helpText: "Choose one option.", required: true, options: [{ id: "review-guidance", label: "Review the current guidance" }, { id: "ask-for-context", label: "Ask a teammate for context" }, { id: "summarize-options", label: "Summarize the options before acting" }] },
        { id: "ops-second-review", type: "yes_no", prompt: "Would you ask a teammate for a second review when needed?", helpText: "This is a workflow question, not an evaluation.", required: true, options: [] },
      ],
      settings: { ...baseSettings, introMessage: "Fictional community-operations exercise. Keep answers general and do not include personal or member-specific details." },
      source: "dashboard_builder",
      sourceMetadata: {},
      isDemo: true,
      createdBy: "DEMO-SYSTEM",
      createdAt: at("2026-02-02T16:00:00.000Z"),
      updatedAt: at("2026-05-12T17:30:00.000Z"),
      publishedAt: at("2026-05-12T17:30:00.000Z"),
      archivedAt: null,
    },
    {
      id: "DEMO-APP-SEED-FORM-EVENTS-12",
      historyKey: "DEMO-APP-SEED-HISTORY-EVENTS",
      versionLabel: "1.2",
      title: "Events & Programs Crew — Fictional Demo",
      description: "Synthetic planning exercise for inclusive online events; sample answers contain no real schedules or commitments.",
      status: "published",
      questions: [
        { id: "events-idea", type: "short_text", prompt: "Suggest a fictional name for a low-pressure online community event.", helpText: "A short concept is enough.", required: true, options: [], maxLength: 160 },
        { id: "events-tasks", type: "multiple_choice", prompt: "Which planning tasks would you choose for this sample event?", helpText: "Select any that fit the fictional exercise.", required: true, options: [{ id: "event-outline", label: "Write a short event outline" }, { id: "event-host", label: "Prepare host notes" }, { id: "event-accessibility", label: "Check participation and accessibility options" }, { id: "event-follow-up", label: "Draft a post-event summary" }], minSelections: 1, maxSelections: 3 },
        { id: "events-inclusion", type: "long_text", prompt: "How could an online activity support different participation styles?", helpText: "For example, consider text-based alternatives and clear instructions.", required: true, options: [], maxLength: 1000 },
        { id: "events-hours", type: "number", prompt: "For this fictional exercise, how many planning blocks would you schedule?", helpText: "Use a whole number from 1 to 4.", required: true, options: [], min: 1, max: 4 },
      ],
      settings: { ...baseSettings, introMessage: "This synthetic event-planning exercise does not record real availability or commitments." },
      source: "dashboard_builder",
      sourceMetadata: {},
      isDemo: true,
      createdBy: "DEMO-SYSTEM",
      createdAt: at("2026-03-14T15:00:00.000Z"),
      updatedAt: at("2026-06-08T18:10:00.000Z"),
      publishedAt: at("2026-06-08T18:10:00.000Z"),
      archivedAt: null,
    },
    {
      id: "DEMO-APP-SEED-FORM-KNOWLEDGE-20",
      historyKey: "DEMO-APP-SEED-HISTORY-KNOWLEDGE",
      versionLabel: "2.0",
      title: "Knowledge Base Editor — Fictional Demo",
      description: "Synthetic writing and documentation exercise. It is intentionally separate from moderation and event-planning forms.",
      status: "archived",
      questions: [
        { id: "kb-scan", type: "long_text", prompt: "What makes a short how-to guide easy to scan?", helpText: "Think about structure and reader wayfinding.", required: true, options: [], maxLength: 1000 },
        { id: "kb-elements", type: "multiple_choice", prompt: "Which elements would you include in a quick-reference article?", helpText: "Select up to three.", required: true, options: [{ id: "kb-checklist", label: "A checklist" }, { id: "kb-steps", label: "Numbered steps" }, { id: "kb-glossary", label: "A short glossary" }, { id: "kb-link-map", label: "Related links" }], minSelections: 1, maxSelections: 3 },
        { id: "kb-link-check", type: "yes_no", prompt: "Would you verify that links and section headings still work before proposing an update?", helpText: "Choose yes or no.", required: true, options: [] },
      ],
      settings: { ...baseSettings, introMessage: "Fictional documentation exercise about clarity, navigation, and maintenance." },
      source: "dashboard_builder",
      sourceMetadata: {},
      isDemo: true,
      createdBy: "DEMO-SYSTEM",
      createdAt: at("2025-12-05T14:00:00.000Z"),
      updatedAt: at("2026-04-01T13:25:00.000Z"),
      publishedAt: at("2026-01-09T12:00:00.000Z"),
      archivedAt: at("2026-04-01T13:25:00.000Z"),
    },
    {
      id: "DEMO-APP-SEED-FORM-QA-09",
      historyKey: "DEMO-APP-SEED-HISTORY-QA",
      versionLabel: "0.9",
      title: "Portal Workflow Tester — Fictional Demo",
      description: "Synthetic quality-assurance draft about reporting reproducible interface issues; not open to public submissions.",
      status: "draft",
      questions: [
        { id: "qa-repro", type: "long_text", prompt: "How would you describe steps to reproduce a broken navigation link?", helpText: "Use a fictional page and generic example only.", required: true, options: [], maxLength: 1200 },
        { id: "qa-area", type: "single_choice", prompt: "Which test mode would you check first for a keyboard-only navigation issue?", helpText: "Choose one test mode.", required: true, options: [{ id: "qa-keyboard", label: "Keyboard-only" }, { id: "qa-narrow", label: "Narrow viewport" }, { id: "qa-contrast", label: "High-contrast colors" }] },
        { id: "qa-detail", type: "short_text", prompt: "What one detail helps another tester reproduce an issue?", helpText: "Keep the example fictional.", required: true, options: [], maxLength: 240 },
      ],
      settings: { ...baseSettings, introMessage: "This is an unpublished synthetic draft used to demonstrate form editing." },
      source: "dashboard_builder",
      sourceMetadata: {},
      isDemo: true,
      createdBy: "DEMO-SYSTEM",
      createdAt: at("2026-09-06T15:00:00.000Z"),
      updatedAt: at("2026-09-18T18:45:00.000Z"),
      publishedAt: null,
      archivedAt: null,
    },
  ];
}

function snapshotOf(form: ApplicationForm): ApplicationSubmission["formSnapshot"] {
  return JSON.parse(JSON.stringify({
    id: form.id,
    historyKey: form.historyKey,
    versionLabel: form.versionLabel,
    title: form.title,
    description: form.description,
    questions: form.questions,
    settings: form.settings,
    source: form.source,
    sourceMetadata: form.sourceMetadata,
  })) as ApplicationSubmission["formSnapshot"];
}

/** Six immutable synthetic snapshots: the three selected demo profiles have 1, 2 and 3 records. */
export function demoApplicationSubmissions(): ApplicationSubmission[] {
  const [operations, events, knowledge] = demoApplicationForms();
  if (!operations || !events || !knowledge) throw new Error("The synthetic application fixture forms are incomplete.");
  const make = (input: {
    id: string;
    form: ApplicationForm;
    staffId: string;
    applicantNumber: string;
    submittedAt: string;
    updatedAt?: string;
    status: ApplicationSubmission["status"];
    answers: Record<string, unknown>;
  }): ApplicationSubmission => ({
    id: input.id,
    formId: input.form.id,
    formVersion: input.form.versionLabel,
    formSnapshot: snapshotOf(input.form),
    source: "custom_website",
    sourceMetadata: {},
    applicantStaffId: input.staffId,
    applicantName: `Synthetic Applicant ${input.applicantNumber}`,
    applicantEmail: `demo-applicant-${input.applicantNumber.toLowerCase()}@example.invalid`,
    answers: JSON.parse(JSON.stringify(input.answers)) as Record<string, unknown>,
    status: input.status,
    isDemo: true,
    submittedAt: at(input.submittedAt),
    updatedAt: at(input.updatedAt ?? input.submittedAt),
    updatedBy: input.updatedAt ? "DEMO-SYSTEM" : null,
  });

  return [
    make({ id: "DEMO-APP-SEED-SUB-001", form: operations, staffId: "PH-0009", applicantNumber: "01", status: "accepted", submittedAt: "2026-05-18T16:20:00.000Z", updatedAt: "2026-05-21T10:30:00.000Z", answers: { "ops-motivation": "Help make guidance easier to follow and keep shared work organized.", "ops-scenario": "I would pause, summarize the current guidance, and ask a teammate to review any uncertain next step.", "ops-first-step": "review-guidance", "ops-second-review": true } }),
    make({ id: "DEMO-APP-SEED-SUB-002", form: events, staffId: "PH-0011", applicantNumber: "02", status: "reviewing", submittedAt: "2026-07-02T13:10:00.000Z", updatedAt: "2026-07-04T15:00:00.000Z", answers: { "events-idea": "Quiet Co-op Puzzle Hour", "events-tasks": ["event-outline", "event-accessibility"], "events-inclusion": "Offer concise written instructions and a text-based way to participate.", "events-hours": 2 } }),
    make({ id: "DEMO-APP-SEED-SUB-003", form: knowledge, staffId: "PH-0011", applicantNumber: "03", status: "accepted", submittedAt: "2026-03-03T17:45:00.000Z", updatedAt: "2026-03-08T12:00:00.000Z", answers: { "kb-scan": "Use a clear heading, one action per step, and a short summary before detailed notes.", "kb-elements": ["kb-checklist", "kb-steps", "kb-link-map"], "kb-link-check": true } }),
    make({ id: "DEMO-APP-SEED-SUB-004", form: operations, staffId: "PH-0015", applicantNumber: "04", status: "reviewing", submittedAt: "2026-08-01T09:30:00.000Z", answers: { "ops-motivation": "Contribute to consistent team processes and clear hand-offs.", "ops-scenario": "I would restate the issue neutrally, check the documented steps, and invite a second reviewer before a difficult decision.", "ops-first-step": "ask-for-context", "ops-second-review": true } }),
    make({ id: "DEMO-APP-SEED-SUB-005", form: events, staffId: "PH-0015", applicantNumber: "05", status: "shortlisted", submittedAt: "2026-07-12T18:05:00.000Z", updatedAt: "2026-07-16T11:15:00.000Z", answers: { "events-idea": "Community Map-Making Jam", "events-tasks": ["event-host", "event-follow-up"], "events-inclusion": "Share the activity steps in advance and allow participants to contribute asynchronously.", "events-hours": 3 } }),
    make({ id: "DEMO-APP-SEED-SUB-006", form: knowledge, staffId: "PH-0015", applicantNumber: "06", status: "new", submittedAt: "2026-04-16T14:40:00.000Z", answers: { "kb-scan": "Group related steps, define uncommon terms, and keep each paragraph focused.", "kb-elements": ["kb-steps", "kb-glossary"], "kb-link-check": true } }),
  ];
}

export function demoApplicationStatusHistory(): ApplicationStatusEvent[] {
  return [
    { id: "DEMO-APP-SEED-EVENT-01", open: true, activeFormId: "DEMO-APP-SEED-FORM-OPS-14", changedBy: "DEMO-SYSTEM", changedAt: at("2026-05-12T17:30:00.000Z"), note: "Synthetic sample form opened for workflow testing; not a real recruitment campaign." },
    { id: "DEMO-APP-SEED-EVENT-02", open: false, activeFormId: null, changedBy: "DEMO-SYSTEM", changedAt: at("2026-01-05T12:00:00.000Z"), note: "Synthetic demo fixture initialized." },
  ];
}
