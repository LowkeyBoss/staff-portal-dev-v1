"use client";
import {canonicalDate,dayKey} from "@/lib/dates";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Archive, FileLock2, Plus, RotateCcw, Search, ShieldAlert, Trash2 } from "lucide-react";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { Card } from "@/components/ui/card";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { MetaIcon } from "@/components/ui/icon";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { roleRank } from "@/lib/permissions";
import {
  RECORD_CATEGORIES, RECORD_SEVERITIES, RECORD_SEVERITY_META, STAFF_RECORD_TYPES,
  recordCategoryOf, type InternalRecordCategory, type InternalRecordInput,
  type InternalRecordSeverity, type InternalRecordType, type InternalStaffRecord,
  type RecordCategoryMeta,
} from "@/lib/staff-governance";
import type { StaffMember } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { staffRecordsManagerService, staffService } from "@/services";
import { useToast } from "@/components/ui/toast";

const STATUS_LABEL: Record<InternalStaffRecord["status"], string> = { open: "Open", resolved: "Resolved", archived: "Archived" };
const STATUS_TONE: Record<InternalStaffRecord["status"], BadgeTone> = { open: "warning", resolved: "success", archived: "neutral" };

const typeOptions: SelectOption[] = (Object.entries(STAFF_RECORD_TYPES) as [InternalRecordType, string][])
  .map(([value, label]) => ({ value, label, icon: RECORD_CATEGORIES[recordCategoryOf(value)].icon, description: RECORD_CATEGORIES[recordCategoryOf(value)].label }));
const categoryEntries = Object.entries(RECORD_CATEGORIES) as [InternalRecordCategory, RecordCategoryMeta][];
const categoryOptions: SelectOption<InternalRecordCategory | "">[] = [
  { value: "", label: "All categories", icon: "inbox" },
  ...categoryEntries.map(([value, meta]) => ({ value, label: meta.label, icon: meta.icon })),
];
const statusOptions: SelectOption<InternalStaffRecord["status"] | "">[] = [
  { value: "", label: "All statuses" },
  { value: "open", label: "Open" },
  { value: "resolved", label: "Resolved" },
  { value: "archived", label: "Archived" },
];
const severityOptions: SelectOption<InternalRecordSeverity>[] = (RECORD_SEVERITIES as readonly InternalRecordSeverity[])
  .map((value) => ({ value, label: RECORD_SEVERITY_META[value].label, description: RECORD_SEVERITY_META[value].description, color: RECORD_SEVERITY_META[value].tone === "danger" ? "#f87171" : RECORD_SEVERITY_META[value].tone === "warning" ? "#fbbf24" : "#60a5fa" }));

function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function SeverityBadge({ severity, size = "sm" }: { severity: InternalRecordSeverity; size?: "sm" | "md" }) {
  const meta = RECORD_SEVERITY_META[severity];
  return <Badge tone={meta.tone} size={size}>{meta.label}</Badge>;
}

export default function StaffRecordsPage() {
  return <RequirePermission permission="view:staff_records"><RecordsManager /></RequirePermission>;
}

