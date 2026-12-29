import "server-only";
import { wireAnswers } from "@/lib/application-wire";
import { managerForm,publicSnapshotFields } from "@/lib/application-response";
import { createHmac } from "node:crypto";
import { and, asc, desc, eq, ilike, isNull, lt, ne, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  applicationFormEvents, applicationForms, applicationStatusEvents, applicationSubmissions, auditLogs,
  notifications, publicApplicationRateLimitHits, staffAccounts, staffApplicationPrivacy, staffApplicationSettings,
} from "@/db/schema";
import { countApplicationResponses, presentApplicationAnswer } from "@/lib/application-history";
import { applicationSourceAdapterRegistry, cloneApplicationSourceMetadata } from "@/lib/application-sources";
import {
  DEFAULT_APPLICATION_FORM_SETTINGS,
  validateApplicationAnswers,
  type ApplicationForm,
  type ApplicationFormInput,
  type ApplicationFormSettings,
  type ApplicationOption,
  type ApplicationQuestion,
  type ApplicationQuestionType,
  type ApplicationSubmission,
  type ApplicationSubmissionStatus,
} from "@/lib/applications";
import type { StaffApplicationSettings } from "@/lib/types";
import { AccessError, assertPermission, type Authorization } from "./authorization";
import type { Permission } from "@/lib/permissions";
import { newId } from "./staff-service";
import { clientIp, getSecret } from "./auth";

const SETTINGS_ID = "staff-applications";
const STATUS_VALUES = new Set<ApplicationSubmissionStatus>(["new", "reviewing", "shortlisted", "declined", "accepted", "withdrawn"]);
const QUESTION_TYPES = new Set<ApplicationQuestionType>(["short_text", "long_text", "single_choice", "select", "multiple_choice", "yes_no", "date", "number"]);

function requireApplicationPermissions(auth: Authorization, ...permissions: Permission[]) {
  for (const permission of permissions) assertPermission(auth, permission);
}
type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>["transaction"]>[0]>[0];

type FormRow = typeof applicationForms.$inferSelect;

export function mapApplicationForm(row: FormRow): ApplicationForm {
  return {
    id: row.id,
    historyKey: row.historyKey,
    versionLabel: row.versionLabel,
    title: row.title,
    description: row.description ?? "",
    status: row.status as ApplicationForm["status"],
    questions: (row.questions ?? []) as ApplicationQuestion[],
    settings: { ...DEFAULT_APPLICATION_FORM_SETTINGS, ...((row.settings ?? {}) as Partial<ApplicationFormSettings>) },
    source: typeof row.source === "string" && row.source.trim() ? row.source.trim() : "legacy",
    sourceMetadata: cloneApplicationSourceMetadata(row.sourceMetadata),
    isDemo: row.isDemo,
    createdBy: row.createdBy,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    publishedAt: row.publishedAt?.toISOString() ?? null,
    archivedAt: row.archivedAt?.toISOString() ?? null,
  };
}

