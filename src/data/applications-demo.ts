import type { ApplicationForm, ApplicationSubmission, ApplicationStatusEvent } from "@/lib/applications";

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString();

export function demoApplicationForms(): ApplicationForm[] {
  const current: ApplicationForm = {
    id: "DEMO-APP-FORM-02",
    historyKey: "DEMO-APP-STAFF-FORM",
    versionLabel: "sample-2",
    title: "Staff Application — DEMO",
    description: "Illustrative recruitment form for testing the portal. This is synthetic demo content, not a Pride Haven record.",
    status: "published",
    questions: [
      { id: "q-why", type: "long_text", prompt: "Why would you like to join the moderation team?", helpText: "Please share what motivates you and what a safe, welcoming community means to you.", required: true, options: [], minLength: 40, maxLength: 3000 },
      { id: "q-experience", type: "long_text", prompt: "What relevant community or moderation experience do you have?", helpText: "Volunteer, peer-support, moderation, or transferable experience are all welcome.", required: true, options: [], maxLength: 3000 },
      { id: "q-scenario", type: "long_text", prompt: "A member shares a distressing personal story in a busy channel. What would you do first?", helpText: "We are interested in your judgment, boundaries, and escalation choices.", required: true, options: [], maxLength: 3000 },
      { id: "q-timezone", type: "short_text", prompt: "What time zone are you usually in?", helpText: "An IANA name or UTC offset is fine.", required: true, options: [], maxLength: 100 },
      { id: "q-hours", type: "number", prompt: "About how many hours could you volunteer in a typical week?", helpText: "An estimate is enough; schedules can change.", required: true, options: [], min: 0, max: 80 },
      { id: "q-languages", type: "multiple_choice", prompt: "Which languages are you comfortable supporting members in?", helpText: "Select all that apply.", required: true, options: [{ id: "lang-en", label: "English" }, { id: "lang-es", label: "Spanish" }, { id: "lang-fr", label: "French" }, { id: "lang-other", label: "Another language" }] },
      { id: "q-teamwork", type: "single_choice", prompt: "How comfortable are you asking another moderator for help?", helpText: "There is no wrong answer; the team values early communication.", required: true, options: [{ id: "team-1", label: "I am still practicing this" }, { id: "team-2", label: "Mostly comfortable" }, { id: "team-3", label: "Very comfortable" }] },
      { id: "q-confirm", type: "yes_no", prompt: "Can you follow the community safety and confidentiality policies?", helpText: "You will receive training before handling sensitive cases.", required: true, options: [] },
    ],
    settings: { introMessage: "This sample form shows a practical, inclusive staff application. All names and responses in the demo are fictional.", confirmationMessage: "Demo response received. This sample submission is not sent to a real review team.", allowMultipleSubmissions: true },
    isDemo: true,
    createdBy: "DEMO-SYSTEM",
    createdAt: daysAgo(26),
    updatedAt: daysAgo(4),
    publishedAt: daysAgo(4),
    archivedAt: null,
  };
  const archived: ApplicationForm = {
    ...current,
    id: "DEMO-APP-FORM-01",
    versionLabel: "sample-1",
    status: "archived",
    title: "Staff Application — DEMO",
    questions: current.questions.slice(0, 5),
    createdAt: daysAgo(60),
    updatedAt: daysAgo(26),
    publishedAt: daysAgo(50),
    archivedAt: daysAgo(26),
  };
  const draft: ApplicationForm = {
    ...current,
    id: "DEMO-APP-FORM-DRAFT",
    historyKey: "DEMO-APP-SUPPORT-FORM",
    versionLabel: "sample-1",
    title: "Community Support Volunteer — DEMO",
    description: "A separate fictional sample form to demonstrate draft editing and publication controls.",
    status: "draft",
    questions: current.questions.slice(0, 3),
    createdAt: daysAgo(2),
    updatedAt: daysAgo(1),
    publishedAt: null,
    archivedAt: null,
  };
  return [current, archived, draft];
}

export function demoApplicationSubmissions(): ApplicationSubmission[] {
  const form = demoApplicationForms()[0]!;
  return [
    {
      id: "DEMO-APP-SUB-001", formId: form.id, formVersion: form.versionLabel,
      formSnapshot: { id: form.id, historyKey: form.historyKey, versionLabel: form.versionLabel, title: form.title, description: form.description, questions: form.questions, settings: form.settings },
      applicantStaffId: "PH-0009", applicantName: "Ari Example", applicantEmail: "ari@example.invalid",
      answers: { "q-why": "I enjoy helping online communities stay kind and welcoming. I want to learn with an experienced team and support members respectfully.", "q-experience": "I have volunteered in two peer-support spaces and helped write community guidelines.", "q-scenario": "I would respond calmly, check what support the member wants, avoid asking for private details in public, and alert the on-duty lead if there is an immediate safety concern.", "q-timezone": "UTC-5", "q-hours": 5, "q-languages": ["lang-en", "lang-es"], "q-teamwork": "team-3", "q-confirm": true },
      status: "reviewing", isDemo: true, submittedAt: daysAgo(3), updatedAt: daysAgo(2), updatedBy: "DEMO-SYSTEM",
    },
    {
      id: "DEMO-APP-SUB-002", formId: form.id, formVersion: form.versionLabel,
      formSnapshot: { id: form.id, historyKey: form.historyKey, versionLabel: form.versionLabel, title: form.title, description: form.description, questions: form.questions, settings: form.settings },
      applicantStaffId: "PH-0011", applicantName: "Sam Sample", applicantEmail: "sam@example.invalid",
      answers: { "q-why": "I care about inclusive spaces and would like to contribute to a team that puts member safety first.", "q-experience": "I have supported a small volunteer group with onboarding and conflict de-escalation.", "q-scenario": "I would slow the conversation down, offer the member a private support route, and follow the team's escalation policy rather than promise a specific outcome.", "q-timezone": "UTC+1", "q-hours": 3, "q-languages": ["lang-en", "lang-fr"], "q-teamwork": "team-2", "q-confirm": true },
      status: "new", isDemo: true, submittedAt: daysAgo(1), updatedAt: daysAgo(1), updatedBy: null,
    },
  ];
}

export function demoApplicationStatusHistory(): ApplicationStatusEvent[] {
  return [
    { id: "DEMO-APP-EVENT-01", open: true, activeFormId: "DEMO-APP-FORM-02", changedBy: "DEMO-SYSTEM", changedAt: daysAgo(4), note: "Demo application workflow initialized." },
    { id: "DEMO-APP-EVENT-00", open: false, activeFormId: null, changedBy: "DEMO-SYSTEM", changedAt: daysAgo(60), note: "Demo record only; no real campaign is represented." },
  ];
}
