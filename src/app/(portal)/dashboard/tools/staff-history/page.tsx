"use client";
import {canonicalDate,dayKey} from "@/lib/dates";

import { useMemo, useState, type FormEvent } from "react";
import { Archive, Clock3, Eye, History, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { StaffHistoryTimeline, historyTitle } from "@/components/domain/staff-history-timeline";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { MetaIcon } from "@/components/ui/icon";
import { timelineDateLabel } from "@/components/ui/timeline";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { HISTORY_TYPES, newestHistoryFirst, type HistoryInput } from "@/lib/staff-governance";
import type { HistoryEvent, HistoryEventType, StaffMember } from "@/lib/types";
import { ICONS, type IconName } from "@/config/icons";
import { useAuth } from "@/providers/auth-provider";
import { staffHistoryManagerService, staffService } from "@/services";
import { useToast } from "@/components/ui/toast";

const types = Object.entries(HISTORY_TYPES) as [HistoryEventType, typeof HISTORY_TYPES[HistoryEventType]][];
const localDateTime = (value: string) => {
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
};
const today = () => localDateTime(new Date().toISOString()).slice(0, 10);

/** "historyPromotion" → "History promotion" — readable names, never raw keys. */
function iconLabel(key: string): string {
  const words = key.replace(/([A-Z])/g, " $1").trim().toLowerCase().split(/\s+/);
  return words.map((word, index) => (index === 0 ? word.charAt(0).toUpperCase() + word.slice(1) : word)).join(" ");
}
/** Group the flat registry by its prefix ("history", "rank", …) for quick browsing. */
function iconGroup(key: string): string {
  const prefix = /^[a-z]+?(?=[A-Z])/.exec(key)?.[0] ?? "misc";
  return iconLabel(prefix);
}
const iconOptions: SelectOption<IconName>[] = (Object.keys(ICONS) as IconName[])
  .map((value) => ({ value, label: iconLabel(value), icon: value, group: iconGroup(value), keywords: value }));

export default function StaffHistoryPage() {
  return <RequirePermission permission="view:staff_history"><HistoryManager /></RequirePermission>;
}

function HistoryManager() {
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const [staffId, setStaffId] = useState("");
  const [type, setType] = useState("");
  const [q, setQ] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const query = useDebouncedValue(q, 220);
  const { data: staff } = useAsync(() => staffService.list({ includeTerminated: true }), [], { key: "staff-history:targets" });
  const { data, error, loading, reload } = useAsync(() => staffHistoryManagerService.list({ staffId, type, q: query, includeArchived: showArchived && can("archive:staff_history") }), [staffId, type, query, showArchived, can]);
  const [editing, setEditing] = useState<HistoryEvent | "new" | null>(null);
  const [preview, setPreview] = useState(false);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const [previewSequence, setPreviewSequence] = useState(0);
  const [deleting, setDeleting] = useState<HistoryEvent | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const name = (id: string) => staff?.find((person) => person.id === id)?.displayName ?? id;
  const staffOptions = useMemo<SelectOption[]>(() => [
    { value: "", label: "All staff" },
    ...(staff ?? []).map((person) => ({ value: person.id, label: person.displayName, description: person.modId })),
  ], [staff]);
  const typeOptions = useMemo<SelectOption[]>(() => [
    { value: "", label: "All types" },
    ...types.map(([key, meta]) => ({ value: key, label: meta.label, icon: meta.icon })),
  ], []);

  const run = async (id: string, operation: () => Promise<unknown>, label: string) => {
    setBusyId(id); setActionError(null);
    try { await operation(); reload(); setDeleting(null); toast.success(label); }
    catch (cause) { setActionError(cause instanceof Error ? cause.message : "Unable to update this event."); }
    finally { setBusyId(null); }
  };

  return <ToolPage title="Staff History Manager" icon={History}
    description="Manage the dated milestones that appear on staff profiles. This timeline contains no private Staff Records; events always sort by their actual date and time."
    actions={<>
      {staffId && <Button variant="secondary" leftIcon={<Eye className="h-4 w-4" />} onClick={() => { setPreviewId(staffId); setPreviewSequence((n) => n + 1); setPreview(true); }}>Preview profile timeline</Button>}
      {can("create:staff_history") && !readOnly && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditing("new")}>New event</Button>}
    </>}>
    <Card className="mb-5" padding="sm">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Field label="Search" htmlFor="sh-query"><Input id="sh-query" value={q} onChange={(event) => setQ(event.target.value)} placeholder="Title or description…" leftIcon={<Search className="h-4 w-4" />} /></Field>
        <Field label="Staff member" htmlFor="sh-staff">
          <SelectMenu id="sh-staff" ariaLabel="Staff member" value={staffId} onChange={setStaffId} options={staffOptions} />
        </Field>
        <Field label="Event type" htmlFor="sh-type">
          <SelectMenu id="sh-type" ariaLabel="Event type" value={type} onChange={setType} options={typeOptions} />
        </Field>
      </div>
      {can("archive:staff_history") && <label className="mt-4 inline-flex items-center gap-2 text-sm text-muted"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[var(--accent)]" /> Include archived events</label>}
    </Card>
    {error && <ErrorState compact description={error} onRetry={reload} className="mb-4" />}
    {loading && !data ? <Skeleton className="h-32 w-full rounded-2xl" /> : !data?.length ? <EmptyState icon={History} title="No matching history" description="Create a dated event, or adjust the filters." /> : (
      <div className="space-y-3" aria-label="Staff history events">
        {newestHistoryFirst(data).map((event) => <Card key={event.id} padding="sm" className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2"><Badge size="sm" tone={event.archivedAt ? "neutral" : "accent"}>{event.archivedAt ? "Archived" : HISTORY_TYPES[event.type]?.label ?? "Milestone"}</Badge><span className="text-xs text-subtle">{name(event.staffId)}</span></div>
            <h2 className="mt-2 font-semibold text-fg">{event.title || historyTitle(event.type, event.from, event.to)}</h2>
            <p className="line-clamp-2 text-sm text-muted">{event.description ?? event.note}</p>
            <p className="mt-1 flex items-center gap-1.5 text-xs text-subtle"><Clock3 className="h-3.5 w-3.5" />{timelineDateLabel({ date: event.date, showTime: event.timeKnown ?? true })}{event.actorId && ` · by ${name(event.actorId)}`}</p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {can("edit:staff_history") && !readOnly && !event.archivedAt && <Button size="sm" variant="secondary" leftIcon={<Pencil className="h-4 w-4" />} onClick={() => setEditing(event)}>Edit</Button>}
            {can("archive:staff_history") && !readOnly && <Button size="sm" variant="secondary" leftIcon={event.archivedAt ? <RotateCcw className="h-4 w-4" /> : <Archive className="h-4 w-4" />} loading={busyId === event.id} onClick={() => void run(event.id, () => event.archivedAt ? staffHistoryManagerService.restore(event.id) : staffHistoryManagerService.archive(event.id), event.archivedAt ? "Event restored" : "Event archived")}>{event.archivedAt ? "Restore" : "Archive"}</Button>}
            {can("delete:staff_history") && !readOnly && <Button size="sm" variant="danger" leftIcon={<Trash2 className="h-4 w-4" />} onClick={() => setDeleting(event)}>Delete</Button>}
          </div>
        </Card>)}
      </div>
    )}
    {actionError && !deleting && <p role="alert" className="mt-4 text-sm text-danger">{actionError}</p>}
    {previewId && <ProfileTimelinePreview key={`${previewId}:${previewSequence}`} open={preview} staffId={previewId} name={name(previewId)} nameOf={name} onClose={() => setPreview(false)} />}
    {editing && <EventEditor event={editing === "new" ? null : editing} staff={staff ?? []} defaultStaffId={staffId} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); reload(); toast.success("History event saved"); }} />}
    <ConfirmDialog open={!!deleting} loading={busyId === deleting?.id} title={`Delete ${deleting?.title ?? "this event"}?`} description={actionError ?? "The event disappears permanently from the staff profile. The deletion is audited."} variant="danger" confirmLabel="Delete event" onClose={() => { setDeleting(null); setActionError(null); }} onConfirm={() => { if (deleting) return run(deleting.id, () => staffHistoryManagerService.remove(deleting.id), "Event deleted"); }} />
  </ToolPage>;
}

