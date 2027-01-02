import type { Announcement, CalendarEvent, CalendarEventType } from "@/lib/types";
import { daysUntilBirthday, nextBirthday, uid } from "@/lib/utils";
import { EVENT_TYPE_META } from "@/config/event-meta";
import type { AnnouncementService, CalendarEventInput, CalendarService, DashboardService, NotificationService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushAudit, pushNotification } from "./store";
import { demoActor, requireDemoPermission } from "./security";

export const mockAnnouncementService: AnnouncementService = {
  async list() {
    await delay();
    return clone(getState().announcements).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  },
  async create(input, authorId) {
    requireDemoPermission("manage:announcements");
    await delay();
    const state = getState();
    const announcement: Announcement = { id: uid("AN"), title: input.title, body: input.body, authorId, status: "published", audience: "all", publishedAt: nowIso(), pinned: input.pinned, read: true, createdAt: nowIso(), updatedAt: nowIso() };
    state.announcements.unshift(announcement);
    pushActivity(authorId, "announcement", `${findStaff(authorId)?.displayName ?? "Staff"} posted “${input.title}”`, "/dashboard/announcements");
    state.staff.filter((s) => s.id !== authorId).forEach((s) => pushNotification(s.id, "announcement", "New announcement", input.title, "/dashboard/announcements"));
    commit();
    return clone(announcement);
  },
  async markRead(id, _userId) {
    await delay(0.2);
    const a = getState().announcements.find((x) => x.id === id);
    // The mock store has no per-viewer read rows; flip the single demo viewer's flag.
    if (a && !a.read) {
      a.read = true;
      commit();
    }
  },
  async markAllRead(_userId) {
    await delay(0.3);
    getState().announcements.forEach((a) => { a.read = true; });
    commit();
  },
};

export const mockNotificationService: NotificationService = {
  async list(userId) {
    await delay(0.4);
    return clone(getState().notifications.filter((n) => n.userId === userId)).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },
  async markRead(id) {
    await delay(0.15);
    const n = getState().notifications.find((x) => x.id === id);
    if (n) {
      n.read = true;
      commit();
    }
  },
  async markAllRead(userId) {
    await delay(0.3);
    getState().notifications.forEach((n) => {
      if (n.userId === userId) n.read = true;
    });
    commit();
  },
};

/** Birthdays become calendar events for the current and next year.
 *  Members without a shared birthday (empty value) are skipped. */
function birthdayEvents(): CalendarEvent[] {
  const year = new Date().getFullYear();
  return getState().staff.filter((s) => s.birthdayVisible && s.birthday).flatMap((s) => {
    const [m, d] = s.birthday.split("-").map(Number);
    return [year - 1, year, year + 1].map((y) => {
      const date = new Date(y, (m ?? 1) - 1, d ?? 1, 0, 0, 0, 0);
      return { id: `BD-${s.id}-${y}`, title: `${s.displayName}'s birthday `, type: "birthday" as const, start: date.toISOString(), end: null, allDay: true, description: s.birthYear ? `Turning ${y - s.birthYear}` : "Happy birthday!", location: null, relatedStaffId: s.id };
    });
  });
}

function allEvents(): CalendarEvent[] {
  // Reader scope never includes archived events; birthdays are synthesized.
  return [...clone(getState().calendar).filter((e) => !e.archivedAt), ...birthdayEvents()].sort((a, b) => a.start.localeCompare(b.start));
}

/** Categories are validated against the same EVENT_TYPE_META the calendar renders. */
const EVENT_TYPES = Object.keys(EVENT_TYPE_META) as CalendarEventType[];

/** Validates a management payload the same way the production API does. */
function readEventInput(input: Partial<CalendarEventInput>, partial: boolean): Partial<CalendarEvent> {
  const patch: Partial<CalendarEvent> = {};
  if (input.title !== undefined || !partial) {
    const title = (input.title ?? "").trim().slice(0, 160);
    if (!title) throw new Error("Provide an event title.");
    patch.title = title;
  }
  if (input.type !== undefined || !partial) {
    if (!input.type || !EVENT_TYPES.includes(input.type)) throw new Error("Choose a valid category.");
    patch.type = input.type;
  }
  if (input.description !== undefined) patch.description = (input.description ?? "").slice(0, 4000);
  if (input.location !== undefined) patch.location = input.location?.trim() ? input.location.trim().slice(0, 160) : null;
  if (input.allDay !== undefined) patch.allDay = Boolean(input.allDay);
  if (input.start !== undefined || !partial) {
    const start = new Date(input.start ?? "");
    if (Number.isNaN(start.getTime())) throw new Error("Start date is not valid.");
    patch.start = start.toISOString();
  }
  if (input.end !== undefined) {
    if (input.end === null || input.end === "") patch.end = null;
    else {
      const end = new Date(input.end);
      if (Number.isNaN(end.getTime())) throw new Error("End time is not valid.");
      patch.end = end.toISOString();
    }
  }
  if (input.relatedStaffId !== undefined) patch.relatedStaffId = input.relatedStaffId?.trim() ? input.relatedStaffId.trim() : null;
  if (patch.start && patch.end && new Date(patch.end).getTime() < new Date(patch.start).getTime()) {
    throw new Error("The end time cannot be before the start time.");
  }
  return patch;
}

