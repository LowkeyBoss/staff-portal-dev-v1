"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarCog, CalendarPlus, CalendarX2, Clock, Copy, MapPin, Pencil, Trash2 } from "lucide-react";
import { calendarService } from "@/services";
import type { CalendarEvent, CalendarEventType } from "@/lib/types";
import type { CalendarEventInput } from "@/services/types";
import { EVENT_TYPE_META } from "@/config/event-meta";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useToast } from "@/components/ui/toast";
import { cn, dateInputValue, formatDate, formatInTimeZone, timeInputValue, zonedTimeToUtc } from "@/lib/utils";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { StaffSelect } from "@/components/domain/staff-select";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { SelectMenu } from "@/components/ui/select-menu";
import { Tabs } from "@/components/ui/tabs";
import { SearchInput } from "@/components/ui/controls";
import { EventTypeBadge } from "@/components/domain/badges";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { Avatar } from "@/components/ui/avatar";
import { FIELD } from "@/components/domain/document-editor";

/**
 * Calendar Manager.
 *
 * Creates and maintains the events shown on the existing Staff Calendar. The
 * category list is EVENT_TYPE_META — the same map the calendar renders — so a
 * category created here can never display differently there. Times are entered
 * in the manager's own profile timezone and stored as absolute instants.
 */
export default function CalendarManagerPage() {
  return (
    <RequirePermission permission="view:calendar_manager">
      <CalendarManager />
    </RequirePermission>
  );
}

type Bucket = "upcoming" | "past" | "archived";

