import { managerForm,publicSnapshotFields } from "@/lib/application-response";
import { wireAnswers } from "@/lib/application-wire";
import type { StaffApplicationSettings } from "@/lib/types";
import {
  DEFAULT_APPLICATION_FORM_SETTINGS, validateApplicationAnswers,
  type ApplicationForm, type ApplicationFormInput, type ApplicationManagerSnapshot,
  type ApplicationProfileHistoryItem, type ApplicationSubmission,
  type ApplicationSubmissionStatus, type ApplicationStatusEvent,
} from "@/lib/applications";
import type { ApplicationsService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushAudit, pushNotification } from "./store";
import { countApplicationResponses, presentApplicationAnswer } from "@/lib/application-history";
import { applicationSourceAdapterRegistry } from "@/lib/application-sources";
import { demoActor, DemoAccessError, isDemoImpersonating, requireDemoNotImpersonating, requireDemoPermission } from "./security";

const SUBMISSION_STATUSES = new Set<ApplicationSubmissionStatus>(["new", "reviewing", "shortlisted", "declined", "accepted", "withdrawn"]);
const id = (prefix: string) => `${prefix}-${Math.random().toString(36).slice(2, 10).toUpperCase()}`;

function manager(): ApplicationManagerSnapshot {
  const state = getState();
  return clone({ settings: state.applications, forms: state.applicationForms.map(managerForm), statusHistory: state.applicationStatusHistory });
}

function normalizeInput(input: ApplicationFormInput): ApplicationFormInput {
  const versionLabel = input.versionLabel.trim().slice(0, 32);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(versionLabel)) throw new DemoAccessError("Use a short manual version label.");
  const title = input.title.trim().slice(0, 140);
  if (!title) throw new DemoAccessError("Form title is required.");
  if (input.questions.length > 50) throw new DemoAccessError("A form cannot contain more than 50 questions.");
  const ids = new Set<string>();
  for (const question of input.questions) {
    if (!question.id || ids.has(question.id)) throw new DemoAccessError("Question IDs must be unique stable identifiers.");
    ids.add(question.id);
    if (!question.prompt.trim()) throw new DemoAccessError("Every question needs a prompt.");
    if ((question.type === "single_choice" || question.type === "select" || question.type === "multiple_choice") && question.options.length < 2) throw new DemoAccessError("Choice questions need at least two options.");
  }
  if (!input.settings || typeof input.settings.allowMultipleSubmissions !== "boolean") throw new DemoAccessError("Choose whether repeat submissions are allowed.");
  return {
    ...clone(input), versionLabel, title, description: input.description.trim().slice(0, 1000),
    questions: input.questions.map((question) => ({ ...question, prompt: question.prompt.trim(), helpText: question.helpText.trim(), placeholder: question.placeholder?.trim() || undefined, options: question.options.map((option) => ({ ...option, label: option.label.trim(), description: option.description?.trim() || undefined })) })),
    settings: { ...DEFAULT_APPLICATION_FORM_SETTINGS, ...input.settings, introMessage: input.settings.introMessage.trim().slice(0, 2000), confirmationMessage: input.settings.confirmationMessage.trim().slice(0, 1000) },
  };
}

function activeForm() {
  const state = getState();
  return state.applicationForms.find((form) => form.id === state.applications.activeFormId && form.status === "published" && !form.archivedAt) ?? null;
}

function recordStatus(open: boolean, activeFormId: string | null, note: string) {
  const event: ApplicationStatusEvent = { id: id("DEMO-APP-EVENT"), open, activeFormId, changedBy: demoActor().id, changedAt: nowIso(), note };
  getState().applicationStatusHistory.unshift(event);
}

function audit(action: Parameters<typeof pushAudit>[0]["action"], summary: string, targetId: string | null, detail?: string) {
  pushAudit({ actorId: demoActor().id, action, targetType: "staff", targetId, severity: "notice", summary, detail: detail ?? null });
}

function notifyOwners(title: string, body: string, href: string) {
  getState().staff.filter((staff) => staff.role === "owner" && staff.account.status === "active").forEach((owner) => pushNotification(owner.id, "application", title, body, href));
}