/** Separate, unfiltered query: list search/type filters must never truncate the profile preview. */
function ProfileTimelinePreview({ open, staffId, name, nameOf, onClose }: {
  open: boolean; staffId: string; name: string; nameOf(id: string): string; onClose(): void;
}) {
  const { data, loading, error, reload } = useAsync(() => staffHistoryManagerService.list({ staffId }), [staffId]);
  const events = data ? newestHistoryFirst(data.filter((event) => !event.archivedAt)) : [];
  return <Modal open={open} onClose={onClose} title={`Profile timeline · ${name}`} description="Exact profile renderer · newest event first · archived events hidden" size="lg">
    {loading && !data ? <p role="status" className="flex items-center gap-2 text-sm text-muted"><span className="h-4 w-4 animate-spin rounded-full border-2 border-border-strong border-t-accent motion-reduce:animate-none" aria-hidden />Loading full timeline</p>
      : error ? <ErrorState compact description={error} onRetry={reload} />
      : events.length ? <StaffHistoryTimeline events={events} nameOf={nameOf} />
      : <EmptyState icon={History} title="No visible events" description="Archived events do not appear on profiles." />}
  </Modal>;
}

function EventEditor({ event, staff, defaultStaffId, onClose, onSaved }: { event: HistoryEvent | null; staff: StaffMember[]; defaultStaffId: string; onClose(): void; onSaved(): void }) {
  const [staffId, setStaffId] = useState(event?.staffId ?? defaultStaffId);
  const [type, setType] = useState<HistoryEventType>(event?.type ?? "joined_server");
  const [title, setTitle] = useState(event?.title ?? (event ? historyTitle(event.type, event.from, event.to) : ""));
  const [description, setDescription] = useState(event?.description ?? event?.note ?? "");
  const [icon, setIcon] = useState<IconName>(event?.icon ?? HISTORY_TYPES[event?.type ?? "joined_server"].icon);
  const [date, setDate] = useState(event?.timeKnown === false ? dayKey(event.date) : event ? localDateTime(event.date).slice(0, 10) : today());
  const [time, setTime] = useState(event?.timeKnown === false ? "" : event ? localDateTime(event.date).slice(11, 16) : "");
  const [reference, setReference] = useState(event?.reference ?? "");
  const [metadata, setMetadata] = useState(event?.metadata ? JSON.stringify(event.metadata, null, 2) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError(null);
    if (!staffId || !date || !title.trim()) return setError("Choose a member and enter the event title and date.");
    setBusy(true);
    try {
      const parsed = metadata.trim() ? JSON.parse(metadata) as Record<string, string> : null;
      const input: HistoryInput = { staffId, type, title, description, icon, date: time ? new Date(`${date}T${time}:00`).toISOString() : canonicalDate(date,"YYYY-MM-DD")!,
        timeKnown: !!time, reference: reference || null, metadata: parsed };
      if (event) await staffHistoryManagerService.edit(event.id, input);
      else await staffHistoryManagerService.create(input);
      onSaved();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Unable to save the event."); setBusy(false); }
  };

  return <Modal open onClose={onClose} closeDisabled={busy} title={event ? "Edit staff history" : "New staff history event"} description="Public milestone on the staff profile · never a private Staff Record" size="lg" error={error}
    footer={<><Button variant="ghost" disabled={busy} onClick={onClose}>Cancel</Button><Button type="submit" form="history-editor" loading={busy}>{event ? "Save event" : "Create event"}</Button></>}>
    <form id="history-editor" className="space-y-4" onSubmit={submit}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Staff member" htmlFor="sh-edit-staff" required>
          <SelectMenu id="sh-edit-staff" ariaLabel="Staff member" value={staffId} onChange={setStaffId}
            options={staff.map((person) => ({ value: person.id, label: person.displayName, description: person.modId }))} />
        </Field>
        <Field label="Event type" htmlFor="sh-edit-type" required>
          <SelectMenu<HistoryEventType> id="sh-edit-type" ariaLabel="Event type" value={type}
            onChange={(next) => { setType(next); setIcon(HISTORY_TYPES[next].icon); }}
            options={types.map(([key, meta]) => ({ value: key, label: meta.label, icon: meta.icon }))} />
        </Field>
      </div>
      <Field label="Title" htmlFor="sh-edit-title" required><Input id="sh-edit-title" value={title} maxLength={140} onChange={(e) => setTitle(e.target.value)} /></Field>
      <Field label="Description (optional)" htmlFor="sh-edit-description"><Textarea id="sh-edit-description" rows={3} value={description} maxLength={4000} onChange={(e) => setDescription(e.target.value)} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Event date" htmlFor="sh-edit-date" required><Input id="sh-edit-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        <Field label="Time (optional)" htmlFor="sh-edit-time" hint="Leave blank when not known."><Input id="sh-edit-time" type="time" value={time} onChange={(e) => setTime(e.target.value)} /></Field>
        <Field label="Timeline icon" htmlFor="sh-edit-icon" hint="Any icon from the dashboard library.">
          <SelectMenu<IconName> id="sh-edit-icon" ariaLabel="Timeline icon" value={icon} onChange={setIcon} options={iconOptions} searchPlaceholder="Search icons…" />
        </Field>
      </div>
      <Field label="Reference (optional)" htmlFor="sh-edit-reference"><Input id="sh-edit-reference" value={reference} maxLength={500} onChange={(e) => setReference(e.target.value)} placeholder="Award, training, or application reference" /></Field>
      <Field label="Metadata (optional JSON)" htmlFor="sh-edit-meta" hint="Object of short text key/value pairs for internal reference; not shown in the profile timeline."><Textarea id="sh-edit-meta" value={metadata} onChange={(e) => setMetadata(e.target.value)} rows={2} placeholder='{"award": "Monthly recognition"}' /></Field>
    </form>
  </Modal>;
}
