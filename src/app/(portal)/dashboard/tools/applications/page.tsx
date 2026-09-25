"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Archive, ArrowDown, ArrowUp, Check, ClipboardList, Clock3, DoorClosed, DoorOpen, ExternalLink,
  Eye, FilePlus2, FileText, History, LoaderCircle, MessageSquareText, Pencil, Plus, RotateCcw,
  Search, Send, ShieldCheck, Sparkles, Users, X,
} from "lucide-react";
import { IS_PRODUCTION } from "@/config/app.config";
import { APPLICATION_QUESTION_TYPES, DEFAULT_APPLICATION_FORM_SETTINGS, type ApplicationForm, type ApplicationFormInput, type ApplicationQuestion, type ApplicationQuestionType, type ApplicationSubmission, type ApplicationSubmissionStatus } from "@/lib/applications";
import { applicationSourceLabel } from "@/lib/application-sources";
import { applicationsService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, SectionTitle } from "@/components/ui/card";
import { Field, Input, Switch, Textarea } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/feedback";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tabs } from "@/components/ui/tabs";
import { StaffSelect } from "@/components/domain/staff-select";
import { ApplicationFormRenderer } from "@/components/domain/application-form-renderer";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { cn, formatDate, formatRelative } from "@/lib/utils";

const STATUS_META: Record<ApplicationSubmissionStatus, { label: string; tone: "neutral" | "info" | "accent" | "warning" | "danger" | "success" }> = {
  new: { label: "New", tone: "info" },
  reviewing: { label: "Reviewing", tone: "accent" },
  shortlisted: { label: "Shortlisted", tone: "warning" },
  declined: { label: "Declined", tone: "danger" },
  accepted: { label: "Accepted", tone: "success" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

export default function ApplicationsToolPage() {
  return (
    <RequirePermission permission="view:application_forms">
      <ToolPage title="Staff Applications" description="Manage immutable form versions, publish the public application form, and review protected submissions." icon={ClipboardList}>
        <Applications />
      </ToolPage>
    </RequirePermission>
  );
}

function Applications() {
  const { can, readOnly } = useAuth();
  const canManageAvailability = !readOnly && can("manage:application_availability");
  const canCreateForms = !readOnly && can("create:application_forms");
  const canEditForms = !readOnly && can("edit:application_forms");
  const canPublishForms = !readOnly && can("publish:application_forms");
  const canManageVersions = !readOnly && can("manage:application_versions");
  const canRestoreVersions = !readOnly && can("restore:application_versions");
  const canViewSubmissions = !readOnly && can("view:application_submissions");
  const canManageSubmissions = !readOnly && can("manage:application_submissions");
  const { data, loading, error, reload, setData } = useAsync(() => applicationsService.get(), [], { key: "applications:manager" });
  const [tab, setTab] = useState<"availability" | "forms" | "submissions">("availability");
  const visibleTab = tab === "submissions" && !canViewSubmissions ? "availability" : tab;
  const [editing, setEditing] = useState<ApplicationForm | null>(null);
  const [editingDirty, setEditingDirty] = useState(false);
  const [discardEditingOpen, setDiscardEditingOpen] = useState(false);
  const [preview, setPreview] = useState<ApplicationForm | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [duplicateSource, setDuplicateSource] = useState<ApplicationForm | null>(null);
  const toast = useToast();
  const me = useCurrentUser();
  const { get } = useStaffDirectory();

  const [availabilityDraft, setAvailabilityDraft] = useState<{ settingsUpdatedAt: string; message: string; openDate: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [submissions, setSubmissions] = useState<ApplicationSubmission[]>([]);
  const [submissionsLoading, setSubmissionsLoading] = useState(false);
  const [submissionsError, setSubmissionsError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [selectedSubmission, setSelectedSubmission] = useState<string | null>(null);
  const [transitionConfirm, setTransitionConfirm] = useState<{ form: ApplicationForm; action: "publish" | "archive" | "restore" | "activate" } | null>(null);

  const submissionsRequest = useRef(0);
  const loadSubmissions = useCallback(async (q: string) => {
    if (!canViewSubmissions) return;
    const requestId = ++submissionsRequest.current;
    setSubmissionsLoading(true);
    setSubmissionsError(null);
    try {
      const result = await applicationsService.listSubmissions(q);
      if (requestId === submissionsRequest.current) setSubmissions(result);
    } catch (error) {
      if (requestId === submissionsRequest.current) setSubmissionsError(error instanceof Error ? error.message : "Could not load submissions.");
    } finally {
      if (requestId === submissionsRequest.current) setSubmissionsLoading(false);
    }
  }, [canViewSubmissions]);

  useEffect(() => {
    if (visibleTab !== "submissions" || !canViewSubmissions) return;
    const timer = window.setTimeout(() => void loadSubmissions(query), query ? 220 : 0);
    return () => window.clearTimeout(timer);
  }, [visibleTab, query, loadSubmissions, canViewSubmissions]);

  useEffect(() => {
    if (canViewSubmissions) return;
    // Revoke sensitive UI state as soon as the effective permission disappears.
    submissionsRequest.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSubmissions([]);
    setSubmissionsError(null);
    setSubmissionsLoading(false);
    setSelectedSubmission(null);
  }, [canViewSubmissions]);

  const updateSnapshot = async (operation: () => Promise<Awaited<ReturnType<typeof applicationsService.get>>>, success: string, successDescription?: string) => {
    setBusy(true);
    try {
      const next = await operation();
      setData(next);
      setAvailabilityDraft(null);
      toast.success(success, successDescription);
      return next;
    } catch (error) {
      toast.error("Unable to update applications", error instanceof Error ? error.message : "Please try again.");
      return null;
    } finally { setBusy(false); }
  };

  if (loading) return <SkeletonCard lines={5} />;
  if (error || !data) return <ErrorState onRetry={reload} />;

  const currentAvailabilityDraft = availabilityDraft?.settingsUpdatedAt === data.settings.updatedAt ? availabilityDraft : null;
  const message = currentAvailabilityDraft?.message ?? data.settings.closedMessage;
  const openDate = currentAvailabilityDraft?.openDate ?? toLocalDate(data.settings.opensAt);
  const setMessage = (value: string) => setAvailabilityDraft({ settingsUpdatedAt: data.settings.updatedAt, message: value, openDate });
  const setOpenDate = (value: string) => setAvailabilityDraft({ settingsUpdatedAt: data.settings.updatedAt, message, openDate: value });
  const publishedForms = data.forms.filter((form) => form.status === "published" && !form.archivedAt).sort(byRecent);
  const activeForm = publishedForms.find((form) => form.id === data.settings.activeFormId) ?? null;
  const statusTone = data.settings.open && activeForm ? "success" : "warning";
  const open = data.settings.open && !!activeForm;

  const updateAvailability = (patch: { open?: boolean; activeFormId?: string | null; closedMessage?: string; opensAt?: string | null }) => {
    const success = patch.open === undefined ? "Application settings saved" : patch.open ? "Applications opened" : "Applications closed";
    const description = patch.open === undefined ? undefined : patch.open
      ? "The selected published version is enabled for the public API."
      : "The public API will return the configured closed message.";
    return updateSnapshot(() => applicationsService.set(patch, me.id), success, description);
  };

  const saveMessage = () => void updateAvailability({ closedMessage: message.trim(), opensAt: openDate ? localDateToIso(openDate) : null });
  const changeActive = (formId: string) => void updateAvailability({ activeFormId: formId || null });
  const openEditor = (form: ApplicationForm) => { setEditingDirty(false); setEditing(form); };
  const discardEditor = () => { setDiscardEditingOpen(false); setEditingDirty(false); setEditing(null); };
  const requestCloseEditor = () => {
    if (busy) return;
    if (editingDirty) setDiscardEditingOpen(true);
    else setEditing(null);
  };

  const onTransition = async (form: ApplicationForm, action: "publish" | "archive" | "restore" | "activate") => {
    const label = { publish: "Draft published", archive: "Form archived", restore: "Archived form restored", activate: "Active form changed" }[action];
    const next = await updateSnapshot(() => applicationsService.transitionForm(form.id, action), label);
    if (next && action === "publish") setTab("forms");
    return !!next;
  };

  const createDraft = async (input: ApplicationFormInput) => {
    const next = await updateSnapshot(() => applicationsService.createForm(input), "Draft version created");
    if (next) {
      setCreateOpen(false);
      const form = next.forms.find((candidate) => candidate.versionLabel === input.versionLabel && candidate.status === "draft");
      if (form) openEditor(form);
    }
  };

  const saveDraft = async (form: ApplicationForm, input: ApplicationFormInput) => {
    const next = await updateSnapshot(() => applicationsService.saveForm(form.id, { ...input, updatedAt: form.updatedAt }), "Draft saved");
    if (next) { setEditingDirty(false); setEditing(null); }
  };

  const duplicateDraft = async (source: ApplicationForm, version: string) => {
    const next = await updateSnapshot(() => applicationsService.duplicateForm(source.id, version), `Version ${version} duplicated as a draft`);
    if (next) {
      setDuplicateSource(null);
      const copy = next.forms.find((candidate) => candidate.historyKey === source.historyKey && candidate.versionLabel === version);
      if (copy) openEditor(copy);
    }
  };

  const updateSubmission = async (input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }): Promise<boolean> => {
    try {
      const next = await applicationsService.updateSubmission(input);
      setSubmissions(next);
      toast.success("Submission review updated");
      return true;
    } catch (error) {
      toast.error("Unable to update review", error instanceof Error ? error.message : undefined);
      return false;
    }
  };

  return (
    <div className="space-y-5">
      {!IS_PRODUCTION && <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"><Sparkles className="mt-0.5 h-4 w-4 shrink-0" /><p><strong>Demo workspace.</strong> All sample forms, applicants and responses are fictional. Do not treat them as Pride Haven history.</p></div>}

      <Card padding="sm" className={cn("border", open ? "border-emerald-500/35 bg-emerald-500/5" : "border-amber-500/35 bg-amber-500/5")}>
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl", open ? "bg-emerald-500/15 text-emerald-600" : "bg-amber-500/15 text-amber-600")}>
            {open ? <DoorOpen className="h-6 w-6" /> : <DoorClosed className="h-6 w-6" />}
          </span>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2"><p className="font-display text-lg font-semibold text-fg">Public API submissions are {open ? "enabled" : "disabled"}</p><Badge tone={statusTone}>{open ? `Enabled · ${activeForm?.versionLabel}` : "Closed"}</Badge></div>
            <p className="mt-1 text-sm text-muted">{activeForm ? `${activeForm.title} · version ${activeForm.versionLabel}` : "Publish a form version and select it before enabling public submissions."}</p>
            <p className="mt-1 text-xs text-subtle">Last updated by {get(data.settings.updatedBy)?.displayName ?? "a manager"} · {formatRelative(data.settings.updatedAt)}</p>
          </div>
          {canManageAvailability
            ? <Button variant={open ? "danger" : "primary"} loading={busy} disabled={!open && !activeForm} onClick={() => void updateAvailability({ open: !open })} leftIcon={open ? <DoorClosed className="h-4 w-4" /> : <DoorOpen className="h-4 w-4" />}>
              {open ? "Close applications" : "Open applications"}
            </Button>
            : <Badge tone="neutral">Availability read-only</Badge>}
        </div>
      </Card>

      <Tabs<"availability" | "forms" | "submissions"> value={visibleTab} onChange={setTab} ariaLabel="Staff application management" variant="pills" items={[
        { value: "availability", label: "Availability", icon: DoorOpen },
        { value: "forms", label: "Form versions", icon: FileText, count: data.forms.length },
        ...(canViewSubmissions ? [{ value: "submissions" as const, label: "Submissions", icon: Users }] : []),
      ]} />

      {visibleTab === "availability" && <AvailabilityPanel
        snapshot={data}
        canManage={canManageAvailability}
        forms={publishedForms}
        open={open}
        activeForm={activeForm}
        message={message}
        openDate={openDate}
        busy={busy}
        setMessage={setMessage}
        setOpenDate={setOpenDate}
        onSave={saveMessage}
        onChangeActive={changeActive}
        onPreview={() => activeForm && setPreview(activeForm)}
      />}

      {visibleTab === "forms" && <FormsPanel
        forms={data.forms}
        activeFormId={data.settings.activeFormId}
        busy={busy}
        canCreate={canCreateForms}
        canEdit={canEditForms}
        canPublish={canPublishForms}
        canDuplicate={canManageVersions}
        canRestore={canRestoreVersions}
        canManageAvailability={canManageAvailability}
        onCreate={() => setCreateOpen(true)}
        onEdit={openEditor}
        onPreview={setPreview}
        onDuplicate={setDuplicateSource}
        onTransition={(form, action) => setTransitionConfirm({ form, action })}
      />}

      {visibleTab === "submissions" && canViewSubmissions && <SubmissionsPanel
        submissions={submissions}
        loading={submissionsLoading}
        error={submissionsError}
        canManage={canManageSubmissions}
        query={query}
        selectedId={selectedSubmission}
        onQuery={setQuery}
        onSelect={setSelectedSubmission}
        onRetry={() => void loadSubmissions(query)}
        onUpdate={updateSubmission}
      />}

      {visibleTab === "availability" && <StatusHistory events={data.statusHistory} forms={data.forms} getName={(id) => id === "DEMO-SYSTEM" ? "Demo system" : get(id)?.displayName ?? "Manager"} />}

      <Modal open={createOpen && canCreateForms} closeDisabled={busy} onClose={() => setCreateOpen(false)} title="Create a form version" description="Version labels are assigned manually and remain attached to historical submissions." size="md">
        <CreateDraftForm busy={busy} onCancel={() => setCreateOpen(false)} onCreate={(input) => void createDraft(input)} />
      </Modal>
      <Modal open={!!editing && canEditForms} closeDisabled={busy} onClose={requestCloseEditor} title={editing ? `Edit draft · ${editing.versionLabel}` : "Edit form draft"} description="Draft changes stay unpublished until an authorized manager publishes this version." size="xl">
        {editing && <ApplicationFormBuilder key={editing.id} form={editing} busy={busy} onCancel={requestCloseEditor} onDirtyChange={setEditingDirty} onPreview={setPreview} onSave={(input) => void saveDraft(editing, input)} />}
      </Modal>
      <ConfirmDialog open={!!transitionConfirm} onClose={() => setTransitionConfirm(null)} loading={busy}
        title={`${transitionConfirm?.action === "restore" ? "Restore" : transitionConfirm?.action === "archive" ? "Archive" : transitionConfirm?.action === "activate" ? "Activate" : "Publish"} version ${transitionConfirm?.form.versionLabel ?? ""}?`}
        description={transitionConfirm?.action === "restore" ? "The historical form version is restored without changing its content." : transitionConfirm?.action === "archive" ? "This version will no longer be available as an active public form." : transitionConfirm?.action === "publish" ? "A published form version is immutable. Verify its preview before continuing." : "The selected published version becomes active for new applications."}
        confirmLabel={transitionConfirm?.action === "restore" ? "Restore version" : transitionConfirm?.action === "archive" ? "Archive version" : transitionConfirm?.action === "activate" ? "Activate version" : "Publish version"}
        variant={transitionConfirm?.action === "archive" ? "warning" : "info"}
        onConfirm={async () => { if (transitionConfirm && await onTransition(transitionConfirm.form, transitionConfirm.action)) setTransitionConfirm(null); }} />
      <ConfirmDialog open={discardEditingOpen} onClose={() => setDiscardEditingOpen(false)} variant="warning" confirmLabel="Discard changes" title="Discard unsaved form changes?" description="The saved draft will remain unchanged. Your current edits will be lost." onConfirm={discardEditor} />
      <Modal open={!!preview} onClose={() => setPreview(null)} title={preview ? `Preview · ${preview.title}` : "Application preview"} description={preview ? `Version ${preview.versionLabel} · preview only` : undefined} size="lg">
        {preview && <ApplicationFormRenderer key={preview.id} form={preview} submitLabel="Preview only" onSubmit={() => toast.info("Preview only", "This preview does not submit or store a response.")} />}
      </Modal>
      <Modal open={!!duplicateSource && canManageVersions} closeDisabled={busy} onClose={() => setDuplicateSource(null)} title="Duplicate form version" description="The source version remains unchanged. A new immutable version label is required when you publish." size="sm">
        {duplicateSource && <DuplicateFormDialog busy={busy} source={duplicateSource} onCancel={() => setDuplicateSource(null)} onDuplicate={(version) => void duplicateDraft(duplicateSource, version)} />}
      </Modal>
    </div>
  );
}

function AvailabilityPanel({ snapshot, forms, open, activeForm, message, openDate, busy, canManage, setMessage, setOpenDate, onSave, onChangeActive, onPreview }: {
  snapshot: Awaited<ReturnType<typeof applicationsService.get>>;
  canManage: boolean;
  forms: ApplicationForm[];
  open: boolean;
  activeForm: ApplicationForm | null;
  message: string;
  openDate: string;
  busy: boolean;
  setMessage(value: string): void;
  setOpenDate(value: string): void;
  onSave(): void;
  onChangeActive(id: string): void;
  onPreview(): void;
}) {
  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.2fr)_minmax(300px,0.8fr)]">
      <Card>
        <CardHeader title="Public form settings" description="The public endpoint reads the selected active published version from the backend." icon={ShieldCheck} />
        <div className="space-y-5">
          {!canManage && <p className="rounded-lg border border-border bg-surface-2/40 px-3 py-2 text-xs text-muted" role="status">You can review these settings, but changing public availability requires a separate permission.</p>}
          <Field label="Active published version" htmlFor="applications-active-form" hint="Only published versions can be selected.">
            <SelectMenu
              id="applications-active-form"
              value={snapshot.settings.activeFormId ?? ""}
              onChange={onChangeActive}
              ariaLabel="Active published version"
              placeholder="No published versions"
              options={forms.map((form) => ({ value: form.id, label: `${form.title} · ${form.versionLabel}` }))}
              disabled={!forms.length || !canManage}
            />
          </Field>
          <Field label="Closed message" htmlFor="application-closed-message" hint="Shown by the public API when submissions are disabled.">
            <Textarea id="application-closed-message" rows={4} maxLength={1000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Applications are currently closed." disabled={!canManage} />
          </Field>
          <Field label="Reopening date (optional)" htmlFor="application-opens-at" hint="Displayed as a date on the public application page.">
            <Input id="application-opens-at" type="date" value={openDate} onChange={(event) => setOpenDate(event.target.value)} disabled={!canManage} />
          </Field>
          <div className="flex flex-wrap justify-end gap-2">
            {activeForm && <Button variant="secondary" leftIcon={<Eye className="h-4 w-4" />} onClick={onPreview}>Preview active form</Button>}
            {canManage && <Button loading={busy} onClick={onSave}>Save settings</Button>}
          </div>
        </div>
      </Card>
      <Card>
        <CardHeader title="External application site" description="This portal manages the API state; the separate Pride Haven website owns the applicant experience." icon={ExternalLink} />
        <div className="rounded-2xl border border-border bg-surface-2/60 p-5 text-center">
          {open && activeForm ? <>
            <Badge tone="success" className="mb-3">API submissions enabled</Badge>
            <p className="font-display text-lg font-semibold text-fg">{activeForm.title}</p>
            <p className="mt-1 text-sm text-muted">Version {activeForm.versionLabel} · {activeForm.questions.length} questions</p>
            <p className="mt-4 rounded-xl border border-border bg-surface px-3.5 py-3 text-left text-xs leading-5 text-muted">The public API at <code className="rounded bg-surface-2 px-1">/api/public/applications</code> exposes this published form and accepts website submissions. Applicant pages are not hosted in the staff portal.</p>
          </> : <>
            <Badge tone="warning" className="mb-3">Applications closed</Badge>
            <p className="text-sm leading-6 text-fg">{message || "Staff applications are currently closed."}</p>
            {openDate && <p className="mt-2 text-xs text-muted">Reopening {formatDate(localDateToIso(openDate), "long")}</p>}
          </>}
        </div>
        <p className="mt-3 text-xs leading-5 text-muted">Applicants use the separate <code className="rounded bg-surface-2 px-1">pridehaven.xyz</code> website. Its deployment and integration with <code className="rounded bg-surface-2 px-1">/api/public/applications</code> are outside this staff-only portal.</p>
      </Card>
    </div>
  );
}

function FormsPanel({ forms, activeFormId, busy, canCreate, canEdit, canPublish, canDuplicate, canRestore, canManageAvailability, onCreate, onEdit, onPreview, onDuplicate, onTransition }: {
  forms: ApplicationForm[];
  activeFormId: string | null;
  busy: boolean;
  canCreate: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDuplicate: boolean;
  canRestore: boolean;
  canManageAvailability: boolean;
  onCreate(): void;
  onEdit(form: ApplicationForm): void;
  onPreview(form: ApplicationForm): void;
  onDuplicate(form: ApplicationForm): void;
  onTransition(form: ApplicationForm, action: "publish" | "archive" | "restore" | "activate"): void;
}) {
  const groups = useMemo(() => {
    const result = new Map<string, ApplicationForm[]>();
    for (const form of forms.slice().sort(byRecent)) result.set(form.historyKey, [...(result.get(form.historyKey) ?? []), form]);
    return [...result.entries()];
  }, [forms]);
  return (
    <div className="space-y-5">
      <Card padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="text-base font-semibold text-fg">Form version history</h2><p className="mt-1 text-sm text-muted">Published versions are immutable. Duplicate one to create a new manual version for editing.</p></div>
        {canCreate && <Button onClick={onCreate} leftIcon={<FilePlus2 className="h-4 w-4" />}>Create draft</Button>}
      </Card>
      {!groups.length ? <Card><div className="py-8 text-center"><FileText className="mx-auto h-8 w-8 text-subtle" /><p className="mt-2 font-medium text-fg">No form versions yet</p><p className="mt-1 text-sm text-muted">There are no form versions available to review.</p></div></Card> : groups.map(([historyKey, versions]) => {
        const sources = [...new Set(versions.map((form) => applicationSourceLabel(form.source)))];
        return <Card key={historyKey}>
          <CardHeader title={versions[0]?.title ?? "Untitled form"} description={`${versions.length} ${versions.length === 1 ? "version" : "versions"} · source ${sources.join(", ")} · history ${historyKey}`} icon={History} />
          <div className="space-y-3">
            {versions.map((form) => <FormVersionRow
              key={form.id}
              form={form}
              active={form.id === activeFormId}
              busy={busy}
              canEdit={canEdit}
              canPublish={canPublish}
              canDuplicate={canDuplicate}
              canRestore={canRestore}
              canManageAvailability={canManageAvailability}
              onEdit={onEdit}
              onPreview={onPreview}
              onDuplicate={onDuplicate}
              onTransition={onTransition}
            />)}
          </div>
        </Card>;
      })}
    </div>
  );
}

function FormVersionRow({ form, active, busy, canEdit, canPublish, canDuplicate, canRestore, canManageAvailability, onEdit, onPreview, onDuplicate, onTransition }: {
  form: ApplicationForm;
  active: boolean;
  busy: boolean;
  canEdit: boolean;
  canPublish: boolean;
  canDuplicate: boolean;
  canRestore: boolean;
  canManageAvailability: boolean;
  onEdit(form: ApplicationForm): void;
  onPreview(form: ApplicationForm): void;
  onDuplicate(form: ApplicationForm): void;
  onTransition(form: ApplicationForm, action: "publish" | "archive" | "restore" | "activate"): void;
}) {
  const tone = form.status === "published" ? "success" : form.status === "draft" ? "warning" : "neutral";
  const canArchive = canEdit && (!active || canManageAvailability);
  return (
    <div className="rounded-xl border border-border bg-surface-2/50 p-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><span className="font-semibold text-fg">Version {form.versionLabel}</span><Badge tone={tone}>{form.status}</Badge>{active && <Badge tone="info" size="sm">Active for new submissions</Badge>}{form.isDemo && <Badge tone="warning" size="sm">Synthetic demo</Badge>}</div>
          <p className="mt-1 text-sm text-muted">{form.title} · {form.questions.length} questions · updated {formatRelative(form.updatedAt)}</p>
          <p className="mt-1 line-clamp-2 text-xs text-subtle">{form.description || "No description."}</p>
          <p className="mt-1 text-xs text-subtle">Source: {applicationSourceLabel(form.source)}{sourceMetadataText(form.sourceMetadata, "sourceVersion") ? ` · source version ${sourceMetadataText(form.sourceMetadata, "sourceVersion")}` : ""}{sourceMetadataText(form.sourceMetadata, "sourceId") ? ` · source ID ${sourceMetadataText(form.sourceMetadata, "sourceId")}` : ""}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="ghost" size="sm" onClick={() => onPreview(form)} leftIcon={<Eye className="h-3.5 w-3.5" />}>Preview</Button>
          {form.status === "draft" && <>
            {canEdit && <Button variant="secondary" size="sm" onClick={() => onEdit(form)} leftIcon={<Pencil className="h-3.5 w-3.5" />}>Edit draft</Button>}
            {canPublish && <Button variant="primary" size="sm" loading={busy} onClick={() => onTransition(form, "publish")} leftIcon={<Send className="h-3.5 w-3.5" />}>Publish</Button>}
          </>}
          {form.status === "published" && <>
            {canDuplicate && <Button variant="secondary" size="sm" onClick={() => onDuplicate(form)} leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}>Duplicate</Button>}
            {canManageAvailability && !active && <Button variant="ghost" size="sm" loading={busy} onClick={() => onTransition(form, "activate")}>Make active</Button>}
            {canArchive && <Button variant="ghost" size="sm" loading={busy} onClick={() => onTransition(form, "archive")} leftIcon={<Archive className="h-3.5 w-3.5" />}>Archive</Button>}
          </>}
          {form.status === "archived" && <>
            {canDuplicate && <Button variant="secondary" size="sm" onClick={() => onDuplicate(form)} leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}>Duplicate</Button>}
            {canRestore && <Button variant="secondary" size="sm" loading={busy} onClick={() => onTransition(form, "restore")} leftIcon={<RotateCcw className="h-3.5 w-3.5" />}>Restore</Button>}
          </>}
        </div>
      </div>
      {form.publishedAt && <p className="mt-3 border-t border-border pt-2 text-[11px] text-subtle">First published {formatDate(form.publishedAt, "long")}{form.archivedAt ? ` · archived ${formatDate(form.archivedAt, "long")}` : ""}</p>}
    </div>
  );
}