function RecordsManager() {
  const me = useCurrentUser();
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const [staffId, setStaffId] = useState("");
  const [category, setCategory] = useState<InternalRecordCategory | "">("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState<InternalStaffRecord["status"] | "">("");
  const [q, setQ] = useState("");
  const query = useDebouncedValue(q, 220);
  const { data: targets, error: targetsError } = useAsync(() => staffService.list({ includeTerminated: true }), [], { key: "staff-records:targets" });
  const { data, error, loading, reload } = useAsync(() => staffRecordsManagerService.list({ staffId, type, status, q: query }), [staffId, type, status, query]);
  const eligible = targets?.filter((member) => me.role === "owner" || roleRank(me.role) > roleRank(member.role)) ?? [];
  const [editing, setEditing] = useState<InternalStaffRecord | "new" | null>(null);
  const [detail, setDetail] = useState<InternalStaffRecord | null>(null);
  const [resolving, setResolving] = useState<InternalStaffRecord | null>(null);
  const [deleting, setDeleting] = useState<InternalStaffRecord | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const name = (id: string) => targets?.find((member) => member.id === id)?.displayName ?? id;

  // Category narrows the type list; switching to an incompatible category resets the type.
  const visibleTypeOptions = useMemo(() => (
    category ? typeOptions.filter((option) => RECORD_CATEGORIES[category].types.includes(option.value as InternalRecordType)) : typeOptions
  ), [category]);
  const onCategoryChange = (next: InternalRecordCategory | "") => {
    setCategory(next);
    if (next && type && !RECORD_CATEGORIES[next].types.includes(type as InternalRecordType)) setType("");
  };
  const filtered = useMemo(() => (
    (data ?? []).filter((record) => !category || recordCategoryOf(record.type) === category)
  ), [data, category]);

  // Deep link from a mentorship warning card: ?record=<mirror id> opens the
  // linked restricted record once. Read via window.location (not useSearchParams)
  // to keep this route out of the Suspense-bailout path.
  useEffect(() => {
    if (!data) return;
    const linked = new URLSearchParams(window.location.search).get("record");
    if (!linked) return;
    const found = data.find((record) => record.id === linked);
    if (found) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-shot deep link: resolve as soon as data arrives, then strip the query
      setDetail(found);
      window.history.replaceState(null, "", window.location.pathname);
    }
  }, [data]);

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setActionError(null);
    try {
      await action(); reload(); setDetail(null); setResolving(null); setDeleting(null);
      toast.success(success);
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to save the record."); }
    finally { setBusy(false); }
  };

  return <ToolPage title="Staff Records" icon={FileLock2}
    description="Private internal records — warnings, concerns, tasks, attendance and administrative actions. Only explicitly authorized staff can access these records; they never appear in Staff History or profile timelines."
    actions={can("create:staff_records") && !readOnly && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New record</Button>}>
    <Card className="mb-5 border-warning/25 bg-warning/5" padding="sm">
      <p className="flex items-start gap-2 text-sm leading-6 text-muted"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />Restricted internal information. Access and changes are permission-checked and audited on the server. Profile warning acknowledgements are a separate workflow.</p>
    </Card>
    <Card padding="sm" className="mb-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Search" htmlFor="sr-query"><Input id="sr-query" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Title or reason…" leftIcon={<Search className="h-4 w-4" />} /></Field>
        <Field label="Staff member" htmlFor="sr-staff">
          <SelectMenu id="sr-staff" ariaLabel="Staff member" value={staffId} onChange={setStaffId}
            options={[{ value: "", label: "All eligible staff" }, ...eligible.map((person) => ({ value: person.id, label: person.displayName, description: person.modId }))]} />
        </Field>
        <Field label="Category" htmlFor="sr-category">
          <SelectMenu<InternalRecordCategory | ""> id="sr-category" ariaLabel="Category" value={category} onChange={onCategoryChange} options={categoryOptions} searchable={false} />
        </Field>
        <Field label="Record type" htmlFor="sr-type">
          <SelectMenu id="sr-type" ariaLabel="Record type" value={type} onChange={setType} options={[{ value: "", label: "All types" }, ...visibleTypeOptions]} />
        </Field>
        <Field label="Status" htmlFor="sr-status">
          <SelectMenu<InternalStaffRecord["status"] | ""> id="sr-status" ariaLabel="Status" value={status} onChange={setStatus} options={statusOptions} searchable={false} />
        </Field>
      </div>
    </Card>
    {(error || targetsError) && <ErrorState compact description={error ?? targetsError} onRetry={reload} className="mb-4" />}
    {loading && !data ? <Skeleton className="h-36 w-full rounded-2xl" /> : !filtered.length ? <EmptyState icon={FileLock2} title="No matching records" description="Adjust the filters or create an internal record if you have permission." /> : (
      <div className="grid gap-3 lg:grid-cols-2">
        {filtered.map((record) => {
          const meta = RECORD_CATEGORIES[recordCategoryOf(record.type)];
          return <Card key={record.id} padding="sm" className="flex flex-col justify-between gap-4">
            <div>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <Badge tone={STATUS_TONE[record.status]} size="sm">{STATUS_LABEL[record.status]}</Badge>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-inset ring-border-strong">
                  <MetaIcon name={meta.icon} className="h-3 w-3" />{meta.label}
                </span>
                <SeverityBadge severity={record.severity} />
                <span className="ml-auto text-xs text-subtle">{formatDate(record.occurredAt, "medium")}</span>
              </div>
              <div className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent"><MetaIcon name={meta.icon} className="h-4 w-4" /></span>
                <div className="min-w-0">
                  <h2 className="font-semibold text-fg">{record.title}</h2>
                  <p className="mt-0.5 text-xs text-muted">{name(record.staffId)} · {STAFF_RECORD_TYPES[record.type]}</p>
                </div>
              </div>
              <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">{record.description}</p>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setDetail(record)}>View record</Button>
          </Card>;
        })}
      </div>
    )}

    {editing && <RecordEditor record={editing === "new" ? null : editing} staff={eligible} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); toast.success("Record saved"); }} />}
    <RecordDetail detail={detail} targets={targets ?? []} busy={busy} actionError={actionError}
      canEdit={can("edit:staff_records") && !readOnly} canResolve={can("resolve:staff_records") && !readOnly}
      canArchive={can("archive:staff_records") && !readOnly} canDelete={can("delete:staff_records") && !readOnly}
      onClose={() => { setDetail(null); setActionError(null); }}
      onEdit={() => { setEditing(detail); setDetail(null); }}
      onResolve={() => { setResolving(detail); setDetail(null); }}
      onArchiveRestore={() => detail && void run(() => detail.status === "archived" ? staffRecordsManagerService.restore(detail.id) : staffRecordsManagerService.archive(detail.id), detail.status === "archived" ? "Record restored" : "Record archived")}
      onDelete={() => { setDeleting(detail); setDetail(null); }} />
    <ResolveDialog record={resolving} busy={busy} error={actionError} name={name}
      onClose={() => { setResolving(null); setActionError(null); }}
      onSubmit={(resolution) => resolving && void run(() => staffRecordsManagerService.resolve(resolving.id, resolution), "Record resolved")} />
    <ConfirmDialog open={!!deleting} loading={busy} onClose={() => { setDeleting(null); setActionError(null); }} title={`Delete ${deleting?.title ?? "record"}?`} description={actionError ?? "This permanently removes this restricted record. The deletion is audited."} variant="danger" confirmLabel="Delete record" onConfirm={() => { if (deleting) return run(() => staffRecordsManagerService.remove(deleting.id), "Record deleted"); }} />
  </ToolPage>;
}

