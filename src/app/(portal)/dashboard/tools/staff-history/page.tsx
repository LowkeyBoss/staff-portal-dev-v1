"use client";

import { useCallback, useMemo, useState } from "react";
import { Archive, ArchiveRestore, CalendarClock, History as HistoryIcon, Pencil, Plus, Search, Sparkles, Trash2 } from "lucide-react";
import type { StaffHistoryEntry } from "@/lib/staff-history";
import {
  compareHistoryNewestFirst, defaultIconForEventType, historyTypeMeta, matchesHistoryQuery, STAFF_HISTORY_EVENT_TYPES,
  type StaffHistoryEventType,
} from "@/lib/staff-history";
import type { IconName } from "@/config/icons";
import { ICONS } from "@/config/icons";
import { staffHistoryService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { ToolPage } from "@/components/domain/tool-page";
import { RequirePermission, Can } from "@/components/domain/require-permission";
import { StaffSelect } from "@/components/domain/staff-select";
import { StaffHistoryTimeline } from "@/components/domain/staff-history-timeline";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu, type SelectOption } from "@/components/ui/select-menu";
import { Modal, ModalActions, ModalSection, ConfirmDialog } from "@/components/ui/modal";
import { SearchInput, FilterChips } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { cn, formatDate, formatRelative, titleCase } from "@/lib/utils";

export default function StaffHistoryPage() {
  return (
    <RequirePermission permission="view:staff_history">
      <StaffHistoryTool />
    </RequirePermission>
  );
}

/** Every icon in the shared registry is selectable; the event type supplies a default. */
const ICON_OPTIONS: SelectOption<string>[] = Object.keys(ICONS).map((key) => ({
  value: key,
  label: titleCase(key),
  icon: key as IconName,
  keywords: key,
}));

const ICON_DEFAULT = "__default__";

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

interface Draft {
  staffId: string;
  eventType: StaffHistoryEventType;
  title: string;
  description: string;
  icon: string;
  date: string;
  time: string;
  hasTime: boolean;
  reference: string;
}

function draftFrom(entry: StaffHistoryEntry | null, staffId: string): Draft {
  if (!entry) {
    const now = new Date().toISOString();
    return {
      staffId,
      eventType: "staff_milestone",
      title: "",
      description: "",
      icon: ICON_DEFAULT,
      date: toDateInput(now),
      time: "",
      hasTime: false,
      reference: "",
    };
  }
  return {
    staffId: entry.staffId,
    eventType: entry.eventType,
    title: entry.title,
    description: entry.description,
    icon: entry.icon ?? ICON_DEFAULT,
    date: toDateInput(entry.occurredAt),
    time: entry.hasTime ? toTimeInput(entry.occurredAt) : "",
    hasTime: entry.hasTime,
    reference: entry.reference ?? "",
  };
}

