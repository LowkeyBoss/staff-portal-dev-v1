/**
 * API-backed calendar service.
 *
 * Event categories are not defined here. They come from `EVENT_TYPE_META`,
 * the same canonical source the calendar page, its filters and its icons
 * already use, so the manager cannot drift from the calendar.
 */
import { APP_CONFIG } from "@/config/app.config";
import type { CalendarEvent, CalendarEventType } from "@/lib/types";
import { EVENT_TYPE_META } from "@/config/event-meta";
import type { CalendarService } from "../types";
import { ApiError } from "./permissions";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_CONFIG.api.baseUrl}${path}`, {
    ...init,
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, (data as { error?: string }).error ?? "Request failed.");
  return data as T;
}

/** The one list of categories any event UI should offer. */
export const EVENT_CATEGORY_OPTIONS = (Object.keys(EVENT_TYPE_META) as CalendarEventType[]).map((value) => ({
  value,
  label: EVENT_TYPE_META[value].label,
}));

const listEvents = () => request<{ events: CalendarEvent[] }>("/calendar-events").then((d) => d.events);

export const apiCalendarService: CalendarService = {
  listEvents,
  async getUpcoming(limit) {
    const now = Date.now();
    return (await listEvents())
      .filter((event) => new Date(event.start).getTime() >= now)
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, Math.max(0, limit));
  },
};

export interface CalendarEventInput {
  title: string;
  type: CalendarEventType;
  /** Absolute instant. All-day events are stored at the start of the day. */
  start: string;
  end?: string | null;
  allDay?: boolean;
  description?: string;
  location?: string | null;
  relatedStaffId?: string | null;
}

/** Management operations for the Calendar Manager tool. */
export const calendarAdminService = {
  list: listEvents,

  create: (input: CalendarEventInput) =>
    request<{ event: CalendarEvent }>("/calendar-events", { method: "POST", body: JSON.stringify(input) }).then((d) => d.event),

  update: (id: string, patch: Partial<CalendarEventInput>) =>
    request<{ event: CalendarEvent }>("/calendar-events", {
      method: "PATCH", body: JSON.stringify({ id, action: "edit", ...patch }),
    }).then((d) => d.event),

  archive: (id: string) =>
    request<{ event: CalendarEvent }>("/calendar-events", {
      method: "PATCH", body: JSON.stringify({ id, action: "archive" }),
    }).then((d) => d.event),

  restore: (id: string) =>
    request<{ event: CalendarEvent }>("/calendar-events", {
      method: "PATCH", body: JSON.stringify({ id, action: "restore" }),
    }).then((d) => d.event),

  remove: (id: string) => request<{ ok: true }>("/calendar-events", { method: "DELETE", body: JSON.stringify({ id }) }),

  /** Duplicates an event onto a new date, keeping category, location and copy. */
  duplicate: (event: CalendarEvent, start: string) =>
    request<{ event: CalendarEvent }>("/calendar-events", {
      method: "POST",
      body: JSON.stringify({
        title: `${event.title} (copy)`,
        type: event.type,
        start,
        end: event.end,
        allDay: event.allDay,
        description: event.description,
        location: event.location,
      } satisfies CalendarEventInput),
    }).then((d) => d.event),
};