/** Full record context with footer actions. Modal content is frozen by the shared
 * dialog during exit, so closing never flashes an empty duplicate shell. */
function RecordDetail({ detail, targets, busy, actionError, canEdit, canResolve, canArchive, canDelete, onClose, onEdit, onResolve, onArchiveRestore, onDelete }: {
  detail: InternalStaffRecord | null; targets: StaffMember[]; busy: boolean; actionError: string | null;
  canEdit: boolean; canResolve: boolean; canArchive: boolean; canDelete: boolean;
  onClose(): void; onEdit(): void; onResolve(): void; onArchiveRestore(): void; onDelete(): void;
}) {
  const name = (id: string) => targets.find((member) => member.id === id)?.displayName ?? id;
  const record = detail;
  const meta = record ? RECORD_CATEGORIES[recordCategoryOf(record.type)] : null;
  return <Modal open={!!record} onClose={onClose} size="lg"
    title={record?.title ?? "Staff record"}
    description={record && meta ? `${name(record.staffId)} · ${meta.label} · ${STAFF_RECORD_TYPES[record.type]}` : undefined}
    error={actionError}
    footer={record && <>
      {canEdit && record.status !== "archived" && <Button variant="secondary" size="sm" onClick={onEdit}>Edit</Button>}
      {canResolve && record.status === "open" && <Button size="sm" onClick={onResolve}>Resolve</Button>}
      {canArchive && <Button size="sm" variant="secondary" loading={busy} leftIcon={record.status === "archived" ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />} onClick={onArchiveRestore}>{record.status === "archived" ? "Restore" : "Archive"}</Button>}
      {canDelete && <Button size="sm" variant="danger" leftIcon={<Trash2 className="h-4 w-4" />} onClick={onDelete}>Delete</Button>}
    </>}>
    {record && <div className="space-y-5 text-sm leading-6">
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={STATUS_TONE[record.status]} size="sm">{STATUS_LABEL[record.status]}</Badge>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-inset ring-border-strong">
          <MetaIcon name={meta!.icon} className="h-3 w-3" />{meta!.label}
        </span>
        <Badge tone="neutral" size="sm">{STAFF_RECORD_TYPES[record.type]}</Badge>
        <SeverityBadge severity={record.severity} size="md" />
      </div>
      <div className="grid gap-3 rounded-xl border border-border bg-surface-2/50 p-4 sm:grid-cols-2">
        <p><span className="text-subtle">Occurred</span><br />{new Date(record.occurredAt).toLocaleString()}</p>
        <p><span className="text-subtle">Created by</span><br />{name(record.createdBy)}</p>
        <p><span className="text-subtle">Follow-up</span><br />{record.followUpAt ? formatDate(record.followUpAt, "long") : "None"}</p>
        <p><span className="text-subtle">Created / updated</span><br />{new Date(record.createdAt).toLocaleString()} / {new Date(record.updatedAt).toLocaleString()}</p>
        {record.status !== "open" && <p><span className="text-subtle">Resolved</span><br />{record.resolvedAt ? `${new Date(record.resolvedAt).toLocaleString()}${record.resolvedBy ? ` · ${name(record.resolvedBy)}` : ""}` : "—"}</p>}
        {record.archivedAt && <p><span className="text-subtle">Archived</span><br />{new Date(record.archivedAt).toLocaleString()}</p>}
      </div>
      <section><h3 className="font-semibold text-fg">Reason</h3><p className="whitespace-pre-wrap text-muted">{record.description}</p></section>
      {record.internalNotes && <section className="rounded-xl border border-warning/25 bg-warning/5 p-4"><h3 className="font-semibold text-fg">Internal notes</h3><p className="whitespace-pre-wrap text-muted">{record.internalNotes}</p></section>}
      {record.resolution && <section><h3 className="font-semibold text-fg">Resolution</h3><p className="whitespace-pre-wrap text-muted">{record.resolution}</p><p className="text-xs text-subtle">by {record.resolvedBy ? name(record.resolvedBy) : "Administration"} · {record.resolvedAt ? new Date(record.resolvedAt).toLocaleString() : ""}</p></section>}
    </div>}
  </Modal>;
}