function StaffHistoryTool() {
  const { can, user } = useAuth();
  const toast = useToast();
  const { staff } = useStaffDirectory();
  const nameOf = useCallback((id: string | null) => (id ? staff.find((s) => s.id === id)?.displayName ?? id : null), [staff]);

  const [staffId, setStaffId] = useState("");
  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<StaffHistoryEventType | "all">("all");
  const [archiveFilter, setArchiveFilter] = useState<"active" | "archived" | "all">("active");

  const [editing, setEditing] = useState<StaffHistoryEntry | "new" | null>(null);
  const [confirming, setConfirming] = useState<{ action: "archive" | "unarchive" | "delete"; entry: StaffHistoryEntry } | null>(null);
  const [busy, setBusy] = useState(false);

  const canCreate = can("create:staff_history");
  const canEdit = can("edit:staff_history");
  const canManageOthers = can("manage:staff_history");
  const canDelete = can("delete:staff_history");
  /** Without the "manage other staff" grant, only your own timeline is editable. */
  const canWriteThisTimeline = !staffId || staffId === user?.id || canManageOthers;

  const { data, loading, error, reload } = useAsync(
    () => staffHistoryService.list({ includeArchived: true }),
    [],
    { key: "staff-history:all" },
  );

  const entries = useMemo(() => [...(data ?? [])].sort(compareHistoryNewestFirst), [data]);
  const timeline = useMemo(
    () => (staffId ? entries.filter((entry) => entry.staffId === staffId) : []),
    [entries, staffId],
  );

  const filtered = useMemo(() => {
    return timeline.filter((entry) => {
      if (typeFilter !== "all" && entry.eventType !== typeFilter) return false;
      if (archiveFilter === "active" && entry.archivedAt) return false;
      if (archiveFilter === "archived" && !entry.archivedAt) return false;
      return matchesHistoryQuery(entry, query);
    });
    // The shared comparator keeps the manager and the profile in the same order.
  }, [timeline, typeFilter, archiveFilter, query]);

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

  return (
    <ToolPage
      title="Staff History"
      description="The chronological story of every staff member — joining, applications, promotions, awards and departures. Always ordered newest to oldest, and shown exactly like this on their profile."
      icon={HistoryIcon}
      actions={
        <Can permission="create:staff_history">
          <Button
            leftIcon={<Plus className="h-4 w-4" />}
            disabled={!staffId || !canWriteThisTimeline}
            onClick={() => setEditing("new")}
          >
            Add event
          </Button>
        </Can>
      }
    >
      <Card className="mb-5">
        <div className="grid gap-3 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)_minmax(0,220px)]">
          <Field label="Staff member" htmlFor="history-staff">
            <StaffSelect value={staffId} onChange={setStaffId} includeNone noneLabel="Select a staff member…" ariaLabel="Choose a staff member" />
          </Field>
          <SearchInput value={query} onChange={setQuery} placeholder="Search title, description, reference…" ariaLabel="Search history events" />
          <SelectMenu
            value={typeFilter}
            onChange={(value) => setTypeFilter(value as StaffHistoryEventType | "all")}
            ariaLabel="Filter by event type"
            options={[{ value: "all", label: "All event types" }, ...STAFF_HISTORY_EVENT_TYPES.map((t) => ({ value: t.id, label: t.label, group: t.group }))] as SelectOption<StaffHistoryEventType | "all">[]}
            searchable
          />
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <FilterChips
            ariaLabel="Filter archived events"
            value={archiveFilter}
            onChange={(value) => setArchiveFilter(value as "active" | "archived" | "all")}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
              { value: "all", label: "Everything" },
            ]}
          />
          {staffId && (
            <p className="text-xs text-subtle">
              {filtered.length} of {timeline.length} {timeline.length === 1 ? "event" : "events"} shown · newest first
            </p>
          )}
          {staffId && !canWriteThisTimeline && (
            <Badge tone="warning" size="sm">Read-only — you can manage your own history</Badge>
          )}
        </div>
      </Card>

      {!staffId ? (
        <EmptyState
          icon={HistoryIcon}
          title="Choose a staff member"
          description="Pick anyone on the team to see their complete history timeline, add events and preview how their profile reads."
        />
      ) : error ? (
        <ErrorState title="History is unavailable" description={error} onRetry={reload} />
      ) : loading && !data ? (
        <SkeletonList rows={5} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,380px)]">
          <Card>
            <div className="mb-4 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-accent" aria-hidden />
              <h2 className="text-sm font-semibold text-fg">Profile timeline preview</h2>
              <span className="text-xs text-subtle">— exactly what visitors see</span>
            </div>
            <StaffHistoryTimeline
              entries={filtered}
              showArchived={archiveFilter !== "active"}
              actorName={nameOf}
              empty={
                <EmptyState
                  compact
                  icon={CalendarClock}
                  title="No events yet"
                  description="Add the first event to start this member's history."
                />
              }
            />
          </Card>

          <div className="space-y-3">
            <h2 className="text-sm font-semibold text-fg">Manage events</h2>
            {filtered.length === 0 ? (
              <EmptyState compact icon={Search} title="Nothing to manage" description="No events match the current filters." />
            ) : (
              filtered.map((entry) => (
                <EventCard
                  key={entry.id}
                  entry={entry}
                  canEdit={canEdit && canWriteThisTimeline}
                  canArchive={canEdit && canWriteThisTimeline}
                  canDelete={canDelete && canWriteThisTimeline}
                  busy={busy}
                  onEdit={() => setEditing(entry)}
                  onArchive={(action) => setConfirming({ action, entry })}
                />
              ))
            )}
          </div>
        </div>
      )}

      <EventEditor
        open={editing !== null}
        entry={editing === "new" ? null : editing}
        defaultStaffId={staffId}
        onClose={() => setEditing(null)}
        busy={busy}
        onSave={async (input, id) => {
          await run(
            () => (id ? staffHistoryService.update(id, input) : staffHistoryService.create(input)),
            id ? "History event updated" : "History event added",
          );
          setEditing(null);
        }}
      />

      <ConfirmDialog
        open={confirming !== null}
        onClose={() => setConfirming(null)}
        variant={confirming?.action === "delete" ? "danger" : "warning"}
        confirmLabel={confirming?.action === "delete" ? "Delete permanently" : confirming?.action === "archive" ? "Archive event" : "Restore event"}
        title={
          confirming?.action === "delete"
            ? "Delete this history event?"
            : confirming?.action === "archive"
              ? "Archive this history event?"
              : "Restore this history event?"
        }
        description={
          confirming?.action === "delete"
            ? "The event is removed from the timeline entirely. Archiving keeps the record while hiding it from the profile."
            : confirming?.action === "archive"
              ? "Archived events disappear from the profile timeline but stay available here."
              : "The event returns to the profile timeline."
        }
        loading={busy}
        onConfirm={async () => {
          const target = confirming;
          setConfirming(null);
          if (!target) return;
          await run(
            () => target.action === "delete"
              ? staffHistoryService.remove(target.entry.id)
              : target.action === "archive"
                ? staffHistoryService.archive(target.entry.id)
                : staffHistoryService.unarchive(target.entry.id),
            target.action === "delete" ? "Event deleted" : target.action === "archive" ? "Event archived" : "Event restored",
          );
        }}
      >
        {confirming ? <>“{confirming.entry.title}” — {formatDate(confirming.entry.occurredAt, "medium")}</> : null}
      </ConfirmDialog>
    </ToolPage>
  );
}