function mapSettings(row: typeof staffApplicationSettings.$inferSelect): StaffApplicationSettings {
  return {
    open: row.open,
    closedMessage: row.closedMessage,
    opensAt: row.opensAt?.toISOString() ?? null,
    activeFormId: row.activeFormId,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapSubmission(row: typeof applicationSubmissions.$inferSelect): ApplicationSubmission {
  const storedSnapshot = row.formSnapshot && typeof row.formSnapshot === "object" && !Array.isArray(row.formSnapshot)
    ? row.formSnapshot as Partial<ApplicationSubmission["formSnapshot"]>
    : {};
  return {
    id: row.id,
    formId: row.formId,
    formVersion: row.formVersion,
    formSnapshot: {
      ...publicSnapshotFields(storedSnapshot),
      source: typeof storedSnapshot.source === "string" && storedSnapshot.source.trim() ? storedSnapshot.source : "legacy",
      sourceMetadata: {},
    } as ApplicationSubmission["formSnapshot"],
    source: typeof row.source === "string" && row.source.trim() ? row.source.trim() : "legacy",
    sourceMetadata: {},
    applicantStaffId: row.applicantStaffId,
    applicantName: row.applicantName,
    applicantEmail: row.applicantEmail,
    answers: wireAnswers(storedSnapshot.questions ?? [], (row.answers ?? {}) as Record<string, unknown>),
    status: row.status as ApplicationSubmissionStatus,
    isDemo: row.isDemo,
    submittedAt: row.submittedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}

function mapStatusEvent(row: typeof applicationStatusEvents.$inferSelect) {
  return {
    id: row.id,
    open: row.open,
    activeFormId: row.activeFormId,
    changedBy: row.changedBy,
    changedAt: row.changedAt.toISOString(),
    note: row.note,
  };
}

async function ensureSettings(): Promise<typeof staffApplicationSettings.$inferSelect> {
  const db = getDb();
  const [existing] = await db.select().from(staffApplicationSettings).where(eq(staffApplicationSettings.id, SETTINGS_ID)).limit(1);
  if (existing) return existing;
  await db.insert(staffApplicationSettings).values({ id: SETTINGS_ID, open: false, closedMessage: "Staff applications are currently closed." }).onConflictDoNothing();
  const [created] = await db.select().from(staffApplicationSettings).where(eq(staffApplicationSettings.id, SETTINGS_ID)).limit(1);
  if (!created) throw new AccessError(503, "unavailable", "Application settings are temporarily unavailable.");
  return created;
}

async function auditTx(tx: DbTransaction, auth: Authorization, action: string, summary: string, targetId: string | null, detail: Record<string, unknown> = {}, severity = "notice") {
  await tx.insert(auditLogs).values({
    id: newId(), actorId: auth.actor.id, actorName: auth.actor.displayName,
    impersonating: null, action, severity, summary,
    detail: JSON.stringify(detail), targetType: "staff_application", targetId,
    targetName: null, ip: null,
  });
}

async function notifyTx(tx: DbTransaction, userId: string, type: "application" | "document", title: string, body: string, href: string | null) {
  await tx.insert(notifications).values({ id: newId(), userId, type, title, body, href, read: false });
}

async function notifyApplicationManagers(tx: DbTransaction, title: string, body: string, href: string) {
  const owners = await tx.select({ id: staffAccounts.id }).from(staffAccounts).where(and(eq(staffAccounts.rank, "owner"), eq(staffAccounts.status, "active")));
  for (const owner of owners) await notifyTx(tx, owner.id, "application", title, body, href);
}

function cleanText(value: unknown, max: number, label: string, required = false): string {
  if (typeof value !== "string") throw new AccessError(400, "invalid_input", `${label} must be text.`);
  const text = value.trim();
  if (required && !text) throw new AccessError(400, "invalid_input", `${label} is required.`);
  if (text.length > max) throw new AccessError(400, "invalid_input", `${label} is too long.`);
  return text;
}

function isUniqueConstraintError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

function sanitizeQuestionList(value: unknown): ApplicationQuestion[] {
  if (!Array.isArray(value) || value.length > 50) throw new AccessError(400, "invalid_input", "A form must contain no more than 50 questions.");
  const ids = new Set<string>();
  return value.map((raw, index) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new AccessError(400, "invalid_input", `Question ${index + 1} is invalid.`);
    const input = raw as Record<string, unknown>;
    const id = cleanText(input.id, 80, "Question ID", true);
    if (!/^[a-zA-Z0-9_-]+$/.test(id) || ids.has(id)) throw new AccessError(400, "invalid_input", "Question IDs must be unique stable identifiers.");
    ids.add(id);
    if (typeof input.type !== "string" || !QUESTION_TYPES.has(input.type as ApplicationQuestionType)) throw new AccessError(400, "invalid_input", `Question ${index + 1} has an unknown type.`);
    const type = input.type as ApplicationQuestionType;
    const prompt = cleanText(input.prompt, 500, "Question prompt", true);
    const helpText = cleanText(input.helpText ?? "", 1000, "Question help text");
    const placeholder = cleanText(input.placeholder ?? "", 200, "Question placeholder");
    if (typeof input.required !== "boolean") throw new AccessError(400, "invalid_input", "Question required must be true or false.");
    const rawOptions = input.options ?? [];
    if (!Array.isArray(rawOptions) || rawOptions.length > 20) throw new AccessError(400, "invalid_input", "Question options must be a list of at most 20 items.");
    const optionIds = new Set<string>();
    const options: ApplicationOption[] = rawOptions.map((rawOption) => {
      if (!rawOption || typeof rawOption !== "object" || Array.isArray(rawOption)) throw new AccessError(400, "invalid_input", "An option is invalid.");
      const option = rawOption as Record<string, unknown>;
      const optionId = cleanText(option.id, 80, "Option ID", true);
      if (!/^[a-zA-Z0-9_-]+$/.test(optionId) || optionIds.has(optionId)) throw new AccessError(400, "invalid_input", "Option IDs must be unique within each question.");
      optionIds.add(optionId);
      return { id: optionId, label: cleanText(option.label, 200, "Option label", true), ...(typeof option.description === "string" && option.description.trim() ? { description: cleanText(option.description, 500, "Option description") } : {}) };
    });
    if ((type === "single_choice" || type === "select" || type === "multiple_choice") && options.length < 2) throw new AccessError(400, "invalid_input", "Choice questions require at least two options.");
    const integer = (field: string, min: number, max: number): number | undefined => {
      if (input[field] === undefined || input[field] === null || input[field] === "") return undefined;
      const number = Number(input[field]);
      if (!Number.isInteger(number) || number < min || number > max) throw new AccessError(400, "invalid_input", `${field} must be between ${min} and ${max}.`);
      return number;
    };
    const range = (field: string): number | undefined => {
      if (input[field] === undefined || input[field] === null || input[field] === "") return undefined;
      const number = Number(input[field]);
      if (!Number.isFinite(number) || Math.abs(number) > 1_000_000) throw new AccessError(400, "invalid_input", `${field} is outside the supported range.`);
      return number;
    };
    const minLength = integer("minLength", 0, 12_000);
    const maxLength = integer("maxLength", 1, 12_000);
    const min = range("min");
    const max = range("max");
    const minSelections = integer("minSelections", 0, options.length);
    const maxSelections = integer("maxSelections", 1, options.length);
    if (minLength !== undefined && maxLength !== undefined && minLength > maxLength) throw new AccessError(400, "invalid_input", "Minimum length cannot exceed maximum length.");
    if (min !== undefined && max !== undefined && min > max) throw new AccessError(400, "invalid_input", "Minimum value cannot exceed maximum value.");
    if (minSelections !== undefined && maxSelections !== undefined && minSelections > maxSelections) throw new AccessError(400, "invalid_input", "Minimum selections cannot exceed the maximum.");
    return {
      id, type, prompt, helpText, ...(placeholder ? { placeholder } : {}), required: input.required, options,
      ...(minLength !== undefined ? { minLength } : {}), ...(maxLength !== undefined ? { maxLength } : {}),
      ...(min !== undefined ? { min } : {}), ...(max !== undefined ? { max } : {}),
      ...(minSelections !== undefined ? { minSelections } : {}), ...(maxSelections !== undefined ? { maxSelections } : {}),
    };
  });
}

function sanitizeFormInput(raw: Record<string, unknown>): ApplicationFormInput {
  const versionLabel = cleanText(raw.versionLabel, 32, "Version", true);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(versionLabel)) throw new AccessError(400, "invalid_input", "Use a short manual version label (letters, numbers, dot, underscore or hyphen).");
  const title = cleanText(raw.title, 140, "Form title", true);
  const description = cleanText(raw.description ?? "", 1000, "Form description");
  const questions = sanitizeQuestionList(raw.questions);
  const rawSettings = raw.settings;
  if (!rawSettings || typeof rawSettings !== "object" || Array.isArray(rawSettings)) throw new AccessError(400, "invalid_input", "Form settings are required.");
  const settings = rawSettings as Record<string, unknown>;
  if (typeof settings.allowMultipleSubmissions !== "boolean") throw new AccessError(400, "invalid_input", "Choose whether repeat submissions are allowed.");
  return {
    versionLabel, title, description, questions,
    settings: {
      introMessage: cleanText(settings.introMessage ?? "", 2000, "Introduction"),
      confirmationMessage: cleanText(settings.confirmationMessage ?? "", 1000, "Confirmation message", true),
      allowMultipleSubmissions: settings.allowMultipleSubmissions,
    },
    updatedAt: typeof raw.updatedAt === "string" ? raw.updatedAt : undefined,
  };
}

function validateFormReady(input: ApplicationFormInput) {
  if (input.questions.length < 1) throw new AccessError(400, "invalid_input", "Add at least one question before publishing.");
  const questionIds = new Set(input.questions.map((question) => question.id));
  if (questionIds.size !== input.questions.length) throw new AccessError(400, "invalid_input", "Question IDs must be unique.");
}

async function getSettings() {
  const row = await ensureSettings();
  return mapSettings(row);
}

export async function getApplicationManagerSnapshot(auth: Authorization) {
  requireApplicationPermissions(auth, "view:application_forms");
  const db = getDb();
  const settingsRow = await ensureSettings();
  const [formRows, eventRows] = await Promise.all([
    db.select().from(applicationForms).orderBy(desc(applicationForms.updatedAt), asc(applicationForms.historyKey), asc(applicationForms.versionLabel)),
    db.select().from(applicationStatusEvents).orderBy(desc(applicationStatusEvents.changedAt)).limit(100),
  ]);
  return { settings: mapSettings(settingsRow), forms: formRows.map(row => managerForm(mapApplicationForm(row))), statusHistory: eventRows.map(mapStatusEvent) };
}

function toPublicForm(form: ApplicationForm) {
  return {
    id: form.id,
    historyKey: form.historyKey,
    versionLabel: form.versionLabel,
    title: form.title,
    description: form.description,
    questions: form.questions,
    settings: form.settings,
  };
}

export async function getPublicApplicationState() {
  const db = getDb();
  const settings = await ensureSettings();
  const [active] = settings.activeFormId
    ? await db.select().from(applicationForms).where(and(eq(applicationForms.id, settings.activeFormId), eq(applicationForms.status, "published"), isNull(applicationForms.archivedAt))).limit(1)
    : [];
  const open = settings.open && (!settings.opensAt || settings.opensAt.getTime() <= Date.now()) && !!active;
  return {
    open,
    closedMessage: settings.closedMessage,
    opensAt: settings.opensAt?.toISOString() ?? null,
    form: open && active ? toPublicForm(managerForm(mapApplicationForm(active))) : null,
  };
}

export async function listApplicationSubmissions(auth: Authorization, query = ""): Promise<ApplicationSubmission[]> {
  if (auth.impersonating) throw new AccessError(403, "impersonation_read_only", "Application submissions are unavailable during impersonation.");
  requireApplicationPermissions(auth, "view:application_submissions");
  const db = getDb();
  const trimmed = query.trim().slice(0, 120);
  const where = trimmed ? or(
    ilike(applicationSubmissions.applicantName, `%${trimmed}%`),
    ilike(applicationSubmissions.applicantEmail, `%${trimmed}%`),
    ilike(applicationSubmissions.formVersion, `%${trimmed}%`),
  ) : undefined;
  const rows = await db.select().from(applicationSubmissions).where(where).orderBy(desc(applicationSubmissions.submittedAt)).limit(500);
  return rows.map(mapSubmission);
}

export async function createApplicationForm(auth: Authorization, raw: Record<string, unknown>) {
  requireApplicationPermissions(auth, "view:application_forms", "create:application_forms");
  const adapted = applicationSourceAdapterRegistry.adaptForm("dashboard_builder", raw);
  const input = sanitizeFormInput(adapted.input as unknown as Record<string, unknown>);
  const now = new Date();
  const historyKey = newId();
  const formId = newId();
  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.insert(applicationForms).values({
      id: formId, historyKey, versionLabel: input.versionLabel, title: input.title, description: input.description,
      status: "draft", questions: input.questions, settings: input.settings,
      source: adapted.source, sourceMetadata: adapted.sourceMetadata, isDemo: false,
      createdBy: auth.actor.id, createdAt: now, updatedAt: now,
    });
    await tx.insert(applicationFormEvents).values({ id: newId(), formId, action: "created", actorId: auth.actor.id, detail: { versionLabel: input.versionLabel }, createdAt: now });
    await auditTx(tx, auth, "application.form_created", `Created staff application form ${input.versionLabel}`, formId, { versionLabel: input.versionLabel });
  });
  return getApplicationManagerSnapshot(auth);
}

