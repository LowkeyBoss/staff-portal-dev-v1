"use client";

import type { HistoryEvent, HistoryEventType } from "@/lib/types";
import { HISTORY_TYPES, newestHistoryFirst } from "@/lib/staff-governance";
import { ROLE_META, STANDING_META } from "@/lib/permissions";
import { Timeline, type TimelineEntry } from "@/components/ui/timeline";

/** A single renderer is used on profiles and in the manager's live preview. */
export function historyTitle(type: HistoryEventType, from: string | null, to: string | null): string {
  const roleLabel = (value: string | null) => (value && value in ROLE_META ? ROLE_META[value as keyof typeof ROLE_META].label : value ?? "");
  const standingLabel = (value: string | null) => (value && value in STANDING_META ? STANDING_META[value as keyof typeof STANDING_META].label : value ?? "");
  switch (type) {
    case "promotion": case "demotion": return `${roleLabel(from)} → ${roleLabel(to)}`;
    case "standing_change": return `${standingLabel(from)} → ${standingLabel(to)}`;
    case "added": return `Joined as ${roleLabel(to)}`;
    case "removed": return `Removed from ${roleLabel(from)}`;
    case "leave": return "Placed on leave";
    case "return": return "Returned from leave";
    default: return HISTORY_TYPES[type]?.label ?? "Milestone";
  }
}

export function StaffHistoryTimeline({ events, nameOf }: { events: HistoryEvent[]; nameOf?: (id: string) => string | undefined }) {
  const entries: TimelineEntry[] = newestHistoryFirst(events.filter((event) => !event.archivedAt)).map((event) => {
    const meta = HISTORY_TYPES[event.type] ?? HISTORY_TYPES.milestone;
    return {
      id: event.id, date: event.date, icon: event.icon ?? meta.icon, color: meta.hex,
      title: event.title ?? `${meta.label} · ${historyTitle(event.type, event.from, event.to)}`,
      description: event.description ?? event.note,
      showTime: event.timeKnown ?? true,
      meta: <>
        {event.actorId && <span className="text-xs text-subtle">by {nameOf?.(event.actorId) ?? "Administration"}</span>}
        {event.reference && <span className="ml-2 text-xs text-subtle">· Ref: {event.reference}</span>}
      </>,
    };
  });
  return <Timeline groupByYear entries={entries} />;
}
