/**
 * API-backed calendar service.
 *
 * Reads go through the same `/api/calendar-events` endpoint the Calendar
 * Manager's writes use, so a created event appears on the existing calendar
 * immediately and categories stay synchronized through EVENT_TYPE_META.
 */
import { APP_CONFIG } from "@/config/app.config";
import type { CalendarEvent } from "@/lib/types";
import type { CalendarEventInput, CalendarService } from "../types";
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

export const apiCalendarService: CalendarService = {
  async listEvents(scope = "reader") {
    const data = await request<{ events: CalendarEvent[] }>(`/calendar-events${scope === "manage" ? "?scope=manage" : ""}`);
    return data.events;
  },
  async getUpcoming(limit) {
    const events = await this.listEvents();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    return events.filter((e) => new Date(e.start) >= startOfToday).slice(0, limit);
  },
  async createEvent(input: CalendarEventInput) {
    const data = await request<{ event: CalendarEvent }>("/calendar-events", { method: "POST", body: JSON.stringify(input) });
    return data.event;
  },
  async updateEvent(id, patch) {
    const data = await request<{ event: CalendarEvent }>("/calendar-events", { method: "PATCH", body: JSON.stringify({ id, ...patch }) });
    return data.event;
  },
  async setEventArchived(id, archived) {
    const data = await request<{ event: CalendarEvent }>("/calendar-events", { method: "PATCH", body: JSON.stringify({ id, action: archived ? "archive" : "restore" }) });
    return data.event;
  },
  async deleteEvent(id) {
    await request<{ ok: boolean }>(`/calendar-events?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