export async function saveApplicationForm(auth: Authorization, id: string, raw: Record<string, unknown>) {
  requireApplicationPermissions(auth, "view:application_forms", "edit:application_forms");
  const input = sanitizeFormInput(raw);
  const db = getDb();
  const [existing] = await db.select().from(applicationForms).where(eq(applicationForms.id, id)).limit(1);
  if (!existing) throw new AccessError(404, "not_found", "Application form not found.");
  if (existing.status !== "draft") throw new AccessError(409, "conflict", "Published form versions are immutable. Duplicate this version to make changes.");
  if (!input.updatedAt || new Date(input.updatedAt).getTime() !== existing.updatedAt.getTime()) throw new AccessError(409, "conflict", "This draft changed in another session. Reload it before saving.");
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      const [versionCollision] = await tx.select({ id: applicationForms.id }).from(applicationForms)
        .where(and(eq(applicationForms.historyKey, existing.historyKey), eq(applicationForms.versionLabel, input.versionLabel), ne(applicationForms.id, id))).limit(1);
      if (versionCollision) throw new AccessError(409, "conflict", "That form version label already exists in this form history.");
      const [updated] = await tx.update(applicationForms).set({
        versionLabel: input.versionLabel, title: input.title, description: input.description,
        questions: input.questions, settings: input.settings, updatedAt: now,
      }).where(and(eq(applicationForms.id, id), eq(applicationForms.status, "draft"), eq(applicationForms.updatedAt, existing.updatedAt))).returning({ id: applicationForms.id });
      if (!updated) throw new AccessError(409, "conflict", "This draft changed in another session. Reload it before saving.");
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: id, action: "draft_saved", actorId: auth.actor.id, detail: { versionLabel: input.versionLabel }, createdAt: now });
      await auditTx(tx, auth, "application.form_saved", `Saved staff application form ${input.versionLabel}`, id, { versionLabel: input.versionLabel });
    });
  } catch (error) {
    if (error instanceof AccessError) throw error;
    if (isUniqueConstraintError(error)) throw new AccessError(409, "conflict", "That form version label already exists in this form history.");
    throw error;
  }
  return getApplicationManagerSnapshot(auth);
}