export const mockCalendarService: CalendarService = {
  async listEvents(scope = "reader") {
    await delay();
    if (scope === "manage") {
      requireDemoPermission("manage:calendar_events");
      // Management reads include archived events but still exclude synthesized birthdays.
      return clone(getState().calendar).sort((a, b) => a.start.localeCompare(b.start));
    }
    return allEvents();
  },
  async getUpcoming(limit) {
    await delay(0.5);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allEvents().filter((e) => new Date(e.start) >= today).slice(0, limit);
  },
  async createEvent(input) {
    requireDemoPermission("manage:calendar_events");
    await delay(0.8);
    const values = readEventInput(input, false);
    const event: CalendarEvent = {
      id: uid("EV"),
      title: values.title!,
      type: values.type!,
      description: values.description ?? "",
      start: values.start!,
      end: values.end ?? null,
      allDay: values.allDay ?? false,
      location: values.location ?? null,
      relatedStaffId: values.relatedStaffId ?? null,
      archivedAt: null,
    };
    getState().calendar.push(event);
    pushAudit({ actorId: demoActor().id, action: "calendar.event_created", targetType: "calendar", targetId: event.id, severity: "info", summary: `Created calendar event “${event.title}”`, detail: EVENT_TYPE_META[event.type].label });
    commit();
    return clone(event);
  },
  async updateEvent(id, patch) {
    requireDemoPermission("manage:calendar_events");
    await delay(0.6);
    const event = getState().calendar.find((e) => e.id === id);
    if (!event) throw new Error("Event not found.");
    Object.assign(event, readEventInput(patch, true));
    pushAudit({ actorId: demoActor().id, action: "calendar.event_updated", targetType: "calendar", targetId: id, severity: "info", summary: `Updated calendar event “${event.title}”` });
    commit();
    return clone(event);
  },
  async setEventArchived(id, archived) {
    requireDemoPermission("manage:calendar_events");
    await delay(0.4);
    const event = getState().calendar.find((e) => e.id === id);
    if (!event) throw new Error("Event not found.");
    event.archivedAt = archived ? nowIso() : null;
    pushAudit({ actorId: demoActor().id, action: "calendar.event_updated", targetType: "calendar", targetId: id, severity: "warning", summary: `${archived ? "Archived" : "Restored"} calendar event “${event.title}”` });
    commit();
    return clone(event);
  },
  async deleteEvent(id) {
    requireDemoPermission("manage:calendar_events");
    await delay(0.4);
    const state = getState();
    const event = state.calendar.find((e) => e.id === id);
    if (!event) throw new Error("Event not found.");
    state.calendar = state.calendar.filter((e) => e.id !== id);
    pushAudit({ actorId: demoActor().id, action: "calendar.event_deleted", targetType: "calendar", targetId: id, severity: "warning", summary: `Deleted calendar event “${event.title}”` });
    commit();
  },
};

export const mockDashboardService: DashboardService = {
  async getSummary(userId) {
    await delay(1.1);
    const state = getState();
    const user = findStaff(userId);
    const visibleBirthdays = state.staff.filter((s) => s.birthday && s.birthdayVisible && daysUntilBirthday(s.birthday) <= 30);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return {
      staffOnline: state.staff.filter((s) => s.status === "active").length,
      staffTotal: state.staff.length,
      evaluationsPending: state.evaluations.filter((e) => e.status !== "completed").length,
      evaluationsCompleted: state.evaluations.filter((e) => e.status === "completed").length,
      trainingProgress: user?.trainingProgress ?? 0,
      upcomingBirthdays: visibleBirthdays.length,
      nextBirthday: (() => {
        const sorted = [...visibleBirthdays].sort((a, b) => nextBirthday(a.birthday).getTime() - nextBirthday(b.birthday).getTime());
        const first = sorted[0];
        return first ? { displayName: first.displayName, birthday: first.birthday } : null;
      })(),
      activity: clone(state.activity).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8),
      announcements: clone(state.announcements).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)).slice(0, 3),
      upcoming: allEvents().filter((e) => new Date(e.start) >= today).slice(0, 7),
    };
  },
};
