"use client";

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle, Archive, ArchiveRestore, CheckCircle2, FileLock2, Filter, Plus, RotateCcw, Search, ShieldCheck, Trash2, X,
} from "lucide-react";
import type { StaffRecord } from "@/lib/types";
import {
  DEFAULT_RECORD_REASONS, isRecordArchived, matchesRecordQuery, normalizeStaffRecord, recordTypeMeta, severityMeta,
  sortStaffRecords, staffRecordOccurredAt, STAFF_RECORD_SEVERITIES, STAFF_RECORD_STATUS_META, STAFF_RECORD_SEVERITY_META,
  STAFF_RECORD_TYPES, type StaffRecordSeverity, type StaffRecordSort, type StaffRecordType,
} from "@/lib/staff-records";
import { staffRecordsService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { ToolPage } from "@/components/domain/tool-page";
import { RequirePermission, Can } from "@/components/domain/require-permission";
import { StaffSelect } from "@/components/domain/staff-select";
import { Card, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { Modal, ModalActions, ModalSection, ConfirmDialog } from "@/components/ui/modal";
import { SearchInput, FilterChips } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { cn, formatDate, formatRelative } from "@/lib/utils";

export default function StaffRecordsPage() {
  return (
    <RequirePermission permission="view:staff_records">
      <StaffRecordsTool />
    </RequirePermission>
  );
}

/* ------------------------------------------------------------------ */
/*  Date helpers (local date + optional time → ISO)                    */
/* ------------------------------------------------------------------ */

function toDateInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
function toTimeInput(value: string | null | undefined): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}
function combine(date: string, time: string): string | null {
  if (!date) return null;
  const withTime = time ? new Date(`${date}T${time}:00`) : new Date(`${date}T00:00:00`);
  return Number.isNaN(withTime.getTime()) ? null : withTime.toISOString();
}

/* ------------------------------------------------------------------ */
/*  Tool                                                               */
/* ------------------------------------------------------------------ */

type StatusFilter = "all" | "open" | "resolved";
type ArchiveFilter = "active" | "archived" | "all";

const SORT_OPTIONS: SelectOption<StaffRecordSort>[] = [
  { value: "occurred_desc", label: "Newest first" },
  { value: "occurred_asc", label: "Oldest first" },
  { value: "severity_desc", label: "Most serious first" },
  { value: "severity_asc", label: "Least serious first" },
  { value: "type_asc", label: "Record type" },
  { value: "staff_asc", label: "Staff member" },
  { value: "updated_desc", label: "Recently updated" },
];

function StaffRecordsTool() {
  const { can } = useAuth();
  const toast = useToast();
  const { staff } = useStaffDirectory();
  const nameOf = useCallback((id: string) => staff.find((s) => s.id === id)?.displayName ?? id, [staff]);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<StaffRecordType | "all">("all");
  const [severityFilter, setSeverityFilter] = useState<StaffRecordSeverity | "all">("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>("active");
  const [staffFilter, setStaffFilter] = useState("");
  const [sort, setSort] = useState<StaffRecordSort>("occurred_desc");

  const [editing, setEditing] = useState<StaffRecord | "new" | null>(null);
  const [viewing, setViewing] = useState<StaffRecord | null>(null);
  const [resolving, setResolving] = useState<StaffRecord | null>(null);
  const [confirming, setConfirming] = useState<{ action: "archive" | "unarchive" | "delete"; record: StaffRecord } | null>(null);
  const [busy, setBusy] = useState(false);

  const canCreate = can("create:staff_records");
  const canEdit = can("edit:staff_records");
  const canResolve = can("resolve:staff_records");
  const canArchive = can("archive:staff_records");
  const canDelete = can("delete:staff_records");

  const { data, loading, error, reload } = useAsync(
    () => staffRecordsService.list({ includeArchived: true }),
    [],
    { key: "staff-records:all" },
  );

  const records = useMemo(() => (data ?? []).map(normalizeStaffRecord), [data]);

  const filtered = useMemo(() => {
    const list = records.filter((record) => {
      if (typeFilter !== "all" && record.recordType !== typeFilter) return false;
      if (severityFilter !== "all" && record.severityLevel !== severityFilter) return false;
      if (statusFilter !== "all" && record.status !== statusFilter) return false;
      if (staffFilter && record.staffId !== staffFilter) return false;
      if (archiveFilter === "active" && isRecordArchived(record)) return false;
      if (archiveFilter === "archived" && !isRecordArchived(record)) return false;
      return matchesRecordQuery(record, query, nameOf(record.staffId));
    });
    return sortStaffRecords(list, sort);
  }, [records, typeFilter, severityFilter, statusFilter, staffFilter, archiveFilter, query, sort, nameOf]);

  const stats = useMemo(() => ({
    open: records.filter((r) => r.status === "open" && !isRecordArchived(r)).length,
    resolved: records.filter((r) => r.status === "resolved" && !isRecordArchived(r)).length,
    critical: records.filter((r) => r.severityLevel === "critical" && r.status === "open" && !isRecordArchived(r)).length,
    archived: records.filter((r) => isRecordArchived(r)).length,
  }), [records]);

  const run = useCallback(async (action: () => Promise<unknown>, success: string) => {
    setBusy(true);
    try {
      await action();
      reload();
      if (success) toast.success(success);
    } catch (e) {
      toast.error("Action failed", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  }, [reload, toast]);

  const save = useCallback(async (input: Parameters<typeof staffRecordsService.create>[0], id?: string) => {
    await run(async () => {
      if (id) await staffRecordsService.update(id, input);
      else await staffRecordsService.create(input);
    }, id ? "Record updated" : "Record filed");
    setEditing(null);
  }, [run]);

  return (
    <ToolPage
      title="Staff Records"
      description="Formal warnings, concerns and administrative actions. These are sensitive internal records — every read and write is checked against the Global Permissions Manager and written to the audit log."
      icon={FileLock2}
      actions={
        <Can permission="create:staff_records">
          <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New record</Button>
        </Can>
      }
    >
      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Open records" value={stats.open} icon={AlertTriangle} tone="warning" hint="Awaiting resolution" />
        <StatCard label="Resolved" value={stats.resolved} icon={CheckCircle2} tone="success" hint="Closed with an outcome" />
        <StatCard label="Critical open" value={stats.critical} icon={ShieldCheck} tone="danger" hint="Highest severity" />
        <StatCard label="Archived" value={stats.archived} icon={Archive} tone="neutral" hint="Retained, off the active list" />
      </div>

      <Card className="mb-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,1fr)_repeat(3,minmax(0,180px))]">
          <SearchInput value={query} onChange={(value) => { setQuery(value); }} placeholder="Search title, details, notes, staff…" ariaLabel="Search staff records" />
          <SelectMenu
            value={typeFilter}
            onChange={(value) => { setTypeFilter(value as StaffRecordType | "all"); }}
            ariaLabel="Filter by record type"
            options={[{ value: "all", label: "All record types" }, ...STAFF_RECORD_TYPES.map((t) => ({ value: t.id, label: t.label }))] as SelectOption<StaffRecordType | "all">[]}
            searchable
          />
          <SelectMenu
            value={severityFilter}
            onChange={(value) => { setSeverityFilter(value as StaffRecordSeverity | "all"); }}
            ariaLabel="Filter by severity"
            options={[{ value: "all", label: "Any severity" }, ...STAFF_RECORD_SEVERITIES.map((s) => ({ value: s, label: STAFF_RECORD_SEVERITY_META[s].label }))] as SelectOption<StaffRecordSeverity | "all">[]}
          />
          <SelectMenu value={sort} onChange={(value) => setSort(value as StaffRecordSort)} ariaLabel="Sort records" options={SORT_OPTIONS} />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <FilterChips
            ariaLabel="Filter by status"
            value={statusFilter}
            onChange={(value) => { setStatusFilter(value as StatusFilter); }}
            options={[
              { value: "all", label: "All" },
              { value: "open", label: "Open" },
              { value: "resolved", label: "Resolved" },
            ]}
          />
          <FilterChips
            ariaLabel="Filter archived records"
            value={archiveFilter}
            onChange={(value) => { setArchiveFilter(value as ArchiveFilter); }}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
              { value: "all", label: "Everything" },
            ]}
          />
          <div className="flex min-w-[220px] flex-1 items-center gap-2">
            <Filter className="h-4 w-4 shrink-0 text-subtle" aria-hidden />
            <StaffSelect
              value={staffFilter}
              onChange={(value) => { setStaffFilter(value); }}
              includeNone
              noneLabel="Every staff member"
              ariaLabel="Filter by staff member"
            />
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState title="Records are unavailable" description={error} onRetry={reload} />
      ) : loading && !data ? (
        <SkeletonList rows={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={Search}
          title={records.length === 0 ? "No records on file" : "No records match"}
          description={records.length === 0
            ? "Nothing has been recorded yet. Records you file appear here immediately."
            : "Try a different search, or clear the filters."}
          action={canCreate && records.length === 0 ? <Button onClick={() => setEditing("new")}>File the first record</Button> : undefined}
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((record) => (
            <RecordRow
              key={record.id}
              record={record}
              staffName={nameOf(record.staffId)}
              canEdit={canEdit}
              canResolve={canResolve}
              canArchive={canArchive}
              canDelete={canDelete}
              busy={busy}
              onView={() => setViewing(record)}
              onEdit={() => setEditing(record)}
              onResolve={() => setResolving(record)}
              onArchive={(action) => setConfirming({ action, record })}
            />
          ))}
        </div>
      )}

      <RecordEditor
        open={editing !== null}
        record={editing === "new" ? null : editing}
        onClose={() => setEditing(null)}
        onSave={save}
        busy={busy}
      />
      <RecordDetail record={viewing} onClose={() => setViewing(null)} staffName={viewing ? nameOf(viewing.staffId) : ""} onEdit={canEdit ? (record) => { setViewing(null); setEditing(record); } : undefined} />
      <ResolveDialog
        record={resolving}
        onClose={() => setResolving(null)}
        onConfirm={async (note) => {
          const target = resolving;
          setResolving(null);
          if (target) await run(() => staffRecordsService.resolve(target.id, note), "Record resolved");
        }}
      />
      <ConfirmDialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        variant={confirming?.action === "delete" ? "danger" : "warning"}
        confirmLabel={confirming?.action === "delete" ? "Delete permanently" : confirming?.action === "archive" ? "Archive record" : "Restore record"}
        title={
          confirming?.action === "delete"
            ? "Delete this record permanently?"
            : confirming?.action === "archive"
              ? "Archive this record?"
              : "Restore this record?"
        }
        description={
          confirming?.action === "delete"
            ? "This removes the record from the file entirely. Archived records stay retained — consider archiving instead."
            : confirming?.action === "archive"
              ? "The record leaves the active list but is retained and remains visible to authorized staff through the archived filter."
              : "The record returns to the active list."
        }
        loading={busy}
        onConfirm={async () => {
          const target = confirming;
          setConfirming(null);
          if (!target) return;
          await run(
            () => target.action === "delete"
              ? staffRecordsService.remove(target.record.id)
              : target.action === "archive"
                ? staffRecordsService.archive(target.record.id)
                : staffRecordsService.unarchive(target.record.id),
            target.action === "delete" ? "Record deleted" : target.action === "archive" ? "Record archived" : "Record restored",
          );
        }}
      >
        {confirming ? <>“{confirming.record.title}” — {nameOf(confirming.record.staffId)}</> : null}
      </ConfirmDialog>
    </ToolPage>
  );
}