function CalendarManager() {
  const { can } = useAuth();
  const me = useCurrentUser();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const canManage = can("manage:calendar_events");

  const { data, loading, error, reload } = useAsync(() => calendarService.listEvents("manage"), [], { key: "admin:calendar-events" });
  const [bucket, setBucket] = useState<Bucket>("upcoming");
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<{ event: CalendarEvent | null } | null>(null);
  const [deleting, setDeleting] = useState<CalendarEvent | null>(null);

  const refresh = useCallback(() => {
    invalidateAsyncCache("admin:calendar-events");
    invalidateAsyncCache("calendar:events");
    reload();
  }, [reload]);

  // Snapshot "now" once per mount; buckets don't need to track the clock.
  const today = useMemo(() => new Date(), []);
  const nowTs = today.getTime();
  const events = useMemo(() => {
    const now = nowTs;
    const all = data ?? [];
    const inBucket = all.filter((e) => {
      if (bucket === "archived") return !!e.archivedAt;
      if (e.archivedAt) return false;
      return bucket === "upcoming" ? new Date(e.start).getTime() >= now - 86_400_000 : new Date(e.start).getTime() < now - 86_400_000;
    });
    const q = query.trim().toLowerCase();
    const matched = q ? inBucket.filter((e) => `${e.title} ${e.description} ${e.location ?? ""}`.toLowerCase().includes(q)) : inBucket;
    // Upcoming soonest-first; past most-recent-first.
    return matched.sort((a, b) => (bucket === "past" ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start)));
  }, [data, bucket, query, nowTs]);

  const counts = useMemo(() => {
    const now = nowTs;
    const all = data ?? [];
    return {
      upcoming: all.filter((e) => !e.archivedAt && new Date(e.start).getTime() >= now - 86_400_000).length,
      past: all.filter((e) => !e.archivedAt && new Date(e.start).getTime() < now - 86_400_000).length,
      archived: all.filter((e) => !!e.archivedAt).length,
    };
  }, [data, nowTs]);

  const mutate = async (fn: () => Promise<unknown>, success: string) => {
    try {
      await fn();
      toast.success(success);
      refresh();
    } catch (e) {
      toast.error("Something went wrong", e instanceof Error ? e.message : undefined);
    }
  };

  const duplicate = (event: CalendarEvent) => {
    setEditor({
      event: null,
    });
    // Pre-fill the create form with the event's values one week later.
    const week = new Date(new Date(event.start).getTime() + 7 * 86_400_000);
    setEditor({
      event: {
        ...event,
        id: "",
        title: `${event.title} (copy)`,
        start: week.toISOString(),
        end: event.end ? new Date(new Date(event.end).getTime() + 7 * 86_400_000).toISOString() : null,
        archivedAt: null,
      },
    });
  };

  return (
    <ToolPage
      title="Calendar Manager"
      description={`Create and maintain the events on the Staff Calendar. Times are entered in your timezone (${me.timezone || "browser default"}) and shown to each reader in theirs.`}
      icon={CalendarCog}
      actions={
        canManage ? (
          <Button variant="primary" size="sm" leftIcon={<CalendarPlus className="h-4 w-4" />} onClick={() => setEditor({ event: null })}>
            New event
          </Button>
        ) : undefined
      }
    >
      <Tabs<Bucket>
        variant="pills"
        ariaLabel="Event lists"
        value={bucket}
        onChange={setBucket}
        className="mb-4 w-fit"
        items={[
          { value: "upcoming", label: `Upcoming (${counts.upcoming})` },
          { value: "past", label: `Past (${counts.past})` },
          { value: "archived", label: `Archived (${counts.archived})` },
        ]}
      />

      {loading ? (
        <SkeletonList rows={8} />
      ) : error ? (
        <ErrorState description={error} onRetry={reload} />
      ) : (
        <>
          <SearchInput value={query} onChange={setQuery} placeholder="Search events…" className="mb-4 sm:w-72" />
          {events.length === 0 ? (
            <EmptyState
              icon={CalendarX2}
              title={bucket === "archived" ? "Nothing archived" : "No events here"}
              description={bucket === "upcoming" ? "Create the next meeting, evaluation window or server event." : undefined}
            />
          ) : (
            <ol className="space-y-2">
              {events.map((event) => {
                const meta = EVENT_TYPE_META[event.type];
                const related = event.relatedStaffId ? get(event.relatedStaffId) : null;
                return (
                  <li key={event.id} className="flex items-start gap-3 rounded-xl border border-border bg-surface p-3.5">
                    <span
                      className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl"
                      style={{ background: `color-mix(in oklab, ${meta.hex} 16%, transparent)`, color: meta.hex }}
                    >
                      <MetaIcon name={meta.icon} className="h-4.5 w-4.5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-fg">{event.title}</span>
                        <EventTypeBadge type={event.type} size="sm" />
                        {event.archivedAt ? <Badge tone="neutral" size="sm">Archived</Badge> : null}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
                        <span>{formatInTimeZone(event.start, me.timezone, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}</span>
                        <span className="flex items-center gap-1">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {event.allDay
                            ? "All day"
                            : `${formatInTimeZone(event.start, me.timezone, { hour: "numeric", minute: "2-digit", timeZoneName: "short" })}${event.end ? ` – ${formatInTimeZone(event.end, me.timezone, { hour: "numeric", minute: "2-digit" })}` : ""}`}
                        </span>
                        {event.location ? (
                          <span className="flex items-center gap-1">
                            <MapPin className="h-3 w-3" aria-hidden="true" />
                            {event.location}
                          </span>
                        ) : null}
                        {related ? (
                          <span className="flex items-center gap-1">
                            <Avatar name={related.displayName} src={related.avatar} size="xs" />
                            {related.displayName}
                          </span>
                        ) : null}
                      </p>
                      {event.description ? <p className="mt-1.5 line-clamp-2 text-xs leading-5 text-muted">{event.description}</p> : null}
                    </div>
                    {canManage ? (
                      <div className="flex shrink-0 items-center gap-0.5">
                        <Button variant="ghost" size="icon-sm" aria-label={`Edit ${event.title}`} title="Edit" onClick={() => setEditor({ event })}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon-sm" aria-label={`Duplicate ${event.title}`} title="Duplicate one week later" onClick={() => duplicate(event)}>
                          <Copy className="h-4 w-4" />
                        </Button>
                        {event.archivedAt ? (
                          <Button variant="ghost" size="sm" onClick={() => void mutate(() => calendarService.setEventArchived(event.id, false), "Event restored")}>
                            Restore
                          </Button>
                        ) : (
                          <Button variant="ghost" size="sm" onClick={() => void mutate(() => calendarService.setEventArchived(event.id, true), "Event archived")}>
                            Archive
                          </Button>
                        )}
                        <Button variant="ghost" size="icon-sm" aria-label={`Delete ${event.title}`} title="Delete" onClick={() => setDeleting(event)}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}

      {editor ? (
        <EventEditorModal
          event={editor.event}
          timezone={me.timezone}
          onClose={() => setEditor(null)}
          onSaved={() => {
            setEditor(null);
            refresh();
          }}
        />
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        tone="danger"
        confirmLabel="Delete permanently"
        title={`Delete “${deleting?.title}”?`}
        description="Deleting removes the event completely. If you might need it again, archive it instead — archived events keep their history and stay restorable."
        onConfirm={async () => {
          const event = deleting;
          setDeleting(null);
          if (event) await mutate(() => calendarService.deleteEvent(event.id), "Event deleted");
        }}
      />
    </ToolPage>
  );
}

/* ------------------------------------------------------------------ */
/*  Event editor                                                       */
/* ------------------------------------------------------------------ */

const EVENT_TYPES = Object.keys(EVENT_TYPE_META) as CalendarEventType[];

function EventEditorModal({
  event,
  timezone,
  onClose,
  onSaved,
}: {
  /** Null for a brand new event; an event with empty id is a duplicate prefill. */
  event: CalendarEvent | null;
  timezone: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const isEdit = !!event?.id;
  const [title, setTitle] = useState(event?.title ?? "");
  const [type, setType] = useState<CalendarEventType>(event?.type ?? "meeting");
  const [date, setDate] = useState(() => (event ? dateInputValue(event.start, timezone) : dateInputValue(new Date(Date.now() + 86_400_000), timezone)));
  const [allDay, setAllDay] = useState(event?.allDay ?? false);
  const [startTime, setStartTime] = useState(() => (event && !event.allDay ? timeInputValue(event.start, timezone) : "17:00"));
  const [endTime, setEndTime] = useState(() => (event?.end ? timeInputValue(event.end, timezone) : ""));
  const [location, setLocation] = useState(event?.location ?? "");
  const [description, setDescription] = useState(event?.description ?? "");
  const [relatedStaffId, setRelatedStaffId] = useState(event?.relatedStaffId ?? "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setError(null);
    if (!title.trim()) {
      setError("Give the event a title.");
      return;
    }
    if (!date) {
      setError("Choose a date.");
      return;
    }
    const start = zonedTimeToUtc(date, allDay ? "09:00" : startTime, timezone);
    if (!start) {
      setError("That date or time is not valid.");
      return;
    }
    const end = !allDay && endTime ? zonedTimeToUtc(date, endTime, timezone) : null;
    if (end && end.getTime() < start.getTime()) {
      setError("The end time cannot be before the start time.");
      return;
    }
    const input: CalendarEventInput = {
      title: title.trim(),
      type,
      description,
      start: start.toISOString(),
      end: end ? end.toISOString() : null,
      allDay,
      location: location.trim() || null,
      relatedStaffId: relatedStaffId || null,
    };
    setSaving(true);
    try {
      if (isEdit && event) await calendarService.updateEvent(event.id, input);
      else await calendarService.createEvent(input);
      toast.success(isEdit ? "Event updated" : "Event created", "It is live on the Staff Calendar.");
      onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save the event.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={isEdit ? "Edit event" : "New calendar event"}
      description="Appears on the Staff Calendar for the whole team. Category icons and colours come from the shared calendar categories."
      size="lg"
      footer={
        <>
          <Button variant="ghost" size="sm" onClick={onClose}>Cancel</Button>
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving…" : isEdit ? "Save changes" : "Create event"}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {error ? <p className="rounded-lg bg-danger/10 px-3 py-2 text-xs text-danger" role="alert">{error}</p> : null}

        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Title</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} className={FIELD} maxLength={160} placeholder="e.g. Monthly staff meeting" autoFocus />
        </label>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Category</span>
            <SelectMenu
              value={type}
              onChange={(v) => setType(v as CalendarEventType)}
              ariaLabel="Event category"
              options={EVENT_TYPES.map((t) => ({ value: t, label: EVENT_TYPE_META[t].label, icon: EVENT_TYPE_META[t].icon, color: EVENT_TYPE_META[t].hex }))}
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Date</span>
            <div className={cn("flex h-9 items-center rounded-lg border border-border bg-surface px-3", !date && "text-subtle")}>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="w-full bg-transparent text-sm text-fg focus:outline-none" aria-label="Event date" />
            </div>
          </label>
        </div>

        <div className="rounded-xl border border-border bg-surface-2/50 p-3">
          <label className="flex items-center gap-2 text-sm text-fg">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => {
                setAllDay(e.target.checked);
                if (e.target.checked) setEndTime("");
              }}
              className="h-4 w-4 rounded border-border accent-[var(--accent)]"
            />
            All day / no specific time
          </label>
          {!allDay ? (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted">Start time</span>
                <input type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} className={FIELD} aria-label="Start time" />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-xs font-medium text-muted">End time (optional)</span>
                <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} className={FIELD} aria-label="End time" />
              </label>
            </div>
          ) : null}
          <p className="mt-2 text-[11px] text-subtle">
            Times are in your timezone ({timezone || "browser default"}). Everyone sees the event in their own timezone.
          </p>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Location (optional)</span>
            <input value={location} onChange={(e) => setLocation(e.target.value)} className={FIELD} maxLength={160} placeholder="#staff-meetings voice channel" />
          </label>
          <div className="block text-sm">
            <span className="mb-1 block text-xs font-medium text-muted">Related staff member (optional)</span>
            <StaffSelect value={relatedStaffId} onChange={setRelatedStaffId} includeNone noneLabel="Nobody specific" ariaLabel="Related staff member" />
          </div>
        </div>

        <label className="block text-sm">
          <span className="mb-1 block text-xs font-medium text-muted">Description</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={4000} placeholder="What is this event about? Shown when someone opens it on the calendar." className="w-full rounded-lg border border-border bg-surface px-3 py-2 text-sm text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" />
        </label>
      </div>
    </Modal>
  );
}

// Re-exported for tests and the Tools page badge.
export { formatDate };