/* ------------------------------------------------------------------ */
/*  Manage card                                                        */
/* ------------------------------------------------------------------ */

function EventCard({
  entry, canEdit, canArchive, canDelete, busy, onEdit, onArchive,
}: {
  entry: StaffHistoryEntry;
  canEdit: boolean;
  canArchive: boolean;
  canDelete: boolean;
  busy: boolean;
  onEdit(): void;
  onArchive(action: "archive" | "unarchive" | "delete"): void;
}) {
  const meta = historyTypeMeta(entry.eventType);
  return (
    <div className={cn("rounded-2xl border border-border bg-surface p-3.5 transition hover:border-border-strong", entry.archivedAt && "opacity-70")}>
      <div className="flex items-start gap-3">
        <span
          className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
          style={{ background: `color-mix(in oklab, ${meta.hex} 16%, transparent)`, color: meta.hex }}
          aria-hidden
        >
          <MetaIcon name={entry.icon ?? meta.icon} className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-fg">{entry.title}</p>
          <p className="mt-0.5 text-xs text-subtle">
            {meta.label} · {formatDate(entry.occurredAt, "medium")}
            {entry.hasTime ? ` · ${new Date(entry.occurredAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : ""}
          </p>
          {entry.archivedAt && <Badge tone="neutral" size="sm" className="mt-1.5">Archived</Badge>}
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {canEdit && <Button size="xs" variant="ghost" onClick={onEdit} disabled={busy} aria-label="Edit event"><Pencil className="h-3.5 w-3.5" /></Button>}
          {canArchive && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onArchive(entry.archivedAt ? "unarchive" : "archive")}
              disabled={busy}
              aria-label={entry.archivedAt ? "Restore event" : "Archive event"}
            >
              {entry.archivedAt ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />}
            </Button>
          )}
          {canDelete && (
            <Button
              size="xs"
              variant="ghost"
              onClick={() => onArchive("delete")}
              disabled={busy}
              aria-label="Delete event"
              className="text-danger hover:bg-danger/10 hover:text-danger"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Create / edit                                                      */
/* ------------------------------------------------------------------ */

function EventEditor({
  open, entry, defaultStaffId, onClose, onSave, busy,
}: {
  open: boolean;
  entry: StaffHistoryEntry | null;
  defaultStaffId: string;
  onClose(): void;
  onSave(input: Parameters<typeof staffHistoryService.create>[0], id?: string): Promise<void>;
  busy: boolean;
}) {
  const [draft, setDraft] = useState<Draft>(() => draftFrom(entry, defaultStaffId));
  const [lastKey, setLastKey] = useState<string | null>(entry?.id ?? null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const key = entry?.id ?? "__new__";
  if (key !== lastKey) {
    setLastKey(key);
    setDraft(draftFrom(entry, defaultStaffId));
    setError(null);
  }

  const set = <K extends keyof Draft>(field: K, value: Draft[K]) => setDraft((d) => ({ ...d, [field]: value }));
  const meta = historyTypeMeta(draft.eventType);
  const resolvedIcon = draft.icon === ICON_DEFAULT ? meta.icon : (draft.icon as IconName);

  const submit = async () => {
    if (!draft.staffId) return setError("Choose the staff member this event belongs to.");
    if (!draft.title.trim()) return setError("Give the event a short title.");
    setError(null);
    setSaving(true);
    await onSave({
      staffId: draft.staffId,
      eventType: draft.eventType,
      title: draft.title.trim(),
      description: draft.description.trim(),
      icon: draft.icon === ICON_DEFAULT ? null : draft.icon,
      occurredAt: combine(draft.date, draft.hasTime ? draft.time : "") ?? new Date().toISOString(),
      hasTime: draft.hasTime && !!draft.time,
      reference: draft.reference.trim() || null,
    }, entry?.id);
    setSaving(false);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      icon={HistoryIcon}
      eyebrow={entry ? "Edit event" : "New history event"}
      title={entry ? "Edit history event" : "Add a history event"}
      description="History appears on the member's profile timeline, newest first. Everything you set here is exactly what the timeline shows."
      footer={
        <ModalActions>
          <Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button loading={saving || busy} onClick={() => void submit()}>{entry ? "Save changes" : "Add event"}</Button>
        </ModalActions>
      }
    >
      <div className="space-y-6">
        <ModalSection title="Event">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Staff member" required>
              <StaffSelect value={draft.staffId} onChange={(value) => set("staffId", value)} ariaLabel="Staff member" />
            </Field>
            <Field label="Event type" required>
              <SelectMenu
                value={draft.eventType}
                onChange={(value) => set("eventType", value as StaffHistoryEventType)}
                ariaLabel="Event type"
                options={STAFF_HISTORY_EVENT_TYPES.map((t) => ({ value: t.id, label: t.label, description: t.description, group: t.group })) as SelectOption<StaffHistoryEventType>[]}
                searchable
              />
            </Field>
          </div>
          <Field label="Title" required htmlFor="history-title" hint="Shown in bold on the timeline.">
            <Input
              id="history-title"
              value={draft.title}
              onChange={(e) => set("title", e.target.value)}
              maxLength={140}
              placeholder={meta.label}
            />
          </Field>
          <Field label="Description" htmlFor="history-description">
            <Textarea id="history-description" rows={4} value={draft.description} onChange={(e) => set("description", e.target.value)} maxLength={2000} />
          </Field>
        </ModalSection>

        <ModalSection title="Date and time">
          <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
            <Field label="Date" required htmlFor="history-date">
              <Input id="history-date" type="date" value={draft.date} onChange={(e) => set("date", e.target.value)} />
            </Field>
            <Field label="Time" htmlFor="history-time" hint={draft.hasTime ? undefined : "Only tick this when the real time is known."}>
              <Input id="history-time" type="time" value={draft.time} onChange={(e) => set("time", e.target.value)} disabled={!draft.hasTime} />
            </Field>
            <label className="flex h-10 items-center gap-2 text-sm text-muted">
              <input type="checkbox" checked={draft.hasTime} onChange={(e) => set("hasTime", e.target.checked)} className="h-4 w-4 rounded border-border" />
              Time is known
            </label>
          </div>
          <p className="text-xs text-subtle">
            Events sort by this moment, newest first. Two events at the same moment keep a stable order.
          </p>
        </ModalSection>

        <ModalSection title="Icon" description="Choose any icon, or keep the default for the event type.">
          <div className="flex items-center gap-3">
            <span
              className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl"
              style={{ background: `color-mix(in oklab, ${meta.hex} 16%, transparent)`, color: meta.hex }}
              aria-hidden
            >
              <MetaIcon name={resolvedIcon} className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <SelectMenu
                value={draft.icon}
                onChange={(value) => set("icon", value)}
                ariaLabel="Timeline icon"
                options={[
                  { value: ICON_DEFAULT, label: `Default for ${meta.label}`, icon: meta.icon, description: "Follows the event type" },
                  ...ICON_OPTIONS,
                ]}
                searchable
                searchPlaceholder="Search icons…"
              />
            </div>
          </div>
        </ModalSection>

        <ModalSection title="Reference" description="Optional internal reference such as a ticket, thread or document id.">
          <Field label="Reference" htmlFor="history-reference">
            <Input id="history-reference" value={draft.reference} onChange={(e) => set("reference", e.target.value)} maxLength={160} placeholder="Optional" />
          </Field>
          {entry && (
            <p className="text-xs text-subtle">
              Created {formatDate(entry.createdAt, "long")} · last updated {formatRelative(entry.updatedAt)}
            </p>
          )}
        </ModalSection>

        {error && <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">{error}</p>}
      </div>
    </Modal>
  );
}
