"use client";

import { useState, type ReactNode } from "react";
import { cn, formatDate } from "@/lib/utils";
import { MetaIcon } from "@/components/ui/icon";
import {
  historyHasDisplayTime, historyTypeMeta, resolveHistoryIcon, sortHistoryNewestFirst, type StaffHistoryEntry,
} from "@/lib/staff-history";
import { formatClock } from "@/lib/utils";

/** Long descriptions stay readable instead of pushing the rest of the timeline down. */
const CLAMP_AT = 360;

/**
 * The canonical Staff History timeline.
 *
 * Used by BOTH the staff profile and the Staff History manager so the two
 * surfaces can never drift: one ordering rule (newest → oldest), one icon
 * resolution rule, one date/time rule.
 *
 * `timeFormat` follows the viewer's 12/24-hour preference.
 */
export function StaffHistoryTimeline({
  entries,
  timeFormat = "12h",
  showArchived = false,
  empty,
  className,
  actorName,
}: {
  entries: readonly StaffHistoryEntry[];
  timeFormat?: "12h" | "24h";
  showArchived?: boolean;
  empty?: ReactNode;
  className?: string;
  /** Resolves an author id to a display name. */
  actorName?: (id: string | null) => string | null;
}) {
  const visible = sortHistoryNewestFirst(entries.filter((entry) => showArchived || !entry.archivedAt));
  if (visible.length === 0) return <>{empty ?? null}</>;

  // Year separators are computed up front: rendering must not mutate state.
  const years = visible.map((entry) => new Date(entry.occurredAt).getFullYear());
  return (
    <ol className={cn("relative ml-4 border-l border-border-strong", className)} data-staff-history-timeline="">
      {visible.map((entry, index) => {
        const meta = historyTypeMeta(entry.eventType);
        const color = meta.hex;
        const year = years[index]!;
        const showYear = index === 0 || years[index - 1] !== year;
        const withTime = historyHasDisplayTime(entry);
        return (
          <li key={entry.id} className="relative pb-7 pl-7 last:pb-0" data-history-entry={entry.id}>
            {showYear && (
              <span className="absolute -left-[2.05rem] -top-1 rounded-md bg-surface-3 px-1.5 py-0.5 font-display text-[11px] font-semibold text-muted">
                {year}
              </span>
            )}
            <span
              className={cn("absolute -left-[1.05rem] top-0 grid h-8 w-8 place-items-center rounded-full ring-4 ring-bg", showYear && "top-6")}
              style={{
                background: `color-mix(in oklab, ${color} 16%, transparent)`,
                color,
                boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${color} 34%, transparent)`,
              }}
              aria-hidden
            >
              <MetaIcon name={resolveHistoryIcon(entry)} className="h-4 w-4" />
            </span>
            <div className={cn(showYear && "pt-6")}>
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                <p className="text-sm font-semibold text-fg">{entry.title}</p>
                <time className="shrink-0 text-xs text-subtle" dateTime={entry.occurredAt}>
                  {formatDate(entry.occurredAt, "medium")}
                  {withTime ? ` · ${formatClock(entry.occurredAt, timeFormat)}` : ""}
                </time>
              </div>
              <p className="mt-0.5 text-xs font-medium" style={{ color }}>{meta.label}</p>
              <TimelineDescription text={entry.description} />
              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-subtle">
                {actorName && entry.createdBy ? <span>by {actorName(entry.createdBy)}</span> : null}
                {entry.archivedAt ? <span className="rounded-md bg-surface-3 px-1.5 py-0.5">Archived</span> : null}
                {entry.reference ? <span className="font-mono text-[11px]">{entry.reference}</span> : null}
              </div>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function TimelineDescription({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  if (!text) return null;
  const long = text.length > CLAMP_AT;
  return (
    <div className="mt-1.5">
      {/* Long entries wrap instead of overflowing, and collapse instead of
          swallowing the timeline on a phone. */}
      <p className={cn("whitespace-pre-wrap break-words text-sm leading-6 text-muted", long && !expanded && "line-clamp-4")}>
        {text}
      </p>
      {long && (
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="mt-1 text-xs font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60"
        >
          {expanded ? "Show less" : "Show more"}
        </button>
      )}
    </div>
  );
}