// Source diagnostics may contain IPs, linked IDs or an original transport payload.
function redactSubmission(s: ReturnType<typeof getState>['applicationSubmissions'][number]) {
  return {id:s.id,formId:s.formId,formVersion:s.formVersion,source:s.source,sourceMetadata:{},formSnapshot:publicSnapshotFields(s.formSnapshot),answers:wireAnswers(s.formSnapshot.questions,s.answers),applicantName:s.applicantName,applicantEmail:s.applicantEmail,applicantStaffId:s.applicantStaffId,status:s.status,isDemo:s.isDemo,submittedAt:s.submittedAt,updatedAt:s.updatedAt,updatedBy:s.updatedBy};
}
function profileItems(staffId: string): ApplicationProfileHistoryItem[] {
  return getState().applicationSubmissions
    .filter((submission) => submission.applicantStaffId === staffId).map(redactSubmission)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
    .map((submission) => ({
      submissionId: submission.id,
      formId: submission.formId,
      formTitle: submission.formSnapshot.title,
      formVersion: submission.formVersion,
      formSource: submission.formSnapshot.source,
      formSourceMetadata: {},
      source: submission.source,
      sourceMetadata: {},
      submittedAt: submission.submittedAt,
      responseCount: countApplicationResponses(submission.answers),
      status: submission.status,
      isDemo: submission.isDemo,
      answers: submission.formSnapshot.questions.map((question) => ({ questionId: question.id, prompt: question.prompt, type: question.type, answer: presentApplicationAnswer(question, submission.answers[question.id]) ?? null })),
    }));
}

function canViewHistory(staffId: string) {
  if (isDemoImpersonating()) throw new DemoAccessError("Application history is unavailable during impersonation.", "impersonation_read_only");
  const actor = demoActor();
  const self = actor.id === staffId;
  if (!self) {
    if (!actor.permissions.includes("view:staff_profile") || !actor.permissions.includes("view:staff_applications")) throw new DemoAccessError("You do not have access to staff application history.");
    if (!actor.permissions.includes("view:staff_applications_bypass") && !getState().applicationPrivacy[staffId]) return false;
  }
  audit(actor.permissions.includes("view:staff_applications_bypass") && !self ? "application.history_viewed_bypass" : "application.history_viewed", "Viewed staff application history", staffId);
  commit();return true;
}