/** Resolve with complete context: record details, status, dates, notes and the
 * acting resolver are all visible before committing the outcome. */
function ResolveDialog({ record, busy, error, name, onClose, onSubmit }: { record: InternalStaffRecord | null; busy: boolean; error: string | null; name(id: string): string; onClose(): void; onSubmit(value: string): void }) {
  const me = useCurrentUser();
  const [value, setValue] = useState("");
  /**
   * Reset the outcome draft whenever a different record starts resolving.
   *
   * This dialog stays mounted while closed (`record === null`), so the tracked
   * key must be seeded with the *same null* the closed state produces. Seeding
   * it with `""` and comparing against `record?.id` made every closed render a
   * state change (`undefined !== ""`), and a render-phase update that never
   * settles is an infinite re-render loop — React aborted the whole Staff
   * Records route with "Too many re-renders". Normalising both sides to
   * `string | null` keeps the reset one-shot for every real transition.
   */
  const recordKey = record?.id ?? null;
  const [draftKey, setDraftKey] = useState<string | null>(recordKey);
  if (recordKey !== draftKey) { setDraftKey(recordKey); setValue(""); } // derived-state reset during render
  const meta = record ? RECORD_CATEGORIES[recordCategoryOf(record.type)] : null;
  return <Modal open={!!record} onClose={onClose} closeDisabled={busy} size="md" error={error}
    title="Resolve staff record"
    description={record ? `${record.title} — ${name(record.staffId)}` : undefined}
    footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button disabled={value.trim().length < 2} loading={busy} onClick={() => onSubmit(value)}>Resolve record</Button></>}>
    {record && meta && <div className="space-y-4 text-sm leading-6">
      <div className="rounded-xl border border-border bg-surface-2/50 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[record.status]} size="sm">{STATUS_LABEL[record.status]}</Badge>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-surface-3 px-2 py-0.5 text-[11px] font-medium text-muted ring-1 ring-inset ring-border-strong">
            <MetaIcon name={meta.icon} className="h-3 w-3" />{meta.label}
          </span>
          <Badge tone="neutral" size="sm">{STAFF_RECORD_TYPES[record.type]}</Badge>
          <SeverityBadge severity={record.severity} />
        </div>
        <p className="mt-2 font-medium text-fg">{record.title}</p>
        <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted">{record.description}</p>
        <div className="mt-3 grid gap-x-4 gap-y-1.5 text-xs text-muted sm:grid-cols-2">
          <p><span className="text-subtle">Staff member:</span> {name(record.staffId)}</p>
          <p><span className="text-subtle">Occurred:</span> {new Date(record.occurredAt).toLocaleString()}</p>
          <p><span className="text-subtle">Created by:</span> {name(record.createdBy)}</p>
          <p><span className="text-subtle">Follow-up:</span> {record.followUpAt ? formatDate(record.followUpAt, "medium") : "None"}</p>
        </div>
        {record.internalNotes && <p className="mt-3 rounded-lg bg-warning/5 p-2.5 text-xs leading-5 text-muted"><span className="font-medium text-fg">Internal notes:</span> {record.internalNotes}</p>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-subtle">
        <span>Resolving as <strong className="text-muted">{me.displayName}</strong></span>
        <span>· status will change Open → Resolved with your name and timestamp</span>
      </div>
      <Field label="Outcome / resolution" htmlFor="sr-resolve" required hint="What was done, and any result worth recording."><Textarea id="sr-resolve" value={value} onChange={(e) => setValue(e.target.value)} maxLength={4000} rows={4} /></Field>
    </div>}
  </Modal>;
}