function CreateDraftForm({ busy, onCancel, onCreate }: { busy: boolean; onCancel(): void; onCreate(input: ApplicationFormInput): void }) {
  const [version, setVersion] = useState("1.0");
  const [title, setTitle] = useState("Staff Application");
  const [description, setDescription] = useState("");
  const [error, setError] = useState("");
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!version.trim() || !title.trim()) { setError("Enter both a manual version label and form title."); return; } setError(""); onCreate({ versionLabel: version.trim(), title: title.trim(), description, questions: [], settings: { ...DEFAULT_APPLICATION_FORM_SETTINGS }, }); }}>
      <Field label="Manual version label" htmlFor="new-app-version" hint="For example: 1.0, spring-recruitment, or revision-b."><Input id="new-app-version" value={version} maxLength={32} onChange={(event) => setVersion(event.target.value)} required /></Field>
      <Field label="Form title" htmlFor="new-app-title"><Input id="new-app-title" value={title} maxLength={140} onChange={(event) => setTitle(event.target.value)} required /></Field>
      <Field label="Description" htmlFor="new-app-description"><Textarea id="new-app-description" rows={3} value={description} maxLength={1000} onChange={(event) => setDescription(event.target.value)} /></Field>
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      <div className="flex justify-end gap-2 border-t border-border pt-4"><Button variant="ghost" type="button" onClick={onCancel}>Cancel</Button><Button type="submit" loading={busy} leftIcon={<Plus className="h-4 w-4" />}>Create draft</Button></div>
    </form>
  );
}

