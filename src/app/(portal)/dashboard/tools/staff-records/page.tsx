"use client";

import { useState, type FormEvent } from "react";
import { Archive, FileLock2, Plus, RotateCcw, Search, ShieldAlert, Trash2 } from "lucide-react";
import { RequirePermission } from "@/components/domain/require-permission";
import { Card, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { roleRank } from "@/lib/permissions";
import { RECORD_SEVERITIES, STAFF_RECORD_TYPES, type InternalRecordInput, type InternalRecordType, type InternalStaffRecord } from "@/lib/staff-governance";
import type { StaffMember } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { staffRecordsManagerService, staffService } from "@/services";
import { useToast } from "@/components/ui/toast";

const types = Object.entries(STAFF_RECORD_TYPES) as [InternalRecordType, string][];
function localDateTime(value: string) {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

export default function StaffRecordsPage() {
  return <RequirePermission permission="view:staff_records"><RecordsManager /></RequirePermission>;
}

function RecordsManager() {
  const me = useCurrentUser();
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const [staffId, setStaffId] = useState("");
  const [type, setType] = useState("");
  const [status, setStatus] = useState("");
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

  const run = async (action: () => Promise<unknown>, success: string) => {
    setBusy(true); setActionError(null);
    try {
      await action(); reload(); setDetail(null); setResolving(null); setDeleting(null);
      toast.success(success);
    } catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to save the record."); }
    finally { setBusy(false); }
  };

  return <div>
    <PageHeader eyebrow="Governance · restricted" title="Staff Records" description="Private warnings, concerns and administrative actions. Only explicitly authorized staff can access these records; they never appear in Staff History or profile timelines."
      actions={can("create:staff_records") && !readOnly && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New record</Button>} />
    <Card className="mb-5 border-warning/25 bg-warning/5" padding="sm">
      <p className="flex items-start gap-2 text-sm leading-6 text-muted"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" />Restricted internal information. Access and changes are permission-checked and audited on the server. Profile warning acknowledgements are a separate workflow.</p>
    </Card>
    <Card padding="sm" className="mb-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Search" htmlFor="sr-query"><Input id="sr-query" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Title or reason…" leftIcon={<Search className="h-4 w-4" />} /></Field>
        <Field label="Staff member" htmlFor="sr-staff"><Select id="sr-staff" value={staffId} onChange={(event) => setStaffId(event.target.value)}><option value="">All eligible staff</option>{eligible.map((person) => <option key={person.id} value={person.id}>{person.displayName}</option>)}</Select></Field>
        <Field label="Type" htmlFor="sr-type"><Select id="sr-type" value={type} onChange={(event) => setType(event.target.value)}><option value="">All types</option>{types.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
        <Field label="Status" htmlFor="sr-status"><Select id="sr-status" value={status} onChange={(event) => setStatus(event.target.value)}><option value="">All statuses</option><option value="open">Open</option><option value="resolved">Resolved</option><option value="archived">Archived</option></Select></Field>
      </div>
    </Card>
    {(error || targetsError) && <ErrorState compact description={error ?? targetsError} onRetry={reload} className="mb-4" />}
    {loading && !data ? <Skeleton className="h-36 w-full rounded-2xl" /> : !data?.length ? <EmptyState icon={FileLock2} title="No matching records" description="Adjust the filters or create an internal record if you have permission." /> : (
      <div className="grid gap-3 lg:grid-cols-2">
        {data.map((record) => <Card key={record.id} padding="sm" className="flex flex-col justify-between gap-4">
          <div>
            <div className="mb-2 flex flex-wrap items-center gap-2"><Badge tone={record.status === "resolved" ? "success" : record.status === "archived" ? "neutral" : "warning"} size="sm">{record.status}</Badge><Badge tone="neutral" size="sm">{STAFF_RECORD_TYPES[record.type]}</Badge><span className="ml-auto text-xs text-subtle">{formatDate(record.occurredAt, "medium")}</span></div>
            <h2 className="font-semibold text-fg">{record.title}</h2><p className="mt-0.5 text-xs text-muted">{name(record.staffId)} · {record.severity} severity</p>
            <p className="mt-2 line-clamp-2 text-sm leading-6 text-muted">{record.description}</p>
          </div>
          <Button size="sm" variant="secondary" onClick={() => setDetail(record)}>View record</Button>
        </Card>)}
      </div>
    )}

    {editing && <RecordEditor record={editing === "new" ? null : editing} staff={eligible} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); toast.success("Record saved"); }} />}
    <Modal open={!!detail} onClose={() => setDetail(null)} title={detail?.title ?? "Staff record"} description={detail ? `${name(detail.staffId)} · ${STAFF_RECORD_TYPES[detail.type]} · ${detail.severity}` : undefined} size="lg"
      footer={detail && <>
        {can("edit:staff_records") && !readOnly && detail.status !== "archived" && <Button variant="secondary" size="sm" onClick={() => { setEditing(detail); setDetail(null); }}>Edit</Button>}
        {can("resolve:staff_records") && !readOnly && detail.status === "open" && <Button size="sm" onClick={() => { setResolving(detail); setDetail(null); }}>Resolve</Button>}
        {can("archive:staff_records") && !readOnly && <Button size="sm" variant="secondary" loading={busy} leftIcon={detail.status === "archived" ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />} onClick={() => void run(() => detail.status === "archived" ? staffRecordsManagerService.restore(detail.id) : staffRecordsManagerService.archive(detail.id), detail.status === "archived" ? "Record restored" : "Record archived")}>{detail.status === "archived" ? "Restore" : "Archive"}</Button>}
        {can("delete:staff_records") && !readOnly && <Button size="sm" variant="danger" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => { setDeleting(detail); setDetail(null); }}>Delete</Button>}
      </>}
      error={actionError}>
      {detail && <div className="space-y-5 text-sm leading-6">
        <div className="grid gap-3 rounded-xl border border-border bg-surface-2/50 p-4 sm:grid-cols-2"><p><span className="text-subtle">Occurred</span><br />{new Date(detail.occurredAt).toLocaleString()}</p><p><span className="text-subtle">Created by</span><br />{name(detail.createdBy)}</p><p><span className="text-subtle">Follow-up</span><br />{detail.followUpAt ? formatDate(detail.followUpAt, "long") : "None"}</p><p><span className="text-subtle">Created / updated</span><br />{new Date(detail.createdAt).toLocaleString()} / {new Date(detail.updatedAt).toLocaleString()}</p></div>
        <section><h3 className="font-semibold text-fg">Reason</h3><p className="whitespace-pre-wrap text-muted">{detail.description}</p></section>
        {detail.internalNotes && <section className="rounded-xl border border-warning/25 bg-warning/5 p-4"><h3 className="font-semibold text-fg">Internal notes</h3><p className="whitespace-pre-wrap text-muted">{detail.internalNotes}</p></section>}
        {detail.resolution && <section><h3 className="font-semibold text-fg">Resolution</h3><p className="whitespace-pre-wrap text-muted">{detail.resolution}</p><p className="text-xs text-subtle">by {detail.resolvedBy ? name(detail.resolvedBy) : "Administration"} · {detail.resolvedAt ? new Date(detail.resolvedAt).toLocaleString() : ""}</p></section>}
      </div>}
    </Modal>
    <ResolveDialog key={resolving?.id ?? "closed"} record={resolving} busy={busy} error={actionError} onClose={() => { setResolving(null); setActionError(null); }} onSubmit={(resolution) => void run(() => staffRecordsManagerService.resolve(resolving!.id, resolution), "Record resolved")} />
    <ConfirmDialog open={!!deleting} loading={busy} onClose={() => { setDeleting(null); setActionError(null); }} title={`Delete ${deleting?.title ?? "record"}?`} description={actionError ?? "This permanently removes this restricted record. The deletion is audited."} variant="danger" confirmLabel="Delete record" onConfirm={() => { if (deleting) return run(() => staffRecordsManagerService.remove(deleting.id), "Record deleted"); }} />
  </div>;
}

