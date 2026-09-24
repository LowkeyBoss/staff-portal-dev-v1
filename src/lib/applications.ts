import type { StaffApplicationSettings } from "@/lib/types";

export const APPLICATION_SOURCE_NAMES = ["dashboard_builder", "google_forms", "custom_website", "legacy"] as const;
export type KnownApplicationSource = (typeof APPLICATION_SOURCE_NAMES)[number];
/** Open-string source IDs preserve future integrations without locking the schema to an enum. */
export type ApplicationSource = KnownApplicationSource | (string & {});

export interface ApplicationSourceMetadata extends Record<string, unknown> {
  sourceId?: string | null;
  sourceVersion?: string | null;
  sourceUrl?: string | null;
  importedAt?: string | null;
  importMetadata?: Record<string, unknown> | null;
  /** Verbatim source payload, retained separately from the canonical form/answer representation. */
  originalSnapshot?: unknown;
}

export type ApplicationQuestionType = "short_text" | "long_text" | "single_choice" | "select" | "multiple_choice" | "yes_no" | "date" | "number";
export type ApplicationFormStatus = "draft" | "published" | "archived";
export type ApplicationSubmissionStatus = "new" | "reviewing" | "shortlisted" | "declined" | "accepted" | "withdrawn";

export interface ApplicationOption {
  id: string;
  label: string;
  description?: string;
}

/** IDs remain stable when a published form is copied to a new manual version. */
export interface ApplicationQuestion {
  id: string;
  type: ApplicationQuestionType;
  prompt: string;
  helpText: string;
  placeholder?: string;
  required: boolean;
  options: ApplicationOption[];
  minLength?: number;
  maxLength?: number;
  min?: number;
  max?: number;
  minSelections?: number;
  maxSelections?: number;
}

export interface ApplicationFormSettings {
  introMessage: string;
  confirmationMessage: string;
  allowMultipleSubmissions: boolean;
}

export interface ApplicationForm {
  id: string;
  historyKey: string;
  versionLabel: string;
  title: string;
  description: string;
  status: ApplicationFormStatus;
  questions: ApplicationQuestion[];
  settings: ApplicationFormSettings;
  /** Origin system for this form definition; imported snapshots remain attached verbatim. */
  source: ApplicationSource;
  sourceMetadata: ApplicationSourceMetadata;
  isDemo: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
  archivedAt: string | null;
}

export interface ApplicationFormInput {
  versionLabel: string;
  title: string;
  description: string;
  questions: ApplicationQuestion[];
  settings: ApplicationFormSettings;
  updatedAt?: string;
}

export interface ApplicationStatusEvent {
  id: string;
  open: boolean;
  activeFormId: string | null;
  changedBy: string | null;
  changedAt: string;
  note: string | null;
}

export interface ApplicationManagerSnapshot {
  settings: StaffApplicationSettings;
  forms: ApplicationForm[];
  statusHistory: ApplicationStatusEvent[];
}

export type ApplicationFormSnapshot = Pick<ApplicationForm, "id" | "historyKey" | "versionLabel" | "title" | "description" | "questions" | "settings" | "source" | "sourceMetadata">;

export interface ApplicationSubmission {
  id: string;
  formId: string;
  formVersion: string;
  formSnapshot: ApplicationFormSnapshot;
  /** Origin of the response record; independent from the source of its form definition. */
  source: ApplicationSource;
  sourceMetadata: ApplicationSourceMetadata;
  applicantStaffId: string | null;
  applicantName: string;
  applicantEmail: string;
  answers: Record<string, unknown>;
  status: ApplicationSubmissionStatus;
  isDemo: boolean;
  submittedAt: string;
  updatedAt: string;
  updatedBy: string | null;
}

export interface ApplicationPublicState {
  open: boolean;
  closedMessage: string;
  opensAt: string | null;
  form: Pick<ApplicationForm, "id" | "historyKey" | "versionLabel" | "title" | "description" | "questions" | "settings"> | null;
}

