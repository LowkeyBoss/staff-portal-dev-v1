import { canonicalDate, dayKey, parseInstant } from "@/lib/dates";
/** Candidate calendar adapter. Only the unauthenticated GET protection has
 * been observed; success DTOs, writes, and server authorization are unverified. */
import type { CalendarEvent } from "@/lib/types";
import type { CalendarEventInput, CalendarService } from "../types";
import { apiRequest, apiRequestOk, requireApiEntity, requireApiEntityArray } from "./client";

const SERVICE = "Calendar service";
const request = <T,>(path: string, init?: RequestInit): Promise<T> => apiRequest<T>(path, init);

export const apiCalendarService: CalendarService = {
  async listEvents(scope = "reader") {
    const payload = await request<unknown>(`/calendar-events${scope === "manage" ? "?scope=manage" : ""}`);
    return requireApiEntityArray<CalendarEvent>(payload, "events", SERVICE);
  },
  async getUpcoming(limit) {
    const events = await this.listEvents();
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const today = [startOfToday.getFullYear(), String(startOfToday.getMonth()+1).padStart(2,"0"), String(startOfToday.getDate()).padStart(2,"0")].join("-");
    return events.filter(e=>canonicalDate(e.start) ? dayKey(e.start)>=today : (parseInstant(e.start)?.getTime() ?? -Infinity)>=startOfToday.getTime()).slice(0,limit);
  },
  async createEvent(input: CalendarEventInput) {
    return requireApiEntity<CalendarEvent>(await request<unknown>("/calendar-events", { method: "POST", body: JSON.stringify(input) }), "event", SERVICE);
  },
  async updateEvent(id, patch) {
    return requireApiEntity<CalendarEvent>(await request<unknown>("/calendar-events", { method: "PATCH", body: JSON.stringify({ id, ...patch }) }), "event", SERVICE);
  },
  async setEventArchived(id, archived) {
    return requireApiEntity<CalendarEvent>(await request<unknown>("/calendar-events", { method: "PATCH", body: JSON.stringify({ id, action: archived ? "archive" : "restore" }) }), "event", SERVICE);
  },
  async deleteEvent(id) {
    await apiRequestOk(`/calendar-events?id=${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};