export async function duplicateApplicationForm(auth: Authorization, id: string, versionLabelRaw: unknown) {
  requireApplicationPermissions(auth, "view:application_forms", "manage:application_versions");
  const versionLabel = cleanText(versionLabelRaw, 32, "Version", true);
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,31}$/.test(versionLabel)) throw new AccessError(400, "invalid_input", "Use a short manual version label.");
  const db = getDb();
  const [source] = await db.select().from(applicationForms).where(eq(applicationForms.id, id)).limit(1);
  if (!source) throw new AccessError(404, "not_found", "Application form not found.");
  const newIdValue = newId();
  const now = new Date();
  try {
    await db.transaction(async (tx) => {
      await tx.insert(applicationForms).values({
        id: newIdValue, historyKey: source.historyKey, versionLabel, title: source.title,
        description: source.description, status: "draft", questions: source.questions,
        settings: source.settings, source: source.source, sourceMetadata: cloneApplicationSourceMetadata(source.sourceMetadata),
        isDemo: false, createdBy: auth.actor.id,
        createdAt: now, updatedAt: now,
      });
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: newIdValue, action: "duplicated", actorId: auth.actor.id, detail: { fromFormId: id, fromVersion: source.versionLabel, versionLabel }, createdAt: now });
      await auditTx(tx, auth, "application.form_duplicated", `Duplicated staff application form to version ${versionLabel}`, newIdValue, { sourceFormId: id, sourceVersion: source.versionLabel, versionLabel });
    });
  } catch (error) {
    if (error instanceof AccessError) throw error;
    if (isUniqueConstraintError(error)) throw new AccessError(409, "conflict", "That form version label already exists in this form history.");
    throw error;
  }
  return getApplicationManagerSnapshot(auth);
}

