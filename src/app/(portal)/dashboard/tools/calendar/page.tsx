"use client";

import { useCallback, useMemo, useState } from "react";
import { CalendarDays, Copy, Pencil, Plus, Trash2 } from "lucide-react";
import type { CalendarEvent, CalendarEventType } from "@/lib/types";
import { EVENT_TYPE_META } from "@/config/event-meta";
import { calendarAdminService, EVENT_CATEGORY_OPTIONS, type CalendarEventInput } from "@/services/api/calendar";
import { calendarService } from "@/services";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { useAuth } from "@/providers/auth-provider";
import { cn, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input, Switch, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { SearchInput } from "@/components/ui/controls";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { useToast } from "@/components/ui/toast";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

export default function CalendarManagerPage() {
  return (
    <RequirePermission permission="view:calendar_manager">
      <ToolPage
        title="Calendar Manager"
        description="Add and edit the events staff see on the shared calendar. Categories and icons come from the calendar itself, so nothing here can drift out of sync."
        icon={CalendarDays}
      >
        <Manager />
      </ToolPage>
    </RequirePermission>
  );
}

/** Splits an absolute instant into the date and time inputs the form uses. */
function toFormParts(iso: string) {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return {
    date: `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`,
    time: `${pad(date.getHours())}:${pad(date.getMinutes())}`,
  };
}

/**
 * Builds an absolute instant from the local date and time the user picked.
 * The browser's own zone is used rather than a hard-coded one, matching how
 * the calendar renders dates elsewhere in the dashboard.
 */
function toInstant(date: string, time: string | null): string {
  const [y, m, d] = date.split("-").map(Number);
  if (!time) return new Date(y, m - 1, d, 0, 0, 0, 0).toISOString();
  const [hh, mm] = time.split(":").map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).toISOString();
}

const emptyForm = () => ({
  title: "",
  type: "meeting" as CalendarEventType,
  date: toFormParts(new Date().toISOString()).date,
  allDay: true,
  startTime: "09:00",
  endTime: "",
  location: "",
  description: "",
});

type Form = ReturnType<typeof emptyForm>;