function RecordEditor({ record, staff, onClose, onSaved }: { record: InternalStaffRecord | null; staff: StaffMember[]; onClose(): void; onSaved(): void }) {
  const [staffId, setStaffId] = useState(record?.staffId ?? staff[0]?.id ?? "");
  const [type, setType] = useState<InternalRecordType>(record?.type ?? "verbal_warning");
  const [severity, setSeverity] = useState<InternalRecordInput["severity"]>(record?.severity ?? "moderate");
  const [title, setTitle] = useState(record?.title ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [occurredAt, setOccurredAt] = useState(localDateTime(record?.occurredAt ?? new Date().toISOString()));
  const [followUpAt, setFollowUpAt] = useState(dayKey(record?.followUpAt??""));
  const [internalNotes, setInternalNotes] = useState(record?.internalNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const category = recordCategoryOf(type);
  const typeOptionsForEditor = useMemo(() => (
    (Object.entries(STAFF_RECORD_TYPES) as [InternalRecordType, string][])
      .filter(([key]) => recordCategoryOf(key) === category)
      .map(([value, label]) => ({ value, label }))
  ), [category]);
  const onCategoryChange = (next: InternalRecordCategory) => {
    const first = RECORD_CATEGORIES[next].types[0]!;
    setType(first);
  };
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(null);
    if (!staffId || !occurredAt || title.trim().length < 1 || !description.trim()) return setError("Select a staff member, date and time, title, and reason.");
    setBusy(true);
    try {
      const input: InternalRecordInput = { staffId, type, severity, title, description,
        occurredAt: new Date(occurredAt).toISOString(), followUpAt: canonicalDate(followUpAt,"YYYY-MM-DD"), internalNotes };
      if (record) await staffRecordsManagerService.edit(record.id, input);
      else await staffRecordsManagerService.create(input);
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save."); setBusy(false); }
  };
  return <Modal open onClose={onClose} closeDisabled={busy} title={record ? "Edit staff record" : "New staff record"} description="Restricted internal record · separate from the profile timeline" size="lg" error={error}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button loading={busy} type="submit" form="staff-record-editor">{record ? "Save changes" : "Create record"}</Button></>}>
    <form id="staff-record-editor" onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Staff member" htmlFor="sr-edit-staff" required>
          <SelectMenu id="sr-edit-staff" ariaLabel="Staff member" value={staffId} onChange={setStaffId}
            options={staff.map((person) => ({ value: person.id, label: person.displayName, description: person.modId }))} />
        </Field>
        <Field label="Record category" htmlFor="sr-edit-category" required>
          <SelectMenu<InternalRecordCategory> id="sr-edit-category" ariaLabel="Record category" value={category} onChange={onCategoryChange}
            options={categoryEntries.map(([value, meta]) => ({ value, label: meta.label, icon: meta.icon }))} searchable={false} />
        </Field>
        <Field label="Record type" htmlFor="sr-edit-type" required>
          <SelectMenu<InternalRecordType> id="sr-edit-type" ariaLabel="Record type" value={type} onChange={setType} options={typeOptionsForEditor} searchable={false} />
        </Field>
        <Field label="Severity" htmlFor="sr-edit-severity" required>
          <SelectMenu<InternalRecordSeverity> id="sr-edit-severity" ariaLabel="Severity" value={severity} onChange={setSeverity} options={severityOptions} searchable={false} />
        </Field>
        <Field label="Date and time" htmlFor="sr-edit-at" required><Input id="sr-edit-at" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} /></Field>
      </div>
      <Field label="Title" htmlFor="sr-edit-title" required><Input id="sr-edit-title" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Description / reason" htmlFor="sr-edit-description" required><Textarea id="sr-edit-description" rows={5} maxLength={8000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Follow-up date (optional)" htmlFor="sr-edit-follow-up"><Input id="sr-edit-follow-up" type="date" value={followUpAt} onChange={(e) => setFollowUpAt(e.target.value)} /></Field>
        <Field label="Internal notes (restricted)" htmlFor="sr-edit-notes"><Textarea id="sr-edit-notes" rows={2} maxLength={8000} value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} /></Field>
      </div>
    </form>
  </Modal>;
}