export async function transitionApplicationForm(auth: Authorization, id: string, action: "publish" | "archive" | "restore" | "activate") {
  const permission: Record<typeof action, Permission> = {
    publish: "publish:application_forms",
    archive: "edit:application_forms",
    restore: "restore:application_versions",
    activate: "manage:application_availability",
  };
  requireApplicationPermissions(auth, "view:application_forms", permission[action]);
  const db = getDb();
  await ensureSettings();
  const now = new Date();
  await db.transaction(async (tx) => {
    // Keep the lock order consistent with public submissions: availability row,
    // then the version row. This prevents publishing/archiving a form while a
    // submission is being accepted against stale settings.
    const [settings] = await tx.select().from(staffApplicationSettings)
      .where(eq(staffApplicationSettings.id, SETTINGS_ID)).for("update").limit(1);
    const [formRow] = await tx.select().from(applicationForms).where(eq(applicationForms.id, id)).for("update").limit(1);
    if (!settings) throw new AccessError(503, "unavailable", "Application settings are temporarily unavailable.");
    if (!formRow) throw new AccessError(404, "not_found", "Application form not found.");
    const form = mapApplicationForm(formRow);
    if (action === "archive" && settings.activeFormId === id) requireApplicationPermissions(auth, "manage:application_availability");

    if (action === "publish") {
      if (form.status !== "draft") throw new AccessError(409, "conflict", "Only a draft can be published.");
      validateFormReady({ versionLabel: form.versionLabel, title: form.title, description: form.description, questions: form.questions, settings: form.settings });
      // Publishing a version must not silently change public availability. Selecting
      // it for new submissions is a separate capability-gated action.
      await tx.update(applicationForms).set({ status: "published", publishedAt: now, archivedAt: null, updatedAt: now }).where(eq(applicationForms.id, id));
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: id, action: "published", actorId: auth.actor.id, detail: { versionLabel: form.versionLabel }, createdAt: now });
      await auditTx(tx, auth, "application.form_published", `Published staff application form ${form.versionLabel}`, id, { versionLabel: form.versionLabel });
      await notifyApplicationManagers(tx, "Staff application form published", `Version ${form.versionLabel} is ready to use.`, "/dashboard/tools/applications");
    } else if (action === "archive") {
      if (form.status !== "published") throw new AccessError(409, "conflict", "Only a published form can be archived.");
      await tx.update(applicationForms).set({ status: "archived", archivedAt: now, updatedAt: now }).where(eq(applicationForms.id, id));
      const isActive = settings.activeFormId === id;
      if (isActive) {
        await tx.update(staffApplicationSettings).set({ activeFormId: null, open: false, updatedBy: auth.actor.id, updatedAt: now }).where(eq(staffApplicationSettings.id, SETTINGS_ID));
        await tx.insert(applicationStatusEvents).values({ id: newId(), open: false, activeFormId: null, changedBy: auth.actor.id, changedAt: now, note: "Active form archived; applications closed." });
        await notifyApplicationManagers(tx, "Staff applications closed", "The active form was archived, so public submissions have been closed.", "/dashboard/tools/applications");
      }
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: id, action: "archived", actorId: auth.actor.id, detail: { versionLabel: form.versionLabel }, createdAt: now });
      await auditTx(tx, auth, "application.form_archived", `Archived staff application form ${form.versionLabel}`, id, { versionLabel: form.versionLabel }, "warning");
    } else if (action === "restore") {
      if (form.status !== "archived") throw new AccessError(409, "conflict", "Only an archived form can be restored.");
      await tx.update(applicationForms).set({ status: "published", archivedAt: null, updatedAt: now }).where(eq(applicationForms.id, id));
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: id, action: "restored", actorId: auth.actor.id, detail: { versionLabel: form.versionLabel }, createdAt: now });
      await auditTx(tx, auth, "application.form_restored", `Restored staff application form ${form.versionLabel}`, id, { versionLabel: form.versionLabel });
    } else {
      if (form.status !== "published") throw new AccessError(409, "conflict", "Only a published form can become active.");
      await tx.update(staffApplicationSettings).set({ activeFormId: id, updatedBy: auth.actor.id, updatedAt: now }).where(eq(staffApplicationSettings.id, SETTINGS_ID));
      await tx.insert(applicationFormEvents).values({ id: newId(), formId: id, action: "activated", actorId: auth.actor.id, detail: { versionLabel: form.versionLabel }, createdAt: now });
      await tx.insert(applicationStatusEvents).values({ id: newId(), open: settings.open, activeFormId: id, changedBy: auth.actor.id, changedAt: now, note: "Active form changed." });
      await auditTx(tx, auth, "application.form_activated", `Made staff application form ${form.versionLabel} active`, id, { versionLabel: form.versionLabel });
      await notifyApplicationManagers(tx, "Active staff application form changed", `Version ${form.versionLabel} is now selected for new submissions.`, "/dashboard/tools/applications");
    }
  });
  return getApplicationManagerSnapshot(auth);
}

export async function updateApplicationSettings(auth: Authorization, raw: Record<string, unknown>) {
  requireApplicationPermissions(auth, "view:application_forms", "manage:application_availability");
  const db = getDb();
  await ensureSettings();
  const patch: Partial<typeof staffApplicationSettings.$inferInsert> = { updatedBy: auth.actor.id, updatedAt: new Date() };
  if (raw.open !== undefined) {
    if (typeof raw.open !== "boolean") throw new AccessError(400, "invalid_input", "Applications open must be true or false.");
    patch.open = raw.open;
  }
  if (raw.closedMessage !== undefined) patch.closedMessage = cleanText(raw.closedMessage, 1000, "Closed message");
  if (raw.opensAt !== undefined) {
    if (raw.opensAt === null || raw.opensAt === "") patch.opensAt = null;
    else if (typeof raw.opensAt === "string" && !Number.isNaN(Date.parse(raw.opensAt))) patch.opensAt = new Date(raw.opensAt);
    else throw new AccessError(400, "invalid_input", "Reopening date is invalid.");
  }
  if (raw.activeFormId !== undefined) {
    if (raw.activeFormId === null || raw.activeFormId === "") patch.activeFormId = null;
    else if (typeof raw.activeFormId === "string" && raw.activeFormId.length <= 80) patch.activeFormId = raw.activeFormId;
    else throw new AccessError(400, "invalid_input", "Choose a valid active form.");
  }
  await db.transaction(async (tx) => {
    const [current] = await tx.select().from(staffApplicationSettings)
      .where(eq(staffApplicationSettings.id, SETTINGS_ID)).for("update").limit(1);
    if (!current) throw new AccessError(503, "unavailable", "Application settings are temporarily unavailable.");
    const nextActiveId = patch.activeFormId === undefined ? current.activeFormId : patch.activeFormId;
    const nextOpen = patch.open === undefined ? current.open : patch.open;
    const [activeForm] = nextActiveId ? await tx.select().from(applicationForms)
      .where(and(eq(applicationForms.id, nextActiveId), eq(applicationForms.status, "published"), isNull(applicationForms.archivedAt))).limit(1) : [];
    if (nextOpen && !activeForm) throw new AccessError(409, "conflict", "Publish and select an active form before opening applications.");
    if (nextActiveId && !activeForm) throw new AccessError(400, "invalid_input", "The selected form is not a published version.");
    const now = new Date();
    const openChanged = patch.open !== undefined && patch.open !== current.open;
    const activeChanged = patch.activeFormId !== undefined && patch.activeFormId !== current.activeFormId;
    await tx.update(staffApplicationSettings).set({ ...patch, updatedAt: now }).where(eq(staffApplicationSettings.id, SETTINGS_ID));
    if (openChanged || activeChanged) {
      await tx.insert(applicationStatusEvents).values({
        id: newId(), open: nextOpen, activeFormId: nextActiveId ?? null, changedBy: auth.actor.id, changedAt: now,
        note: activeChanged && !openChanged ? "Active form changed." : openChanged ? (nextOpen ? "Applications opened." : "Applications closed.") : null,
      });
      await auditTx(tx, auth, "application.settings_changed", "Updated staff application availability", null, { open: nextOpen, activeFormId: nextActiveId ?? null });
    }
    if (openChanged) await notifyApplicationManagers(tx, nextOpen ? "Staff applications opened" : "Staff applications closed", nextOpen ? "The public staff application form is accepting submissions." : "The public staff application form is now closed.", "/dashboard/tools/applications");
    else if (activeChanged) await notifyApplicationManagers(tx, "Active staff application form changed", "A different published version is now selected for new submissions.", "/dashboard/tools/applications");
  });
  return getApplicationManagerSnapshot(auth);
}