function Manager() {
  const { can } = useAuth();
  const toast = useToast();
  const { data, error, loading, reload } = useAsync(() => calendarService.listEvents(), [], { key: "calendar:events" });

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CalendarEventType | "all">("all");
  const [editing, setEditing] = useState<CalendarEvent | null>(null);
  const [form, setForm] = useState<Form>(emptyForm);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<CalendarEvent | null>(null);

  const mayCreate = can("manage:calendar_events");
  const refresh = useCallback(() => { invalidateAsyncCache("calendar:"); reload(); }, [reload]);

  const events = useMemo(() => {
    const q = query.trim().toLowerCase();
    return [...(data ?? [])]
      .filter((e) => (filter === "all" || e.type === filter) && (!q || `${e.title} ${e.description} ${e.location ?? ""}`.toLowerCase().includes(q)))
      .sort((a, b) => b.start.localeCompare(a.start));
  }, [data, filter, query]);

  const openCreate = useCallback(() => { setEditing(null); setForm(emptyForm()); setOpen(true); }, []);

  const openEdit = useCallback((event: CalendarEvent) => {
    const start = toFormParts(event.start);
    setEditing(event);
    setForm({
      title: event.title,
      type: event.type,
      date: start.date,
      allDay: event.allDay,
      startTime: start.time,
      endTime: event.end ? toFormParts(event.end).time : "",
      location: event.location ?? "",
      description: event.description,
    });
    setOpen(true);
  }, []);

  const save = useCallback(async () => {
    setBusy(true);
    try {
      const payload: CalendarEventInput = {
        title: form.title.trim(),
        type: form.type,
        start: toInstant(form.date, form.allDay ? null : form.startTime),
        end: !form.allDay && form.endTime ? toInstant(form.date, form.endTime) : null,
        allDay: form.allDay,
        description: form.description.trim(),
        location: form.location.trim() || null,
      };
      if (editing) await calendarAdminService.update(editing.id, payload);
      else await calendarAdminService.create(payload);
      toast.success(editing ? "Event updated." : "Event added to the calendar.");
      setOpen(false);
      refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [editing, form, refresh, toast]);

  const duplicate = useCallback(async (event: CalendarEvent) => {
    try { await calendarAdminService.duplicate(event, event.start); toast.success("Event duplicated."); refresh(); }
    catch (e) { toast.error((e as Error).message); }
  }, [refresh, toast]);

  const remove = useCallback(async () => {
    if (!confirmDelete) return;
    setBusy(true);
    try { await calendarAdminService.remove(confirmDelete.id); toast.success("Event removed."); setConfirmDelete(null); refresh(); }
    catch (e) { toast.error((e as Error).message); }
    finally { setBusy(false); }
  }, [confirmDelete, refresh, toast]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <SearchInput value={query} onChange={setQuery} ariaLabel="Search events" placeholder="Search events" className="min-w-52 flex-1" />
        <SelectMenu<CalendarEventType | "all">
          ariaLabel="Filter by category"
          value={filter}
          onChange={setFilter}
          size="sm"
          options={[{ value: "all", label: "All categories" }, ...EVENT_CATEGORY_OPTIONS]}
        />
        {mayCreate ? (
          <Button variant="primary" size="sm" onClick={openCreate}>
            <Plus className="h-4 w-4" /><span className="ml-1.5">New event</span>
          </Button>
        ) : null}
      </div>

      {error ? <ErrorState description={error} onRetry={reload} /> : null}
      {loading && !data ? <div className="flex justify-center py-12"><Spinner /></div> : null}
      {data && events.length === 0 ? (
        <EmptyState icon={CalendarDays} title="No events match" description={mayCreate ? "Add one with the New event button." : "Nothing to show yet."} compact />
      ) : null}

      <div className="space-y-1.5">
        {events.map((event) => {
          const meta = EVENT_TYPE_META[event.type];
          return (
            <Card key={event.id} className="flex flex-wrap items-center gap-3 p-3">
              <span
                className="grid h-9 w-9 shrink-0 place-items-center rounded-xl"
                style={{ backgroundColor: `${meta.hex}1f`, color: meta.hex }}
              >
                <MetaIcon name={meta.icon} className="h-4 w-4" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-medium text-fg">{event.title}</span>
                  <Badge tone="neutral" size="sm">{meta.label}</Badge>
                  {event.allDay ? <Badge tone="info" size="sm">All day</Badge> : null}
                </div>
                <p className="mt-0.5 text-xs text-muted">
                  {formatDate(event.start, "long")}
                  {!event.allDay ? ` at ${new Date(event.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}` : ""}
                  {event.location ? ` · ${event.location}` : ""}
                </p>
                {event.description ? <p className="mt-0.5 truncate text-[11px] text-subtle">{event.description}</p> : null}
              </div>
              {mayCreate ? (
                <div className="flex shrink-0 items-center gap-1">
                  <Button variant="ghost" size="icon-sm" onClick={() => openEdit(event)} aria-label={`Edit ${event.title}`}><Pencil className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => duplicate(event)} aria-label={`Duplicate ${event.title}`}><Copy className="h-3.5 w-3.5" /></Button>
                  <Button variant="ghost" size="icon-sm" onClick={() => setConfirmDelete(event)} aria-label={`Delete ${event.title}`}><Trash2 className="h-3.5 w-3.5" /></Button>
                </div>
              ) : null}
            </Card>
          );
        })}
      </div>

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={editing ? "Edit event" : "New event"}
        size="lg"
        footer={
          <>
            <Button variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button>
            <Button variant="primary" size="sm" onClick={save} loading={busy} disabled={!form.title.trim()}>
              {editing ? "Save changes" : "Add event"}
            </Button>
          </>
        }
      >
        <div className="space-y-3">
          <Field label="Title" required>
            <Input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Monthly staff meeting" autoFocus />
          </Field>

          <Field label="Category" required hint="These are the calendar's own categories, with the same icons staff already see.">
            <SelectMenu<CalendarEventType>
              ariaLabel="Event category"
              value={form.type}
              onChange={(type) => setForm({ ...form, type })}
              options={EVENT_CATEGORY_OPTIONS}
            />
          </Field>

          <Field label="Date" required>
            <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>

          <Switch
            checked={form.allDay}
            onChange={(allDay) => setForm({ ...form, allDay })}
            label="All day"
            description="Turn this off to give the event a start and end time."
          />

          {!form.allDay ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Starts">
                <Input type="time" value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
              </Field>
              <Field label="Ends" hint="Optional.">
                <Input type="time" value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
              </Field>
            </div>
          ) : null}

          <Field label="Location" hint="Optional.">
            <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="Staff voice channel" />
          </Field>

          <Field label="Description" hint="Optional.">
            <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={3} placeholder="What staff need to know about this event." />
          </Field>

          <p className="text-[11px] text-subtle">
            Times use your current time zone and are stored as an exact moment, so everyone sees the event at the right local time.
          </p>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={remove}
        loading={busy}
        tone="danger"
        title="Remove this event?"
        description="It disappears from the shared calendar for everyone."
        confirmLabel="Remove event"
      />
    </div>
  );
}