export interface ApplicationProfileHistoryItem {
  submissionId: string;
  /** Exact immutable form definition referenced by this response snapshot. */
  formId: string;
  formTitle: string;
  formVersion: string;
  /** Source of the form definition and the separate source of this response record. */
  formSource: ApplicationSource;
  formSourceMetadata: ApplicationSourceMetadata;
  source: ApplicationSource;
  sourceMetadata: ApplicationSourceMetadata;
  submittedAt: string;
  responseCount: number;
  status: ApplicationSubmissionStatus;
  isDemo: boolean;
  answers: Array<{ questionId: string; prompt: string; type: ApplicationQuestionType; answer: unknown }>;
}

export interface ApplicationPrivacySetting {
  showHistory: boolean;
  editable: boolean;
}

export interface ApplicationSubmitInput {
  applicantName: string;
  applicantEmail: string;
  answers: Record<string, unknown>;
  /** Honeypot; bots are accepted with a generic success response but never stored. */
  companyWebsite?: string;
}

export const DEFAULT_APPLICATION_FORM_SETTINGS: ApplicationFormSettings = {
  introMessage: "Tell us about your experience and what you would bring to the Pride Haven team.",
  confirmationMessage: "Thank you. Your application has been submitted for review.",
  allowMultipleSubmissions: true,
};

export const APPLICATION_QUESTION_TYPES: Array<{ value: ApplicationQuestionType; label: string }> = [
  { value: "short_text", label: "Short response" },
  { value: "long_text", label: "Long response" },
  { value: "single_choice", label: "Single choice (radio)" },
  { value: "select", label: "Select list" },
  { value: "multiple_choice", label: "Checkboxes (multi-select)" },
  { value: "yes_no", label: "Yes / no" },
  { value: "date", label: "Date" },
  { value: "number", label: "Number" },
];

/** Shared answer validation is run in the browser for UX and again on the server for trust. */
export function validateApplicationAnswers(
  questions: readonly ApplicationQuestion[],
  answers: Record<string, unknown>,
): Record<string, string> {
  const errors: Record<string, string> = {};
  const known = new Set(questions.map((question) => question.id));
  for (const id of Object.keys(answers)) if (!known.has(id)) errors[id] = "This question is no longer part of the form.";

  for (const question of questions) {
    const value = answers[question.id];
    const present = Array.isArray(value)
      ? value.length > 0
      : typeof value === "string"
        ? value.trim().length > 0
        : value !== null && value !== undefined;
    if (question.required && !present) {
      errors[question.id] = "This question is required.";
      continue;
    }
    if (!present) continue;

    switch (question.type) {
      case "short_text":
      case "long_text": {
        if (typeof value !== "string") { errors[question.id] = "Enter text for this answer."; break; }
        if (question.minLength !== undefined && value.trim().length < question.minLength) errors[question.id] = `Enter at least ${question.minLength} characters.`;
        else if (question.maxLength !== undefined && value.length > question.maxLength) errors[question.id] = `Use no more than ${question.maxLength} characters.`;
        break;
      }
      case "single_choice":
      case "select":
        if (typeof value !== "string" || !question.options.some((option) => option.id === value)) errors[question.id] = "Choose one of the listed options.";
        break;
      case "multiple_choice": {
        if (!Array.isArray(value) || value.some((item) => typeof item !== "string" || !question.options.some((option) => option.id === item))) {
          errors[question.id] = "Choose from the listed options.";
          break;
        }
        if (question.minSelections !== undefined && value.length < question.minSelections) errors[question.id] = `Choose at least ${question.minSelections}.`;
        else if (question.maxSelections !== undefined && value.length > question.maxSelections) errors[question.id] = `Choose no more than ${question.maxSelections}.`;
        break;
      }
      case "yes_no":
        if (typeof value !== "boolean") errors[question.id] = "Choose yes or no.";
        break;
      case "date": {
        const parsed = typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00.000Z`) : null;
        if (!parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) errors[question.id] = "Choose a valid date.";
        break;
      }
      case "number":
        if (typeof value !== "number" || !Number.isFinite(value)) errors[question.id] = "Enter a valid number.";
        else if (question.min !== undefined && value < question.min) errors[question.id] = `Enter a value of at least ${question.min}.`;
        else if (question.max !== undefined && value > question.max) errors[question.id] = `Enter a value no greater than ${question.max}.`;
        break;
    }
  }
  return errors;
}

export type ApplicationSettings = StaffApplicationSettings;