export async function updateApplicationSubmission(auth: Authorization, raw: Record<string, unknown>) {
  if (auth.impersonating || auth.invalidImpersonation) throw new AccessError(403,"forbidden","Review requires your own session.");
  requireApplicationPermissions(auth, "view:application_submissions", "manage:application_submissions");
  const id = typeof raw.id === "string" ? raw.id.slice(0, 80) : "";
  if (!id) throw new AccessError(400, "invalid_input", "Choose an application submission.");
  const db = getDb();
  const [existing] = await db.select().from(applicationSubmissions).where(eq(applicationSubmissions.id, id)).limit(1);
  if (!existing) throw new AccessError(404, "not_found", "Application submission not found.");
  const patch: Partial<typeof applicationSubmissions.$inferInsert> = { updatedAt: new Date(), updatedBy: auth.actor.id };
  let nextStatus = existing.status as ApplicationSubmissionStatus;
  if (raw.status !== undefined) {
    if (typeof raw.status !== "string" || !STATUS_VALUES.has(raw.status as ApplicationSubmissionStatus)) throw new AccessError(400, "invalid_input", "Choose a valid review status.");
    nextStatus = raw.status as ApplicationSubmissionStatus;
    patch.status = nextStatus;
  }
  if (raw.applicantStaffId !== undefined) {
    if (raw.applicantStaffId === null || raw.applicantStaffId === "") patch.applicantStaffId = null;
    else if (raw.applicantStaffId === existing.applicantStaffId) patch.applicantStaffId = existing.applicantStaffId;
    else if (typeof raw.applicantStaffId === "string" && raw.applicantStaffId.length <= 64) {
      const [member] = await db.select({ id: staffAccounts.id, email: staffAccounts.email }).from(staffAccounts).where(eq(staffAccounts.id, raw.applicantStaffId)).limit(1);
      if (!member) throw new AccessError(404, "not_found", "Staff member not found.");
      if (!member.email || member.email.trim().toLowerCase() !== existing.applicantEmail.trim().toLowerCase()) throw new AccessError(409, "conflict", "Link this response only to a staff profile with a matching email address.");
      patch.applicantStaffId = member.id;
    } else throw new AccessError(400, "invalid_input", "Choose a valid staff profile.");
  }
  const now = new Date();
  await db.transaction(async (tx) => {
    const [updated] = await tx.update(applicationSubmissions).set({ ...patch, updatedAt: now }).where(eq(applicationSubmissions.id, id)).returning();
    if (!updated) throw new AccessError(409, "conflict", "The submission changed in another session.");
    await auditTx(tx, auth, "application.submission_updated", `Updated staff application review status`, id, { status: nextStatus, linked: updated.applicantStaffId !== null });
    if (existing.applicantStaffId && existing.status !== nextStatus) {
      await notifyTx(tx, existing.applicantStaffId, "application", "Application status updated", `Your staff application status is now ${nextStatus.replaceAll("_", " ")}.`, "/dashboard/profile");
    }
    if (updated.applicantStaffId && updated.applicantStaffId !== existing.applicantStaffId) {
      await notifyTx(tx, updated.applicantStaffId, "application", "Application response linked", "A staff application response has been linked to your profile.", "/dashboard/profile");
    }
  });
  return listApplicationSubmissions(auth, "");
}

export async function getApplicationProfileHistory(staffId: string) {
  const rows = await getDb().select().from(applicationSubmissions)
    .where(eq(applicationSubmissions.applicantStaffId, staffId))
    .orderBy(desc(applicationSubmissions.submittedAt)).limit(100);
  return rows.map((row) => {
    const snapshot = row.formSnapshot as ApplicationSubmission["formSnapshot"];
    const questions = publicSnapshotFields(snapshot ?? {}).questions;
    const answers = wireAnswers(questions,(row.answers ?? {}) as Record<string, unknown>);
    return {
      submissionId: row.id,
      formId: row.formId,
      formTitle: snapshot?.title ?? "Staff application",
      formVersion: row.formVersion,
      formSource: typeof snapshot?.source === "string" && snapshot.source.trim() ? snapshot.source : "legacy",
      formSourceMetadata: {},
      source: typeof row.source === "string" && row.source.trim() ? row.source.trim() : "legacy",
      sourceMetadata: {},
      submittedAt: row.submittedAt.toISOString(),
      responseCount: countApplicationResponses(answers),
      status: row.status as ApplicationSubmissionStatus,
      isDemo: row.isDemo,
      answers: questions.map((question) => ({ questionId: question.id, prompt: question.prompt, type: question.type, answer: presentApplicationAnswer(question, answers[question.id]) ?? null })),
    };
  });
}

