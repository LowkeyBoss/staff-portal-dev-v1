"use client";
import { localCalendarDate } from "@/lib/utils";

import { useMemo, useState } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, MapPin } from "lucide-react";
import type { CalendarEvent, CalendarEventType } from "@/lib/types";
import { addDays, cn, formatDate, isSameDay, monthMatrix, startOfWeek, WEEKDAY_LABELS } from "@/lib/utils";
import { calendarService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useTheme } from "@/providers/theme-provider";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tabs } from "@/components/ui/tabs";
import { Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { EventTypeBadge } from "@/components/domain/badges";
import { EVENT_TYPE_META } from "@/config/event-meta";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

type View = "month" | "week" | "upcoming";
const TYPES = Object.keys(EVENT_TYPE_META) as CalendarEventType[];

export default function CalendarPage() {
  return (
    <RequirePermission permission="view:calendar">
      <Calendar />
    </RequirePermission>
  );
}

function Calendar() {
  const today = useMemo(() => new Date(), []);
  const { appearance } = useTheme();
  const startsOn = appearance.weekStartsOn;
  const [view, setView] = useState<View>("month");
  const [cursor, setCursor] = useState(() => new Date(today.getFullYear(), today.getMonth(), 1));
  const [weekStart, setWeekStart] = useState(() => startOfWeek(today));
  const [enabled, setEnabled] = useState<Set<CalendarEventType>>(() => new Set(TYPES));
  const [selected, setSelected] = useState<CalendarEvent | null>(null);
  const { get } = useStaffDirectory();
  const { data, loading, error, reload } = useAsync(() => calendarService.listEvents(), [], { key: "calendar:events" });

  const events = useMemo(() => (data ?? []).filter((e) => enabled.has(e.type)), [data, enabled]);
  const onDay = (d: Date) => events.filter((e) => isSameDay(localCalendarDate(e.start), d));
  const toggleType = (t: CalendarEventType) => setEnabled((s) => {
    const n = new Set(s);
    if (n.has(t)) n.delete(t);
    else n.add(t);
    return n;
  });

  const upcoming = useMemo(() => {
    const start = new Date(today);
    start.setHours(0, 0, 0, 0);
    const groups = new Map<string, CalendarEvent[]>();
    events.filter((e) => localCalendarDate(e.start) >= start && localCalendarDate(e.start) <= addDays(start, 60)).forEach((e) => {
      const k = localCalendarDate(e.start).toDateString();
      groups.set(k, [...(groups.get(k) ?? []), e]);
    });
    return [...groups.entries()];
  }, [events, today]);

  const EventPill = ({ e, full }: { e: CalendarEvent; full?: boolean }) => (
    <button type="button" onClick={() => setSelected(e)} className={cn("flex w-full items-center gap-1.5 truncate rounded-md px-1.5 text-left text-[11px] font-medium transition hover:brightness-110", "", full ? "py-1.5 text-xs" : "py-0.5")} title={e.title}>
      <span className="h-1.5 w-1.5 shrink-0 rounded-full" style={{ background: EVENT_TYPE_META[e.type].color }} aria-hidden />
      <span className="truncate">{!e.allDay && full && `${formatDate(e.start, "time")} · `}{e.title}</span>
    </button>
  );

  const navLabel = view === "month" ? cursor.toLocaleDateString("en-US", { month: "long", year: "numeric" }) : view === "week" ? `${formatDate(weekStart, "short")} – ${formatDate(addDays(weekStart, 6), "medium")}` : "Next 60 days";
  const prev = () => (view === "month" ? setCursor(new Date(cursor.getFullYear(), cursor.getMonth() - 1, 1)) : setWeekStart(addDays(weekStart, -7)));
  const next = () => (view === "month" ? setCursor(new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1)) : setWeekStart(addDays(weekStart, 7)));
  const goToday = () => {
    setCursor(new Date(today.getFullYear(), today.getMonth(), 1));
    setWeekStart(startOfWeek(today, startsOn));
  };

  return (
    <div>
      <PageHeader eyebrow="Staff" title="Staff Calendar" description="Meetings, evaluations, birthdays, training deadlines, server events and maintenance, all in one place." />

      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs<View> variant="pills" ariaLabel="Calendar view" value={view} onChange={(v) => setView(v)} items={[{ value: "month", label: "Month" }, { value: "week", label: "Week" }, { value: "upcoming", label: "Upcoming" }]} className="w-fit" />
        {view !== "upcoming" && (
          <div className="flex items-center gap-2">
            <Button size="icon-sm" variant="secondary" aria-label="Previous" onClick={prev}><ChevronLeft className="h-4 w-4" /></Button>
            <Button size="sm" variant="secondary" onClick={goToday}>Today</Button>
            <Button size="icon-sm" variant="secondary" aria-label="Next" onClick={next}><ChevronRight className="h-4 w-4" /></Button>
            <span className="ml-1 font-display text-base font-semibold text-fg">{navLabel}</span>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-wrap gap-1.5" role="group" aria-label="Event types">
        {TYPES.map((t) => (
          <button key={t} type="button" onClick={() => toggleType(t)} aria-pressed={enabled.has(t)} className={cn("inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-xs font-medium transition", enabled.has(t) ? "border-transparent bg-surface-3 text-fg" : "border-border text-subtle opacity-60 hover:opacity-100")}>
            <span className="h-2 w-2 rounded-full" style={{ background: EVENT_TYPE_META[t].color }} aria-hidden />
            {EVENT_TYPE_META[t].label}
          </button>
        ))}
      </div>

      {loading ? (
        <Card padding="none" className="overflow-hidden"><Skeleton className="h-[520px] rounded-none" /></Card>
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : view === "month" ? (
        <Card padding="none" className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-border bg-surface-2/60 text-center text-[11px] font-semibold uppercase tracking-wider text-subtle">
            {WEEKDAY_LABELS[startsOn].map((d) => <div key={d} className="py-2">{d.slice(0, 1)}<span className="hidden sm:inline">{d.slice(1)}</span></div>)}
          </div>
          <div className="grid grid-cols-7">
            {monthMatrix(cursor.getFullYear(), cursor.getMonth(), startsOn).flat().map((d, i) => {
              const dayEvents = onDay(d);
              const inMonth = d.getMonth() === cursor.getMonth();
              const isToday = isSameDay(d, today);
              return (
                <div key={i} className={cn("min-h-[84px] border-b border-r border-border p-1 transition-colors sm:min-h-[116px] sm:p-1.5 [&:nth-child(7n)]:border-r-0 hover:bg-surface-2/40", !inMonth && "bg-surface-2/40", isToday && "bg-accent/5")}>
                  <span className={cn("mb-1 grid h-6 w-6 place-items-center rounded-lg text-xs font-semibold", isToday ? "bg-brand text-white" : inMonth ? "text-fg" : "text-subtle/60")}>{d.getDate()}</span>
                  <div className="hidden space-y-0.5 sm:block">
                    {dayEvents.slice(0, 3).map((e) => <EventPill key={e.id} e={e} />)}
                    {dayEvents.length > 3 && <button type="button" onClick={() => setSelected(dayEvents[3]!)} className="px-1 text-[11px] font-medium text-accent">+{dayEvents.length - 3} more</button>}
                  </div>
                  <div className="flex flex-wrap gap-0.5 sm:hidden">
                    {dayEvents.slice(0, 4).map((e) => <button key={e.id} type="button" aria-label={e.title} onClick={() => setSelected(e)} className="h-1.5 w-1.5 rounded-full" style={{ background: EVENT_TYPE_META[e.type].color }} />)}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : view === "week" ? (
        <div className="grid gap-3 md:grid-cols-7">
          {Array.from({ length: 7 }, (_, i) => addDays(weekStart, i)).map((d) => {
            const dayEvents = onDay(d);
            const isToday = isSameDay(d, today);
            return (
              <Card key={d.toISOString()} padding="sm" className={cn("min-h-[120px] md:min-h-[260px]", isToday && "ring-1 ring-accent/40")}>
                <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{d.toLocaleDateString("en-US", { weekday: "short" })}</p>
                <p className={cn("font-display text-xl font-semibold", isToday ? "text-accent" : "text-fg")}>{d.getDate()}</p>
                <div className="mt-2 space-y-1">
                  {dayEvents.length === 0 ? <p className="text-xs text-subtle">Nothing scheduled</p> : dayEvents.map((e) => <EventPill key={e.id} e={e} full />)}
                </div>
              </Card>
            );
          })}
        </div>
      ) : upcoming.length === 0 ? (
        <EmptyState icon={CalendarDays} title="Nothing coming up" description="Enable more event types or check back later." />
      ) : (
        <div className="space-y-6">
          {upcoming.map(([day, list]) => {
            const d = new Date(day);
            return (
              <section key={day}>
                <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg">
                  <span className={cn("grid h-8 w-8 place-items-center rounded-lg text-xs", isSameDay(d, today) ? "bg-brand text-white" : "bg-surface-3 text-muted")}>{d.getDate()}</span>
                  {isSameDay(d, today) ? "Today" : formatDate(d, "weekday")}
                </h2>
                <div className="stagger grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                  {list.map((e) => (
                    <button key={e.id} type="button" onClick={() => setSelected(e)} className="card-hover flex items-start gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-card">
                      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${EVENT_TYPE_META[e.type].hex} 16%, transparent)`, color: EVENT_TYPE_META[e.type].hex }}><MetaIcon name={EVENT_TYPE_META[e.type].icon} className="h-4 w-4" /></span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-semibold text-fg">{e.title}</span>
                        <span className="mt-0.5 flex items-center gap-1 text-xs text-muted"><Clock className="h-3 w-3" />{e.allDay ? "All day" : `${formatDate(e.start, "time")}${e.end ? ` – ${formatDate(e.end, "time")}` : ""}`}</span>
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <Modal open={!!selected} onClose={() => setSelected(null)} title={selected?.title} size="sm">
        {selected && (
          <div className="space-y-4">
            <EventTypeBadge type={selected.type} size="md" />
            <div className="space-y-2 text-sm">
              <p className="flex items-center gap-2 text-muted"><CalendarDays className="h-4 w-4" />{formatDate(selected.start, "weekday")}</p>
              <p className="flex items-center gap-2 text-muted"><Clock className="h-4 w-4" />{selected.allDay ? "All day" : `${formatDate(selected.start, "time")}${selected.end ? ` – ${formatDate(selected.end, "time")}` : ""}`}</p>
              {selected.location && <p className="flex items-center gap-2 text-muted"><MapPin className="h-4 w-4" />{selected.location}</p>}
            </div>
            {selected.description && <p className="text-sm leading-6 text-fg">{selected.description}</p>}
            {selected.relatedStaffId && get(selected.relatedStaffId) && (
              <div className="flex items-center gap-2 rounded-xl border border-border bg-surface-2/60 p-3">
                <Avatar name={get(selected.relatedStaffId)!.displayName} src={get(selected.relatedStaffId)!.avatar} size="sm" rank={get(selected.relatedStaffId)!.role} />
                <span className="text-sm font-medium text-fg">{get(selected.relatedStaffId)!.displayName}</span>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