function DuplicateFormDialog({ source, busy, onCancel, onDuplicate }: { source: ApplicationForm; busy: boolean; onCancel(): void; onDuplicate(version: string): void }) {
  const [version, setVersion] = useState("");
  const [error, setError] = useState("");
  return <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); if (!version.trim()) { setError("Enter a new manual version label."); return; } setError(""); onDuplicate(version.trim()); }}>
    <p className="text-sm leading-6 text-muted">Create a draft from <strong className="text-fg">{source.title} · {source.versionLabel}</strong>. Its question IDs and prior snapshots are retained; future edits are isolated to the new draft.</p>
    <Field label="New version label" htmlFor="duplicate-app-version"><Input id="duplicate-app-version" value={version} maxLength={32} onChange={(event) => setVersion(event.target.value)} placeholder="e.g. 2.0" autoFocus required /></Field>
    {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    <div className="flex justify-end gap-2 border-t border-border pt-4"><Button variant="ghost" type="button" onClick={onCancel}>Cancel</Button><Button type="submit" loading={busy}>Duplicate as draft</Button></div>
  </form>;
}

function ApplicationFormBuilder({ form, busy, onSave, onCancel, onPreview, onDirtyChange }: { form: ApplicationForm; busy: boolean; onSave(input: ApplicationFormInput): void; onCancel(): void; onPreview(form: ApplicationForm): void; onDirtyChange(dirty: boolean): void }) {
  const [versionLabel, setVersionLabel] = useState(form.versionLabel);
  const [title, setTitle] = useState(form.title);
  const [description, setDescription] = useState(form.description);
  const [questions, setQuestions] = useState(form.questions.map((question) => ({ ...question, options: question.options.map((option) => ({ ...option })) })));
  const [settings, setSettings] = useState({ ...form.settings });
  const [error, setError] = useState("");
  const isDirty = JSON.stringify({ versionLabel, title, description, questions, settings }) !== JSON.stringify({ versionLabel: form.versionLabel, title: form.title, description: form.description, questions: form.questions, settings: form.settings });

  useEffect(() => { onDirtyChange(isDirty); }, [isDirty, onDirtyChange]);
  useEffect(() => {
    if (!isDirty) return;
    const warnBeforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [isDirty]);

  const updateQuestion = (index: number, patch: Partial<ApplicationQuestion>) => setQuestions((all) => all.map((question, i) => i === index ? { ...question, ...patch } : question));
  const moveQuestion = (index: number, shift: number) => setQuestions((all) => { const next = [...all]; const target = index + shift; if (target < 0 || target >= next.length) return all; [next[index], next[target]] = [next[target]!, next[index]!]; return next; });
  const duplicateQuestion = (index: number) => setQuestions((all) => {
    if (all.length >= 50) return all;
    const original = all[index];
    if (!original) return all;
    const copy = { ...original, id: `q-${randomId()}`, options: original.options.map((option) => ({ ...option, id: `option-${randomId()}` })) };
    return [...all.slice(0, index + 1), copy, ...all.slice(index + 1)];
  });
  const addQuestion = () => setQuestions((all) => [...all, { id: `q-${randomId()}`, type: "short_text", prompt: "New question", helpText: "", required: true, options: [] }]);
  const save = () => {
    if (!versionLabel.trim() || !title.trim()) { setError("Version label and title are required."); return; }
    if (questions.length > 50) { setError("A form can contain no more than 50 questions."); return; }
    if (questions.some((question) => !question.prompt.trim())) { setError("Every question needs a prompt."); return; }
    if (questions.some((question) => ["single_choice", "select", "multiple_choice"].includes(question.type) && question.options.length < 2)) { setError("Choice questions need at least two options."); return; }
    setError("");
    onSave({ versionLabel: versionLabel.trim(), title: title.trim(), description, questions, settings, updatedAt: form.updatedAt });
  };
  const previewDraft = () => onPreview({
    ...form,
    versionLabel,
    title,
    description,
    questions: questions.map((question) => ({ ...question, options: question.options.map((option) => ({ ...option })) })),
    settings: { ...settings },
  });

  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Manual version label" htmlFor="builder-version"><Input id="builder-version" value={versionLabel} maxLength={32} onChange={(event) => setVersionLabel(event.target.value)} /></Field>
        <Field label="Form title" htmlFor="builder-title"><Input id="builder-title" value={title} maxLength={140} onChange={(event) => setTitle(event.target.value)} /></Field>
      </div>
      <Field label="Description" htmlFor="builder-description"><Textarea id="builder-description" rows={2} value={description} maxLength={1000} onChange={(event) => setDescription(event.target.value)} /></Field>
      <Field label="Introduction message" htmlFor="builder-intro" hint="Displayed before the applicant details and questions."><Textarea id="builder-intro" rows={3} value={settings.introMessage} maxLength={2000} onChange={(event) => setSettings((value) => ({ ...value, introMessage: event.target.value }))} /></Field>
      <Field label="Confirmation message" htmlFor="builder-confirmation"><Textarea id="builder-confirmation" rows={2} value={settings.confirmationMessage} maxLength={1000} onChange={(event) => setSettings((value) => ({ ...value, confirmationMessage: event.target.value }))} /></Field>
      <Switch checked={settings.allowMultipleSubmissions} onChange={(value) => setSettings((previous) => ({ ...previous, allowMultipleSubmissions: value }))} label="Allow multiple submissions per email" description="When disabled, a repeat submission for this exact version receives a generic acknowledgement and is not stored again." />

      <div>
        <SectionTitle action={<div className="flex items-center gap-2">{isDirty && <Badge tone="warning">Unsaved changes</Badge>}<Badge tone="neutral">{questions.length} / 50</Badge></div>}>Questions</SectionTitle>
        <div className="space-y-3">
          {questions.map((question, index) => <QuestionEditor key={question.id} question={question} index={index} total={questions.length} onChange={(patch) => updateQuestion(index, patch)} onMove={(shift) => moveQuestion(index, shift)} onDuplicate={() => duplicateQuestion(index)} onRemove={() => setQuestions((all) => all.filter((_, i) => i !== index))} />)}
        </div>
        <Button variant="secondary" className="mt-3 w-full" onClick={addQuestion} disabled={questions.length >= 50} leftIcon={<Plus className="h-4 w-4" />}>Add question</Button>
      </div>

      {!questions.length && <div className="rounded-xl border border-dashed border-border-strong bg-surface-2/50 px-4 py-5 text-center text-sm text-muted">Add at least one question before publishing this form.</div>}
      {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      <div className="sticky bottom-0 -mx-5 flex flex-wrap justify-end gap-2 border-t border-border bg-surface/95 px-5 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
        <Button variant="secondary" onClick={previewDraft} leftIcon={<Eye className="h-4 w-4" />}>Preview changes</Button>
        <Button loading={busy} onClick={save} leftIcon={<Check className="h-4 w-4" />}>Save draft</Button>
      </div>
    </div>
  );
}

function QuestionEditor({ question, index, total, onChange, onMove, onDuplicate, onRemove }: {
  question: ApplicationQuestion;
  index: number;
  total: number;
  onChange(patch: Partial<ApplicationQuestion>): void;
  onMove(shift: number): void;
  onDuplicate(): void;
  onRemove(): void;
}) {
  const choice = question.type === "single_choice" || question.type === "select" || question.type === "multiple_choice";
  const changeType = (type: ApplicationQuestionType) => onChange({
    type,
    options: type === "single_choice" || type === "select" || type === "multiple_choice"
      ? question.options.length >= 2 ? question.options : [{ id: `option-${randomId()}`, label: "Option 1" }, { id: `option-${randomId()}`, label: "Option 2" }]
      : [],
  });
  const updateOption = (optionId: string, patch: Partial<ApplicationQuestion["options"][number]>) => onChange({ options: question.options.map((option) => option.id === optionId ? { ...option, ...patch } : option) });
  const moveOption = (optionIndex: number, shift: number) => {
    const target = optionIndex + shift;
    if (target < 0 || target >= question.options.length) return;
    const options = [...question.options];
    [options[optionIndex], options[target]] = [options[target]!, options[optionIndex]!];
    onChange({ options });
  };
  return (
    <div className="rounded-2xl border border-border bg-surface-2/40 p-4">
      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/10 text-xs font-semibold text-accent">{index + 1}</span><span className="text-sm font-semibold text-fg">Question</span></div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon" aria-label={`Move question ${index + 1} up`} disabled={index === 0} onClick={() => onMove(-1)}><ArrowUp className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={`Move question ${index + 1} down`} disabled={index >= total - 1} onClick={() => onMove(1)}><ArrowDown className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={`Duplicate question ${index + 1}`} disabled={total >= 50} onClick={onDuplicate}><FilePlus2 className="h-4 w-4" /></Button>
          <Button variant="ghost" size="icon" aria-label={`Remove question ${index + 1}`} onClick={onRemove}><X className="h-4 w-4 text-danger" /></Button>
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <Field label="Prompt" htmlFor={`question-prompt-${question.id}`}><Input id={`question-prompt-${question.id}`} value={question.prompt} maxLength={500} onChange={(event) => onChange({ prompt: event.target.value })} /></Field>
        <Field label="Response type" htmlFor={`question-type-${question.id}`}><SelectMenu id={`question-type-${question.id}`} value={question.type} onChange={changeType} ariaLabel="Response type" options={APPLICATION_QUESTION_TYPES.map((type) => ({ value: type.value, label: type.label }))} /></Field>
      </div>
      <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <Field label="Help text (optional)" htmlFor={`question-help-${question.id}`}><Input id={`question-help-${question.id}`} value={question.helpText} maxLength={500} onChange={(event) => onChange({ helpText: event.target.value })} /></Field>
        <Switch checked={question.required} onChange={(required) => onChange({ required })} label="Required" />
      </div>
      {(question.type === "short_text" || question.type === "long_text" || question.type === "select") && <Field className="mt-3" label="Placeholder (optional)" htmlFor={`question-placeholder-${question.id}`}><Input id={`question-placeholder-${question.id}`} value={question.placeholder ?? ""} maxLength={200} placeholder={question.type === "select" ? "Choose an option" : "Shown inside the answer field"} onChange={(event) => onChange({ placeholder: event.target.value })} /></Field>}
      {(question.type === "short_text" || question.type === "long_text") && <div className="mt-3 grid grid-cols-2 gap-3"><Field label="Minimum characters" htmlFor={`question-minlen-${question.id}`}><Input id={`question-minlen-${question.id}`} type="number" min={0} max={12000} value={question.minLength ?? ""} onChange={(event) => onChange({ minLength: event.target.value ? Number(event.target.value) : undefined })} /></Field><Field label="Maximum characters" htmlFor={`question-maxlen-${question.id}`}><Input id={`question-maxlen-${question.id}`} type="number" min={1} max={12000} value={question.maxLength ?? 12000} onChange={(event) => onChange({ maxLength: event.target.value ? Number(event.target.value) : undefined })} /></Field></div>}
      {question.type === "number" && <div className="mt-3 grid grid-cols-2 gap-3"><Field label="Minimum" htmlFor={`question-min-${question.id}`}><Input id={`question-min-${question.id}`} type="number" value={question.min ?? ""} onChange={(event) => onChange({ min: event.target.value ? Number(event.target.value) : undefined })} /></Field><Field label="Maximum" htmlFor={`question-max-${question.id}`}><Input id={`question-max-${question.id}`} type="number" value={question.max ?? ""} onChange={(event) => onChange({ max: event.target.value ? Number(event.target.value) : undefined })} /></Field></div>}
      {question.type === "multiple_choice" && <div className="mt-3 grid grid-cols-2 gap-3"><Field label="Minimum selections" htmlFor={`question-min-sel-${question.id}`}><Input id={`question-min-sel-${question.id}`} type="number" min={0} max={question.options.length} value={question.minSelections ?? ""} onChange={(event) => onChange({ minSelections: event.target.value ? Number(event.target.value) : undefined })} /></Field><Field label="Maximum selections" htmlFor={`question-max-sel-${question.id}`}><Input id={`question-max-sel-${question.id}`} type="number" min={1} max={question.options.length} value={question.maxSelections ?? ""} onChange={(event) => onChange({ maxSelections: event.target.value ? Number(event.target.value) : undefined })} /></Field></div>}
      {choice && <div className="mt-4 space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between gap-3"><p className="text-xs font-semibold uppercase tracking-wider text-subtle">Options · at least 2 required</p><Button variant="ghost" size="sm" disabled={question.options.length >= 20} onClick={() => onChange({ options: [...question.options, { id: `option-${randomId()}`, label: `Option ${question.options.length + 1}` }] })}><Plus className="mr-1 h-3.5 w-3.5" />Add option</Button></div>
        {question.options.map((option, optionIndex) => <div key={option.id} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
          <Input aria-label={`Option ${optionIndex + 1} label`} value={option.label} maxLength={200} onChange={(event) => updateOption(option.id, { label: event.target.value })} />
          <Input aria-label={`Option ${optionIndex + 1} description (optional)`} value={option.description ?? ""} maxLength={500} placeholder="Optional description" onChange={(event) => updateOption(option.id, { description: event.target.value })} />
          <div className="flex items-center justify-end gap-1">
            <Button variant="ghost" size="icon" aria-label={`Move option ${optionIndex + 1} up`} disabled={optionIndex === 0} onClick={() => moveOption(optionIndex, -1)}><ArrowUp className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Move option ${optionIndex + 1} down`} disabled={optionIndex >= question.options.length - 1} onClick={() => moveOption(optionIndex, 1)}><ArrowDown className="h-4 w-4" /></Button>
            <Button variant="ghost" size="icon" aria-label={`Remove option ${optionIndex + 1}`} disabled={question.options.length <= 2} onClick={() => onChange({ options: question.options.filter((candidate) => candidate.id !== option.id) })}><X className="h-4 w-4 text-danger" /></Button>
          </div>
        </div>)}
      </div>}
    </div>
  );
}

function SubmissionsPanel({ submissions, loading, error, query, selectedId, canManage, onQuery, onSelect, onRetry, onUpdate }: {
  submissions: ApplicationSubmission[];
  loading: boolean;
  error: string | null;
  canManage: boolean;
  query: string;
  selectedId: string | null;
  onQuery(value: string): void;
  onSelect(id: string | null): void;
  onRetry(): void;
  onUpdate(input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }): Promise<boolean>;
}) {
  return (
    <div className="space-y-4">
      {!IS_PRODUCTION && <div className="rounded-xl border border-amber-500/30 bg-amber-500/8 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"><strong>Synthetic sample responses.</strong> These fictional applicants are for workflow testing only.</div>}
      <Card padding="sm" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div><h2 className="font-semibold text-fg">Application submissions</h2><p className="mt-1 text-sm text-muted">These applicant responses are visible to holders of the submissions-view permission. Review changes require a separate permission.</p></div>
        <div className="w-full sm:max-w-xs"><Input leftIcon={<Search className="h-4 w-4" />} type="search" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="Search names or versions" aria-label="Search applications" /></div>
      </Card>
      {loading && !submissions.length ? <SkeletonCard lines={5} /> : error ? <Card><ErrorState onRetry={onRetry} title="Could not load submissions" description={error} /></Card> : !submissions.length ? <Card><div className="py-8 text-center"><MessageSquareText className="mx-auto h-8 w-8 text-subtle" /><p className="mt-2 font-medium text-fg">No matching submissions</p><p className="mt-1 text-sm text-muted">Submitted responses will appear here for authorized reviewers.</p></div></Card> : <div className="space-y-3">
        {submissions.map((submission) => <SubmissionCard key={submission.id} submission={submission} expanded={selectedId === submission.id} onToggle={() => onSelect(selectedId === submission.id ? null : submission.id)} onUpdate={onUpdate} canManage={canManage} />)}
      </div>}
      {loading && !!submissions.length && <p className="flex items-center justify-center gap-2 py-2 text-xs text-muted"><LoaderCircle className="h-3.5 w-3.5 animate-spin" />Refreshing submissions</p>}
    </div>
  );
}

function SubmissionCard({ submission, expanded, onToggle, onUpdate, canManage }: { submission: ApplicationSubmission; expanded: boolean; onToggle(): void; onUpdate(input: { id: string; status?: ApplicationSubmissionStatus; applicantStaffId?: string | null }): Promise<boolean>; canManage: boolean }) {
  const [statusOverride, setStatusOverride] = useState<ApplicationSubmissionStatus | null>(null);
  const [staffIdOverride, setStaffIdOverride] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Failures from this modal stay in this modal, next to the Save button.
  const [saveError, setSaveError] = useState<string | null>(null);
  const status = statusOverride ?? submission.status;
  const staffId = staffIdOverride ?? submission.applicantStaffId ?? "";
  const save = async () => {
    setSaving(true);
    setSaveError(null);
    const saved = await onUpdate({ id: submission.id, status, applicantStaffId: staffId || null });
    if (saved) {
      setStatusOverride(null);
      setStaffIdOverride(null);
    } else {
      setSaveError("The review could not be saved. Check your permission for review changes and try again.");
    }
    setSaving(false);
  };
  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between sm:p-5">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-semibold text-fg">{submission.applicantName}</h3><Badge tone={STATUS_META[submission.status].tone}>{STATUS_META[submission.status].label}</Badge><Badge tone="neutral" size="sm">{applicationSourceLabel(submission.source)}</Badge>{submission.isDemo && <Badge tone="warning" size="sm">Synthetic demo</Badge>}</div>
          <p className="mt-1 break-all text-sm text-muted">{submission.applicantEmail}</p>
          <p className="mt-1 text-xs text-subtle">{submission.formSnapshot.title} · version {submission.formVersion} · form source {applicationSourceLabel(submission.formSnapshot.source)}{sourceMetadataText(submission.formSnapshot.sourceMetadata, "sourceVersion") ? ` · original form version ${sourceMetadataText(submission.formSnapshot.sourceMetadata, "sourceVersion")}` : ""} · submitted {formatDate(submission.submittedAt, "long")} · {Object.keys(submission.answers ?? {}).length} responses</p>
        </div>
        <Button variant="secondary" size="sm" onClick={onToggle} aria-haspopup="dialog" leftIcon={<Eye className="h-4 w-4" />}>Review answers</Button>
      </div>
      <Modal open={expanded} onClose={onToggle} closeDisabled={saving} error={saveError} title={`Application review · ${submission.applicantName}`} description={`${submission.formSnapshot.title} · version ${submission.formVersion}`} size="xl" bodyClassName="!p-4 sm:!p-6">
        <div>
        <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,0.65fr)]">
          <div className="space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-subtle">Immutable answer snapshot · form version {submission.formVersion}</h4>
            {(sourceMetadataText(submission.sourceMetadata, "sourceId") || sourceMetadataText(submission.sourceMetadata, "sourceUrl") || sourceMetadataText(submission.sourceMetadata, "importedAt")) && <p className="rounded-lg border border-border bg-surface px-3 py-2 text-xs leading-5 text-muted">Original source record{sourceMetadataText(submission.sourceMetadata, "sourceId") ? ` ${sourceMetadataText(submission.sourceMetadata, "sourceId")}` : ""}{sourceMetadataText(submission.sourceMetadata, "sourceUrl") ? ` · ${sourceMetadataText(submission.sourceMetadata, "sourceUrl")}` : ""}{sourceMetadataText(submission.sourceMetadata, "importedAt") ? ` · imported ${formatDate(sourceMetadataText(submission.sourceMetadata, "importedAt")!, "long")}` : ""}</p>}
            {submission.formSnapshot.questions.map((question) => <div key={question.id} className="rounded-xl border border-border bg-surface p-3"><p className="text-xs font-medium text-muted">{question.prompt}</p><p className="mt-1 whitespace-pre-wrap break-words text-sm leading-6 text-fg">{displayAnswer(question, submission.answers[question.id])}</p></div>)}
          </div>
          <div className="space-y-4 rounded-xl border border-border bg-surface p-4">
            <h4 className="font-semibold text-fg">Review & profile link</h4>
            {canManage ? <>
              <Field label="Review status"><SelectMenu<ApplicationSubmissionStatus> value={status} onChange={(nextStatus) => setStatusOverride(nextStatus)} ariaLabel="Review status" options={Object.entries(STATUS_META).map(([value, meta]) => ({ value: value as ApplicationSubmissionStatus, label: meta.label }))} /></Field>
              <Field label="Link to staff profile" hint="Linked members can view history only if they enable profile consent (or the viewer has an explicit bypass permission)."><StaffSelect value={staffId} onChange={setStaffIdOverride} includeNone noneLabel="Not linked" ariaLabel="Link applicant to staff profile" /></Field>
              <Button className="w-full" loading={saving} onClick={() => void save()}>Save review</Button>
            </> : <p className="text-sm leading-6 text-muted" role="status">Read-only review. A separate permission is required to change status or profile links.</p>}
            {submission.updatedBy && <p className="text-[11px] text-subtle">Last updated {formatRelative(submission.updatedAt)}</p>}
          </div>
        </div>
        </div>
      </Modal>
    </Card>
  );
}

function StatusHistory({ events, forms, getName }: { events: Awaited<ReturnType<typeof applicationsService.get>>["statusHistory"]; forms: ApplicationForm[]; getName(id: string | null): string }) {
  return (
    <Card>
      <CardHeader title="Availability history" description="Changes to the public open state and active form are recorded for audit." icon={Clock3} />
      {!events.length ? <p className="text-sm text-muted">No availability changes recorded yet.</p> : <div className="divide-y divide-border">
        {events.slice(0, 12).map((event) => {
          const version = forms.find((form) => form.id === event.activeFormId);
          return <div key={event.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"><div className="flex items-start gap-3"><span className={cn("mt-1 h-2 w-2 shrink-0 rounded-full", event.open ? "bg-emerald-500" : "bg-amber-500")} /><div><p className="text-sm font-medium text-fg">Applications {event.open ? "opened" : "closed"}{version ? ` · ${version.versionLabel} active` : ""}</p><p className="text-xs text-muted">{event.note ?? "Availability updated"}</p></div></div><div className="shrink-0 pl-5 text-xs text-subtle sm:pl-0">{formatDate(event.changedAt, "long")} · {getName(event.changedBy)}</div></div>;
        })}
      </div>}
    </Card>
  );
}

function displayAnswer(question: ApplicationQuestion, answer: unknown): string {
  if (answer === null || answer === undefined || answer === "") return "No answer";
  if (question.type === "yes_no" && typeof answer === "boolean") return answer ? "Yes" : "No";
  if ((question.type === "single_choice" || question.type === "select") && typeof answer === "string") return question.options.find((option) => option.id === answer)?.label ?? answer;
  if (question.type === "multiple_choice" && Array.isArray(answer)) return answer.map((id) => question.options.find((option) => option.id === id)?.label ?? String(id)).join(", ");
  return String(answer);
}

function sourceMetadataText(metadata: ApplicationForm["sourceMetadata"], key: string): string | null {
  const value = metadata?.[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function byRecent(a: ApplicationForm, b: ApplicationForm) { return b.createdAt.localeCompare(a.createdAt); }
function randomId() { return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2, 12); }
function toLocalDate(value: string | null | undefined) { if (!value) return ""; const date = new Date(value); return Number.isNaN(date.getTime()) ? "" : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`; }
function localDateToIso(value: string) { return value ? new Date(`${value}T12:00:00`).toISOString() : ""; }