export async function getOwnApplicationPrivacy(staffId: string) {
  const [row] = await getDb().select().from(staffApplicationPrivacy).where(eq(staffApplicationPrivacy.staffId, staffId)).limit(1);
  return { showHistory: row?.showHistory ?? false };
}

export async function setOwnApplicationPrivacy(staffId: string, showHistory: boolean) {
  const db = getDb();
  const now = new Date();
  await db.insert(staffApplicationPrivacy).values({ staffId, showHistory, updatedAt: now })
    .onConflictDoUpdate({ target: staffApplicationPrivacy.staffId, set: { showHistory, updatedAt: now } });
  return { showHistory };
}

function publicSnapshot(form: ApplicationForm): ApplicationSubmission["formSnapshot"] {
  return {
    id: form.id, historyKey: form.historyKey, versionLabel: form.versionLabel,
    title: form.title, description: form.description, questions: form.questions, settings: form.settings,
    source: form.source, sourceMetadata: cloneApplicationSourceMetadata(form.sourceMetadata),
  };
}

const PUBLIC_APPLICATION_LIMIT = 5;
const PUBLIC_APPLICATION_WINDOW_MS = 60 * 60_000;
let lastRateLimitPruneAt = 0;

/** PostgreSQL advisory lock + attempt rows: a true sliding window shared across app instances. */
async function consumePublicApplicationRateLimit(addressHash: string, now = new Date()) {
  const db = getDb();
  if (now.getTime() - lastRateLimitPruneAt >= 10 * 60_000) {
    try {
      await db.delete(publicApplicationRateLimitHits).where(lt(publicApplicationRateLimitHits.expiresAt, now));
      lastRateLimitPruneAt = now.getTime();
    } catch {
      // Pruning is maintenance only; the transactional budget check below remains fail-closed.
      lastRateLimitPruneAt = 0;
    }
  }
  const cutoff = new Date(now.getTime() - PUBLIC_APPLICATION_WINDOW_MS);
  return db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${addressHash}), hashtext('public-application-rate-limit'))`);
    await tx.delete(publicApplicationRateLimitHits).where(and(
      eq(publicApplicationRateLimitHits.addressHash, addressHash),
      lt(publicApplicationRateLimitHits.requestedAt, cutoff),
    ));
    const hits = await tx.select({ requestedAt: publicApplicationRateLimitHits.requestedAt })
      .from(publicApplicationRateLimitHits)
      .where(and(eq(publicApplicationRateLimitHits.addressHash, addressHash), sql`${publicApplicationRateLimitHits.requestedAt} >= ${cutoff}`))
      .orderBy(asc(publicApplicationRateLimitHits.requestedAt)).limit(PUBLIC_APPLICATION_LIMIT);
    if (hits.length >= PUBLIC_APPLICATION_LIMIT) {
      return {
        ok: false as const,
        retryAfterSeconds: Math.max(1, Math.ceil((hits[0]!.requestedAt.getTime() + PUBLIC_APPLICATION_WINDOW_MS - now.getTime()) / 1000)),
        remaining: 0,
      };
    }
    await tx.insert(publicApplicationRateLimitHits).values({
      id: newId(), addressHash, requestedAt: now, expiresAt: new Date(now.getTime() + PUBLIC_APPLICATION_WINDOW_MS),
    });
    return { ok: true as const, retryAfterSeconds: 0, remaining: PUBLIC_APPLICATION_LIMIT - hits.length - 1 };
  });
}

export async function submitPublicApplication(request: Request, raw: Record<string, unknown>) {
  const clientAddress = clientIp(request) || "unknown-public-application-client";
  // A keyed hash resists offline enumeration of the small IPv4 address space if
  // the rate-limit table is exposed; production reuses the required AUTH_SECRET.
  const addressHash = createHmac("sha256", getSecret()).update(`public-application:${clientAddress}`).digest("hex").slice(0, 40);
  const limit = await consumePublicApplicationRateLimit(addressHash);
  if (!limit.ok) throw new AccessError(429, "rate_limited", "Too many attempts. Please try again later.", limit.retryAfterSeconds);

  // Quietly accept the honeypot so a bot receives no confirmation about detection.
  if (typeof raw.companyWebsite === "string" && raw.companyWebsite.trim()) return { message: "Thank you. Your application has been submitted for review." };
  const db = getDb();
  const settings = await ensureSettings();
  const [formRow] = settings.open && settings.activeFormId
    ? await db.select().from(applicationForms).where(and(eq(applicationForms.id, settings.activeFormId), eq(applicationForms.status, "published"), isNull(applicationForms.archivedAt))).limit(1)
    : [];
  if (!settings.open || (settings.opensAt && settings.opensAt.getTime() > Date.now()) || !formRow) throw new AccessError(409, "applications_closed", settings.closedMessage || "Applications are currently closed.");
  const form = mapApplicationForm(formRow);
  const adapted = applicationSourceAdapterRegistry.adaptSubmission("custom_website", raw, form);
  const applicantName = cleanText(adapted.input.applicantName, 120, "Name", true);
  const applicantEmail = cleanText(adapted.input.applicantEmail, 254, "Email", true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(applicantEmail)) throw new AccessError(400, "invalid_input", "Enter a valid email address.");
  if (!adapted.input.answers || typeof adapted.input.answers !== "object" || Array.isArray(adapted.input.answers)) throw new AccessError(400, "invalid_input", "Provide answers for the form.");
  const answers = adapted.input.answers;
  if (Object.keys(answers).length > 50) throw new AccessError(400, "invalid_input", "Too many answers were provided.");
  const errors = validateApplicationAnswers(form.questions, answers);
  if (Object.keys(errors).length) throw new AccessError(400, "invalid_answers", "Check the required fields and try again.");
  const serializedAnswers = JSON.stringify(answers);
  if (serializedAnswers.length > 80_000) throw new AccessError(413, "invalid_input", "The application response is too large.");

  const submissionId = newId();
  const now = new Date();
  const submittedAt = adapted.submittedAt ? new Date(adapted.submittedAt) : now;
  if (Number.isNaN(submittedAt.getTime())) throw new AccessError(400, "invalid_input", "The source submission timestamp is invalid.");
  await db.transaction(async (tx) => {
    // Lock availability and the exact immutable form version first. This makes
    // an active-form switch/archive atomic with acceptance of a public response.
    const [lockedSettings] = await tx.select().from(staffApplicationSettings)
      .where(eq(staffApplicationSettings.id, SETTINGS_ID)).for("update").limit(1);
    if (!lockedSettings?.open || (lockedSettings.opensAt && lockedSettings.opensAt.getTime() > Date.now()) || lockedSettings.activeFormId !== form.id) {
      throw new AccessError(409, "applications_closed", lockedSettings?.closedMessage || "Applications are currently closed.");
    }
    const [lockedFormRow] = await tx.select().from(applicationForms)
      .where(eq(applicationForms.id, form.id)).for("update").limit(1);
    if (!lockedFormRow || lockedFormRow.status !== "published" || lockedFormRow.archivedAt) {
      throw new AccessError(409, "applications_closed", lockedSettings.closedMessage || "Applications are currently closed.");
    }
    const lockedForm = mapApplicationForm(lockedFormRow);
    const lockedErrors = validateApplicationAnswers(lockedForm.questions, answers);
    if (Object.keys(lockedErrors).length) throw new AccessError(409, "form_changed", "The application form changed. Reload it and try again.");

    // Serializes repeat-submission checks for this form + email on PostgreSQL.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${lockedForm.id}), hashtext(${applicantEmail}))`);
    if (!lockedForm.settings.allowMultipleSubmissions) {
      const [duplicate] = await tx.select({ id: applicationSubmissions.id }).from(applicationSubmissions)
        .where(and(eq(applicationSubmissions.formId, lockedForm.id), sql`lower(${applicationSubmissions.applicantEmail}) = ${applicantEmail}`)).limit(1);
      if (duplicate) return;
    }
    await tx.insert(applicationSubmissions).values({
      id: submissionId, formId: lockedForm.id, formVersion: lockedForm.versionLabel, formSnapshot: publicSnapshot(lockedForm),
      applicantName, applicantEmail, answers, source: adapted.source, sourceMetadata: adapted.sourceMetadata,
      status: "new", isDemo: false, submittedAt, updatedAt: now,
    });
    await tx.insert(auditLogs).values({
      id: newId(), actorId: null, actorName: "Public applicant", impersonating: null,
      action: "application.submitted", severity: "info", summary: "Received a public staff application",
      detail: JSON.stringify({ formId: lockedForm.id, formVersion: lockedForm.versionLabel }),
      targetType: "staff_application", targetId: submissionId, targetName: null, ip: null,
    });
    await notifyApplicationManagers(tx, "New staff application received", `A response was submitted for ${lockedForm.title} · v${lockedForm.versionLabel}.`, `/dashboard/tools/applications?submission=${submissionId}`);
  });
  return { message: form.settings.confirmationMessage };
}