function ResolveDialog({ record, busy, error, onClose, onSubmit }: { record: InternalStaffRecord | null; busy: boolean; error: string | null; onClose(): void; onSubmit(value: string): void }) {
  const [value, setValue] = useState("");
  return <Modal open={!!record} onClose={onClose} closeDisabled={busy} title="Resolve staff record" description={record?.title} size="sm" error={error}
    footer={<><Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button><Button disabled={value.trim().length < 2} loading={busy} onClick={() => onSubmit(value)}>Save resolution</Button></>}>
    <Field label="Outcome / resolution" htmlFor="sr-resolve" required><Textarea id="sr-resolve" value={value} onChange={(e) => setValue(e.target.value)} maxLength={4000} /></Field>
  </Modal>;
}

function RecordEditor({ record, staff, onClose, onSaved }: { record: InternalStaffRecord | null; staff: StaffMember[]; onClose(): void; onSaved(): void }) {
  const [staffId, setStaffId] = useState(record?.staffId ?? staff[0]?.id ?? "");
  const [type, setType] = useState<InternalRecordType>(record?.type ?? "verbal_warning");
  const [severity, setSeverity] = useState<InternalRecordInput["severity"]>(record?.severity ?? "moderate");
  const [title, setTitle] = useState(record?.title ?? "");
  const [description, setDescription] = useState(record?.description ?? "");
  const [occurredAt, setOccurredAt] = useState(localDateTime(record?.occurredAt ?? new Date().toISOString()));
  const [followUpAt, setFollowUpAt] = useState(record?.followUpAt?.slice(0, 10) ?? "");
  const [internalNotes, setInternalNotes] = useState(record?.internalNotes ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault(); setError(null);
    if (!staffId || !occurredAt || title.trim().length < 1 || !description.trim()) return setError("Select a staff member, date and time, title, and reason.");
    setBusy(true);
    try {
      const input: InternalRecordInput = { staffId, type, severity, title, description,
        occurredAt: new Date(occurredAt).toISOString(), followUpAt: followUpAt || null, internalNotes };
      if (record) await staffRecordsManagerService.edit(record.id, input);
      else await staffRecordsManagerService.create(input);
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save."); setBusy(false); }
  };
  return <Modal open onClose={onClose} closeDisabled={busy} title={record ? "Edit staff record" : "New staff record"} description="Restricted internal record · separate from the profile timeline" size="lg" error={error}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button loading={busy} type="submit" form="staff-record-editor">{record ? "Save changes" : "Create record"}</Button></>}>
    <form id="staff-record-editor" onSubmit={submit} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Staff member" htmlFor="sr-edit-staff" required><Select id="sr-edit-staff" value={staffId} onChange={(e) => setStaffId(e.target.value)}><option value="">Select staff</option>{staff.map((person) => <option key={person.id} value={person.id}>{person.displayName} · {person.modId}</option>)}</Select></Field>
        <Field label="Record type" htmlFor="sr-edit-type" required><Select id="sr-edit-type" value={type} onChange={(e) => setType(e.target.value as InternalRecordType)}>{types.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select></Field>
        <Field label="Severity" htmlFor="sr-edit-severity"><Select id="sr-edit-severity" value={severity} onChange={(e) => setSeverity(e.target.value as InternalRecordInput["severity"])}>{RECORD_SEVERITIES.map((level) => <option key={level} value={level}>{level}</option>)}</Select></Field>
        <Field label="Date and time" htmlFor="sr-edit-at" required><Input id="sr-edit-at" type="datetime-local" value={occurredAt} onChange={(e) => setOccurredAt(e.target.value)} /></Field>
      </div>
      <Field label="Title" htmlFor="sr-edit-title" required><Input id="sr-edit-title" maxLength={140} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Description / reason" htmlFor="sr-edit-description" required><Textarea id="sr-edit-description" rows={5} maxLength={8000} value={description} onChange={(e) => setDescription(e.target.value)} /></Field>
      <Field label="Follow-up date (optional)" htmlFor="sr-edit-follow-up"><Input id="sr-edit-follow-up" type="date" value={followUpAt} onChange={(e) => setFollowUpAt(e.target.value)} /></Field>
      <Field label="Internal notes (restricted)" htmlFor="sr-edit-notes"><Textarea id="sr-edit-notes" rows={3} maxLength={8000} value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} /></Field>
    </form>
  </Modal>;
}