/* ------------------------------------------------------------------ */
/*  Row                                                                */
/* ------------------------------------------------------------------ */

function RecordRow({
  record, staffName, canEdit, canResolve, canArchive, canDelete, busy, onView, onEdit, onResolve, onArchive,
}: {
  record: StaffRecord;
  staffName: string;
  canEdit: boolean;
  canResolve: boolean;
  canArchive: boolean;
  canDelete: boolean;
  busy: boolean;
  onView(): void;
  onEdit(): void;
  onResolve(): void;
  onArchive(action: "archive" | "unarchive" | "delete"): void;
}) {
  const type = recordTypeMeta(record.recordType);
  const severity = severityMeta(record.severityLevel);
  const archived = isRecordArchived(record);
  return (
    <Card className={cn("transition hover:border-border-strong", archived && "opacity-70")}>
      <div className="flex flex-wrap items-start gap-3">
        <span
          className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl"
          style={{ background: `color-mix(in oklab, ${severity.hex} 16%, transparent)`, color: severity.hex }}
          aria-hidden
        >
          <MetaIcon name={type.icon} className="h-5 w-5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={onView} className="truncate text-left text-[15px] font-semibold text-fg underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
              {record.title}
            </button>
            <Badge tone={severity.tone} size="sm">{severity.label}</Badge>
            <Badge tone={record.status === "open" ? "warning" : "success"} size="sm">
              {STAFF_RECORD_STATUS_META[record.status].label}
            </Badge>
            {archived && <Badge tone="neutral" size="sm">Archived</Badge>}
          </div>
          <p className="mt-1 text-sm text-muted">
            <span className="font-medium text-fg">{type.label}</span>
            <span className="mx-1.5 text-subtle">·</span>
            {staffName}
            {record.reasonCategory ? (<><span className="mx-1.5 text-subtle">·</span>{record.reasonCategory}</>) : null}
          </p>
          <p className="mt-1.5 line-clamp-2 text-sm leading-6 text-muted">{record.body}</p>
          <p className="mt-2 text-xs text-subtle">
            Recorded {formatDate(staffRecordOccurredAt(record), "medium")} · {formatRelative(record.createdAt)}
            {record.followUpAt ? <> · follow-up {formatDate(record.followUpAt, "medium")}</> : null}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          {canResolve && record.status === "open" && (
            <Button size="xs" variant="secondary" onClick={onResolve} disabled={busy}>Resolve</Button>
          )}
          {canEdit && (
            <Button size="xs" variant="ghost" onClick={onEdit} disabled={busy}>Edit</Button>
          )}
          {canArchive && (
            <Button size="xs" variant="ghost" onClick={() => onArchive(archived ? "unarchive" : "archive")} disabled={busy} aria-label={archived ? "Restore record" : "Archive record"}>
              {archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            </Button>
          )}
          {canDelete && (
            <Button size="xs" variant="ghost" onClick={() => onArchive("delete")} disabled={busy} aria-label="Delete record" className="text-danger hover:bg-danger/10 hover:text-danger">
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Create / edit                                                      */
/* ------------------------------------------------------------------ */

interface RecordDraft {
  staffId: string;
  recordType: StaffRecordType;
  severityLevel: StaffRecordSeverity;
  title: string;
  body: string;
  reasonCategory: string;
  date: string;
  time: string;
  hasTime: boolean;
  followUpAt: string;
  internalNotes: string;
  attachments: Array<{ id: string; label: string; reference: string }>;
}

function draftFrom(record: StaffRecord | null, defaultStaffId = ""): RecordDraft {
  if (!record) {
    return {
      staffId: defaultStaffId,
      recordType: "formal_warning",
      severityLevel: "moderate",
      title: "",
      body: "",
      reasonCategory: "",
      date: toDateInput(new Date().toISOString()),
      time: "",
      hasTime: false,
      followUpAt: "",
      internalNotes: "",
      attachments: [],
    };
  }
  return {
    staffId: record.staffId,
    recordType: (record.recordType as StaffRecordType) ?? "other_administrative_action",
    severityLevel: (record.severityLevel as StaffRecordSeverity) ?? "moderate",
    title: record.title,
    body: record.body,
    reasonCategory: record.reasonCategory ?? "",
    date: toDateInput(record.occurredAt),
    time: record.occurredHasTime ? toTimeInput(record.occurredAt) : "",
    hasTime: record.occurredHasTime ?? false,
    followUpAt: toDateInput(record.followUpAt),
    internalNotes: record.internalNotes ?? "",
    attachments: (record.attachments ?? []).map((a) => ({ id: a.id, label: a.label, reference: a.reference })),
  };
}

function RecordEditor({
  open, record, onClose, onSave, busy,
}: {
  open: boolean;
  record: StaffRecord | null;
  onClose(): void;
  onSave(input: Parameters<typeof staffRecordsService.create>[0], id?: string): Promise<void>;
  busy: boolean;
}) {
  const [draft, setDraft] = useState<RecordDraft>(() => draftFrom(record));
  const [lastKey, setLastKey] = useState<string | null>(record?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset the draft whenever a different record is opened.
  const key = record?.id ?? "__new__";
  if (key !== lastKey) {
    setLastKey(key);
    setDraft(draftFrom(record));
    setError(null);
  }

  const set = <K extends keyof RecordDraft>(field: K, value: RecordDraft[K]) => setDraft((d) => ({ ...d, [field]: value }));
  const type = recordTypeMeta(draft.recordType);

  const submit = async () => {
    if (!draft.staffId) return setError("Choose the staff member this record is about.");
    if (!draft.title.trim()) return setError("Give the record a short title.");
    if (!draft.body.trim()) return setError("Describe what happened and the expectation.");
    setError(null);
    setSaving(true);
    await onSave({
      staffId: draft.staffId,
      recordType: draft.recordType,
      severityLevel: draft.severityLevel,
      title: draft.title.trim(),
      body: draft.body.trim(),
      reasonCategory: draft.reasonCategory || null,
      occurredAt: combine(draft.date, draft.hasTime ? draft.time : "") ?? new Date().toISOString(),
      occurredHasTime: draft.hasTime && !!draft.time,
      followUpAt: draft.followUpAt ? combine(draft.followUpAt, "") : null,
      internalNotes: draft.internalNotes.trim(),
      attachments: draft.attachments
        .filter((a) => a.label.trim() && a.reference.trim())
        .map((a) => ({ id: a.id, label: a.label.trim(), reference: a.reference.trim(), addedAt: new Date().toISOString() })),
    }, record?.id);
    setSaving(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={FileLock2}
      tone="warning"
      eyebrow={record ? "Edit record" : "New record"}
      title={record ? "Edit staff record" : "File a staff record"}
      description="Sensitive internal record. Only staff holding the staff-records permission can see it, and every change is written to the audit log."
      footer={
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button loading={saving || busy} onClick={() => void submit()}>{record ? "Save changes" : "File record"}</Button>
        </ModalActions>
      }
    >
      <div className="space-y-6">
        <ModalSection title="Record">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Staff member" required htmlFor="record-staff">
              <StaffSelect value={draft.staffId} onChange={(value) => set("staffId", value)} ariaLabel="Staff member this record is about" />
            </Field>
            <Field label="Record type" required>
              <SelectMenu
                value={draft.recordType}
                onChange={(value) => {
                  const next = value as StaffRecordType;
                  set("recordType", next);
                  // Choosing a type seeds a sensible severity, still editable.
                  set("severityLevel", recordTypeMeta(next).defaultSeverity);
                }}
                ariaLabel="Record type"
                options={STAFF_RECORD_TYPES.map((t) => ({ value: t.id, label: t.label, description: t.description })) as SelectOption<StaffRecordType>[]}
                searchable
              />
            </Field>
          </div>
          <p className="text-xs text-subtle">{type.description}</p>
          <Field label="Title" required htmlFor="record-title" hint="A short, factual summary used in lists.">
            <Input id="record-title" value={draft.title} onChange={(e) => set("title", e.target.value)} maxLength={140} placeholder={type.label} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Severity" required>
              <SelectMenu
                value={draft.severityLevel}
                onChange={(value) => set("severityLevel", value as StaffRecordSeverity)}
                ariaLabel="Severity"
                options={STAFF_RECORD_SEVERITIES.map((s) => ({ value: s, label: STAFF_RECORD_SEVERITY_META[s].label, description: STAFF_RECORD_SEVERITY_META[s].description })) as SelectOption<StaffRecordSeverity>[]}
              />
            </Field>
            <Field label="Reason / category" hint="Optional grouping, configurable per record.">
              <SelectMenu
                value={draft.reasonCategory}
                onChange={(value) => set("reasonCategory", value)}
                ariaLabel="Reason category"
                options={[{ value: "", label: "No specific category" }, ...DEFAULT_RECORD_REASONS.map((r) => ({ value: r, label: r }))] as SelectOption<string>[]}
                searchable
              />
            </Field>
          </div>
        </ModalSection>

        <ModalSection title="When it happened">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
            <Field label="Date" required htmlFor="record-date">
              <Input id="record-date" type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} />
            </Field>
            <Field label="Time" htmlFor="record-time" hint={draft.hasTime ? undefined : "Only if the time is known."}>
              <Input id="record-time" type="time" value={draft.time} onChange={(e) => set("time", e.target.value)} disabled={!draft.hasTime} />
            </Field>
            <label className="flex h-10 items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={draft.hasTime} onChange={(e) => set("hasTime", e.target.checked)} className="h-4 w-4 rounded border-border" />
              Time is known
            </label>
          </div>
          <Field label="Follow-up date" htmlFor="record-followup" hint="Optional review or check-in date.">
            <Input id="record-followup" type="date" value={draft.followUpAt} onChange={(e) => set("followUpAt", e.target.value)} />
          </Field>
        </ModalSection>

        <ModalSection title="Details">
          <Field label="Description" required htmlFor="record-body" hint="What happened, the context, and the expectation going forward.">
            <Textarea id="record-body" rows={5} value={draft.body} onChange={(e) => set("body", e.target.value)} maxLength={4000} />
          </Field>
          <Field label="Internal notes" htmlFor="record-notes" hint="Visible only to staff who can view records.">
            <Textarea id="record-notes" rows={3} value={draft.internalNotes} onChange={(e) => set("internalNotes", e.target.value)} maxLength={4000} />
          </Field>
        </ModalSection>

        <ModalSection
          title="References"
          description="Optional links to related documents, tickets or audit entries. Store a reference, never personal data."
        >
          {draft.attachments.map((attachment, index) => (
            <div key={attachment.id} className="flex flex-wrap items-end gap-2">
              <Field label="Label" className="min-w-[140px] flex-1">
                <Input value={attachment.label} onChange={(e) => set("attachments", draft.attachments.map((a, i) => (i === index ? { ...a, label: e.target.value } : a)))} placeholder="Appeal transcript" />
              </Field>
              <Field label="Reference" className="min-w-[180px] flex-[2]">
                <Input value={attachment.reference} onChange={(e) => set("attachments", draft.attachments.map((a, i) => (i === index ? { ...a, reference: e.target.value } : a)))} placeholder="doc:abc123 or ticket #482" />
              </Field>
              <Button variant="ghost" size="icon-sm" aria-label="Remove reference" onClick={() => set("attachments", draft.attachments.filter((_, i) => i !== index))}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            leftIcon={<Plus className="h-4 w-4" />}
            onClick={() => set("attachments", [...draft.attachments, { id: `att-${Date.now()}-${draft.attachments.length}`, label: "", reference: "" }])}
          >
            Add reference
          </Button>
        </ModalSection>

        {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/*  Detail + resolve                                                   */
/* ------------------------------------------------------------------ */

function RecordDetail({
  record, onClose, staffName, onEdit,
}: {
  record: StaffRecord | null;
  onClose(): void;
  staffName: string;
  onEdit?(record: StaffRecord): void;
}) {
  const type = record ? recordTypeMeta(record.recordType) : null;
  const severity = record ? severityMeta(record.severityLevel) : null;
  return (
    <Modal
      open={!!record}
      onClose={onClose}
      size="lg"
      icon={FileLock2}
      tone="warning"
      eyebrow={type?.label ?? "Record"}
      title={record?.title ?? ""}
      description={record ? `${staffName} · recorded ${formatDate(staffRecordOccurredAt(record), "long")}` : undefined}
      footer={
        <ModalActions>
          <Button variant="ghost" onClick={onClose}>Close</Button>
          {onEdit && record && <Button onClick={() => onEdit(record)}>Edit record</Button>}
        </ModalActions>
      }
    >
      {record && type && severity && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={severity.tone} size="sm">{severity.label}</Badge>
            <Badge tone={record.status === "open" ? "warning" : "success"} size="sm">{STAFF_RECORD_STATUS_META[record.status].label}</Badge>
            {record.reasonCategory && <Badge tone="neutral" size="sm">{record.reasonCategory}</Badge>}
            {isRecordArchived(record) && <Badge tone="neutral" size="sm">Archived</Badge>}
          </div>
          <div>
            <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-subtle">Details</h3>
            <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{record.body}</p>
          </div>
          {record.resolutionNote && (
            <div className="rounded-xl border border-success/40 bg-success/8 p-3">
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-success">Resolution</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{record.resolutionNote}</p>
              {record.resolvedAt && <p className="mt-2 text-xs text-subtle">Resolved {formatDate(record.resolvedAt, "long")}</p>}
            </div>
          )}
          {record.internalNotes && (
            <div>
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-subtle">Internal notes</h3>
              <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-muted">{record.internalNotes}</p>
            </div>
          )}
          <dl className="grid gap-3 sm:grid-cols-2">
            <Detail label="Staff member" value={staffName} />
            <Detail label="Record type" value={type.label} />
            <Detail label="Occurred" value={formatDate(staffRecordOccurredAt(record), "long")} />
            <Detail label="Follow-up" value={record.followUpAt ? formatDate(record.followUpAt, "long") : "—"} />
            <Detail label="Created" value={`${formatDate(record.createdAt, "long")} · ${formatRelative(record.createdAt)}`} />
            <Detail label="Last updated" value={record.updatedAt ? formatDate(record.updatedAt, "long") : "—"} />
          </dl>
          {(record.attachments ?? []).length > 0 && (
            <div>
              <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-subtle">References</h3>
              <ul className="mt-2 space-y-1.5 text-sm">
                {record.attachments!.map((attachment) => (
                  <li key={attachment.id} className="flex flex-wrap gap-2">
                    <span className="font-medium text-fg">{attachment.label}</span>
                    <span className="text-muted">{attachment.reference}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{label}</dt>
      <dd className="mt-0.5 truncate text-sm text-fg">{value}</dd>
    </div>
  );
}

function ResolveDialog({
  record, onClose, onConfirm,
}: {
  record: StaffRecord | null;
  onClose(): void;
  onConfirm(note: string): Promise<void>;
}) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const key = record?.id ?? null;
  const [lastKey, setLastKey] = useState<string | null>(null);
  if (key !== lastKey) {
    setLastKey(key);
    setNote("");
  }
  return (
    <Modal
      open={!!record}
      onClose={onClose}
      size="sm"
      icon={CheckCircle2}
      tone="success"
      title="Resolve this record"
      description="Describe the outcome and any action taken. This closes the record and keeps it on file."
      footer={
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button
            loading={busy}
            onClick={async () => {
              if (!note.trim()) return;
              setBusy(true);
              await onConfirm(note.trim());
              setBusy(false);
            }}
          >
            Resolve record
          </Button>
        </ModalActions>
      }
    >
      <Field label="Resolution / action taken" required htmlFor="resolve-note">
        <Textarea id="resolve-note" rows={4} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} placeholder="Coaching completed, expectations restated, reviewed at the next evaluation…" />
      </Field>
      {record && <p className="mt-3 text-xs text-subtle">“{record.title}”</p>}
    </Modal>
  );
}