export async function authorizeApplicationHistory(auth: Authorization, staffId: string) {
  if (auth.impersonating) throw new AccessError(403, "impersonation_read_only", "Application history is unavailable during impersonation.");
  const self = auth.actor.id === staffId;
  let access: "self" | "consent" | "bypass" = self ? "self" : "consent";
  if (!self) {
    const bypass = auth.permissions.includes("view:staff_applications_bypass");
    if (!auth.permissions.includes("view:staff_profile") || !auth.permissions.includes("view:staff_applications")) throw new AccessError(403, "forbidden", "You do not have access to staff application history.");
    if (bypass) access = "bypass";
    else {
      const privacy = await getOwnApplicationPrivacy(staffId);
      if (!privacy.showHistory) throw new AccessError(403, "privacy_restricted", "This staff member has not enabled application history on their profile.");
    }
  }
  return { access, self };
}

export async function recordApplicationHistoryRead(auth: Authorization, staffId: string, access: "self" | "consent" | "bypass") {
  const action = access === "bypass" ? "application.history_viewed_bypass" : "application.history_viewed";
  const details = access === "bypass" ? "Administrator privacy bypass" : access === "consent" ? "Applicant enabled profile visibility" : "Applicant viewed own history";
  // Reads are audited but never include names, emails or answers in the audit body.
  const { writeAudit } = await import("./auth");
  await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, action, summary: `Viewed staff application history`, targetType: "staff", targetId: staffId, targetName: null, detail: details, impersonating: null });
}