export const mockApplicationsService: ApplicationsService = {
  async get() {
    await delay(0.3);
    requireDemoPermission("view:application_forms");
    return manager();
  },

  async set(patch: Partial<Pick<StaffApplicationSettings, "open" | "closedMessage" | "opensAt" | "activeFormId">>) {
    await delay(0.3);
    requireDemoPermission("view:application_forms");
    requireDemoPermission("manage:application_availability");
    const state = getState();
    const next = { ...state.applications, ...patch, updatedBy: demoActor().id, updatedAt: nowIso() };
    const selected = next.activeFormId ? state.applicationForms.find((form) => form.id === next.activeFormId && form.status === "published" && !form.archivedAt) : null;
    if (next.open && !selected) throw new DemoAccessError("Publish and select an active form before opening applications.");
    if (next.activeFormId && !selected) throw new DemoAccessError("The selected form is not a published version.");
    const openChanged = next.open !== state.applications.open;
    const activeChanged = next.activeFormId !== state.applications.activeFormId;
    state.applications = next;
    if (openChanged || activeChanged) recordStatus(next.open, next.activeFormId, next.open ? "Applications opened or active form changed." : "Applications closed or active form changed.");
    audit("application.settings_changed", `Updated staff application availability`, null, JSON.stringify({ open: next.open, activeFormId: next.activeFormId }));
    if (openChanged) notifyOwners(next.open ? "Staff applications opened" : "Staff applications closed", next.open ? "The demo form is accepting sample submissions." : "The demo form is closed.", "/dashboard/tools/applications");
    else if (activeChanged) notifyOwners("Active staff application form changed", "A different published demo version is now selected for new sample submissions.", "/dashboard/tools/applications");
    commit();
    return manager();
  },

  async createForm(raw) {
    await delay(0.5);
    requireDemoPermission("view:application_forms");
    requireDemoPermission("create:application_forms");
    requireDemoNotImpersonating();
    const adapted = applicationSourceAdapterRegistry.adaptForm("dashboard_builder", raw);
    const input = normalizeInput(adapted.input);
    const form: ApplicationForm = { id: id("DEMO-APP-FORM"), historyKey: id("DEMO-APP-HISTORY"), ...input, source: adapted.source, sourceMetadata: adapted.sourceMetadata, status: "draft", isDemo: true, createdBy: demoActor().id, createdAt: nowIso(), updatedAt: nowIso(), publishedAt: null, archivedAt: null };
    getState().applicationForms.unshift(form);
    audit("application.form_created", `Created demo staff application form ${form.versionLabel}`, form.id);
    commit();
    return manager();
  },

  async saveForm(formId, raw) {
    await delay(0.45);
    requireDemoPermission("view:application_forms");
    requireDemoPermission("edit:application_forms");
    requireDemoNotImpersonating();
    const state = getState();
    const form = state.applicationForms.find((candidate) => candidate.id === formId);
    if (!form) throw new DemoAccessError("Application form not found.");
    if (form.status !== "draft") throw new DemoAccessError("Published form versions are immutable. Duplicate this version to make changes.");
    if (!raw.updatedAt || raw.updatedAt !== form.updatedAt) throw new DemoAccessError("This draft changed in another session. Reload it before saving.");
    const input = normalizeInput(raw);
    if (state.applicationForms.some((candidate) => candidate.id !== formId && candidate.historyKey === form.historyKey && candidate.versionLabel === input.versionLabel)) throw new DemoAccessError("That manual version label already exists in this form history.");
    Object.assign(form, input, { updatedAt: nowIso() });
    audit("application.form_saved", `Saved demo staff application form ${form.versionLabel}`, form.id);
    commit();
    return manager();
  },

  async duplicateForm(formId, versionLabel) {
    await delay(0.4);
    requireDemoPermission("view:application_forms");
    requireDemoPermission("manage:application_versions");
    requireDemoNotImpersonating();
    const state = getState();
    const source = state.applicationForms.find((candidate) => candidate.id === formId);
    if (!source) throw new DemoAccessError("Application form not found.");
    const version = versionLabel.trim().slice(0, 32);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(version)) throw new DemoAccessError("Use a short manual version label.");
    if (state.applicationForms.some((candidate) => candidate.historyKey === source.historyKey && candidate.versionLabel === version)) throw new DemoAccessError("That manual version label already exists in this form history.");
    const copy: ApplicationForm = { ...clone(source), id: id("DEMO-APP-FORM"), versionLabel: version, status: "draft", isDemo: true, createdBy: demoActor().id, createdAt: nowIso(), updatedAt: nowIso(), publishedAt: null, archivedAt: null };
    state.applicationForms.unshift(copy);
    audit("application.form_duplicated", `Duplicated demo staff application form to version ${version}`, copy.id, JSON.stringify({ sourceId: formId }));
    commit();
    return manager();
  },

  async transitionForm(formId, action) {
    await delay(0.4);
    requireDemoPermission("view:application_forms");
    const permission = action === "publish" ? "publish:application_forms"
      : action === "archive" ? "edit:application_forms"
        : action === "restore" ? "restore:application_versions"
          : "manage:application_availability";
    requireDemoPermission(permission);
    requireDemoNotImpersonating();
    const state = getState();
    const form = state.applicationForms.find((candidate) => candidate.id === formId);
    if (!form) throw new DemoAccessError("Application form not found.");
    const now = nowIso();
    if (action === "publish") {
      if (form.status !== "draft") throw new DemoAccessError("Only a draft can be published.");
      if (!form.questions.length) throw new DemoAccessError("Add at least one question before publishing.");
      form.status = "published";
      form.publishedAt = now;
      form.archivedAt = null;
      form.updatedAt = now;
      // Publishing does not silently change which version public applicants see.
      audit("application.form_published", `Published demo staff application form ${form.versionLabel}`, form.id);
      notifyOwners("Demo application form published", `Version ${form.versionLabel} is ready to use in the demo.`, "/dashboard/tools/applications");
    } else if (action === "archive") {
      if (form.status !== "published") throw new DemoAccessError("Only a published form can be archived.");
      if (state.applications.activeFormId === form.id) requireDemoPermission("manage:application_availability");
      form.status = "archived";
      form.archivedAt = now;
      form.updatedAt = now;
      if (state.applications.activeFormId === form.id) {
        state.applications.activeFormId = null;
        state.applications.open = false;
        state.applications.updatedBy = demoActor().id;
        state.applications.updatedAt = now;
        recordStatus(false, null, "Active demo form archived; applications closed.");
        notifyOwners("Staff applications closed", "The active demo form was archived, so public sample submissions have been closed.", "/dashboard/tools/applications");
      }
      audit("application.form_archived", `Archived demo staff application form ${form.versionLabel}`, form.id);
    } else if (action === "restore") {
      if (form.status !== "archived") throw new DemoAccessError("Only an archived form can be restored.");
      form.status = "published";
      form.archivedAt = null;
      form.updatedAt = now;
      audit("application.form_restored", `Restored demo staff application form ${form.versionLabel}`, form.id);
    } else {
      if (form.status !== "published") throw new DemoAccessError("Only a published form can become active.");
      state.applications.activeFormId = form.id;
      state.applications.updatedBy = demoActor().id;
      state.applications.updatedAt = now;
      recordStatus(state.applications.open, form.id, "Active demo form changed.");
      audit("application.form_activated", `Made demo application version ${form.versionLabel} active`, form.id);
      notifyOwners("Active staff application form changed", `Demo version ${form.versionLabel} is now selected for new submissions.`, "/dashboard/tools/applications");
    }
    commit();
    return manager();
  },

  async listSubmissions(query = "") {
    await delay(0.4);
    if (isDemoImpersonating()) throw new DemoAccessError("Application submissions are unavailable during impersonation.", "impersonation_read_only");
    requireDemoPermission("view:application_submissions");
    const q = query.trim().toLowerCase();
    return clone(getState().applicationSubmissions.map(redactSubmission).filter((submission) => !q || `${submission.applicantName} ${submission.applicantEmail} ${submission.formVersion} ${submission.formSnapshot.title}`.toLowerCase().includes(q)).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
  },

  async updateSubmission(input) {
    await delay(0.4);
    requireDemoPermission("view:application_submissions");
    requireDemoPermission("manage:application_submissions");
    requireDemoNotImpersonating();
    const state = getState();
    const submission = state.applicationSubmissions.find((candidate) => candidate.id === input.id);
    if (!submission) throw new DemoAccessError("Application submission not found.");
    const previousStatus = submission.status;
    const previousStaffId = submission.applicantStaffId;
    if (input.status !== undefined) {
      if (!SUBMISSION_STATUSES.has(input.status)) throw new DemoAccessError("Choose a valid review status.");
      submission.status = input.status;
    }
    if (input.applicantStaffId !== undefined) {
      if (input.applicantStaffId !== null && input.applicantStaffId !== previousStaffId) {
        const member = findStaff(input.applicantStaffId);
        if (!member) throw new DemoAccessError("Staff member not found.");
        if (!member.email || member.email.trim().toLowerCase() !== submission.applicantEmail.trim().toLowerCase()) throw new DemoAccessError("Link this response only to a staff profile with a matching email address.");
      }
      submission.applicantStaffId = input.applicantStaffId;
    }
    submission.updatedAt = nowIso();
    submission.updatedBy = demoActor().id;
    audit("application.submission_updated", `Updated demo staff application review status`, submission.id, JSON.stringify({ status: submission.status, linked: !!submission.applicantStaffId }));
    if (previousStaffId && previousStatus !== submission.status) pushNotification(previousStaffId, "application", "Application status updated", `Your demo application status is now ${submission.status.replaceAll("_", " ")}.`, "/dashboard/profile");
    if (submission.applicantStaffId && submission.applicantStaffId !== previousStaffId) pushNotification(submission.applicantStaffId, "application", "Application response linked", "A demo application response has been linked to your profile.", "/dashboard/profile");
    commit();
    return clone(state.applicationSubmissions.map(redactSubmission).sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)));
  },

  async getPublic() {
    await delay(0.2);
    const state = getState();
    const form = activeForm();
    const open = state.applications.open && (!state.applications.opensAt || Date.parse(state.applications.opensAt)<=Date.now()) && !!form;
    return { open, closedMessage: state.applications.closedMessage, opensAt: state.applications.opensAt, form: open && form ? { id: form.id, historyKey: form.historyKey, versionLabel: form.versionLabel, title: form.title, description: form.description, questions: managerForm(form).questions, settings: managerForm(form).settings } : null };
  },

  async submitPublic(input) {
    await delay(0.6);
    if (input.companyWebsite?.trim()) return { message: "Thank you. Your application has been submitted for review." };
    const state = getState();
    const form = activeForm();
    if (!state.applications.open || (state.applications.opensAt && Date.parse(state.applications.opensAt)>Date.now()) || !form) throw new DemoAccessError(state.applications.closedMessage || "Applications are currently closed.");
    const adapted = applicationSourceAdapterRegistry.adaptSubmission("custom_website", input, form);
    const applicantName = adapted.input.applicantName.trim().slice(0, 120);
    const applicantEmail = adapted.input.applicantEmail.trim().toLowerCase().slice(0, 254);
    if (!applicantName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) throw new DemoAccessError("Enter a name and a valid email address.");
    const answers = adapted.input.answers;
    const errors = validateApplicationAnswers(form.questions, answers);
    if (Object.keys(errors).length) throw new DemoAccessError("Check the required fields and try again.");
    if (!form.settings.allowMultipleSubmissions && state.applicationSubmissions.some((submission) => submission.formId === form.id && submission.applicantEmail.toLowerCase() === applicantEmail)) return { message: form.settings.confirmationMessage };
    const now = nowIso();
    const submission: ApplicationSubmission = {
      id: id("DEMO-APP-SUB"), formId: form.id, formVersion: form.versionLabel,
      formSnapshot: { id: form.id, historyKey: form.historyKey, versionLabel: form.versionLabel, title: form.title, description: form.description, questions: clone(form.questions), settings: clone(form.settings), source: form.source, sourceMetadata: clone(form.sourceMetadata) },
      source: adapted.source, sourceMetadata: adapted.sourceMetadata,
      applicantStaffId: null, applicantName, applicantEmail, answers: clone(answers), status: "new", isDemo: true, submittedAt: now, updatedAt: now, updatedBy: null,
    };
    state.applicationSubmissions.unshift(submission);
    audit("application.submitted", "Received a demo public staff application", submission.id, JSON.stringify({ formId: form.id, formVersion: form.versionLabel }));
    notifyOwners("New demo staff application received", `A sample response was submitted for ${form.title} · ${form.versionLabel}.`, `/dashboard/tools/applications?submission=${submission.id}`);
    commit();
    return { message: form.settings.confirmationMessage };
  },

  async getProfileHistory(staffId) {
    await delay(0.25);
    if(!canViewHistory(staffId))return [];
    return clone(profileItems(staffId));
  },

  async getPrivacy() {
    await delay(0.15);
    if (isDemoImpersonating()) return { showHistory: false, editable: false };
    requireDemoPermission("view:settings");
    return { showHistory: !!getState().applicationPrivacy[demoActor().id], editable: demoActor().permissions.includes("manage:application_privacy") };
  },

  async setPrivacy(showHistory) {
    await delay(0.2);
    requireDemoPermission("manage:application_privacy");
    requireDemoNotImpersonating();
    const state = getState();
    state.applicationPrivacy[demoActor().id] = showHistory;
    audit("application.privacy_changed", `${showHistory ? "Enabled" : "Disabled"} application history on own demo profile`, demoActor().id);
    commit();
    return { showHistory, editable: true };
  },
};
