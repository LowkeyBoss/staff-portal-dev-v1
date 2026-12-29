import type { Announcement, CalendarEvent, CalendarEventType } from "@/lib/types";
import {canonicalDate,parseInstant,temporalKey} from "@/lib/dates";
import {localCalendarDate, uid } from "@/lib/utils";
import { EVENT_TYPE_META } from "@/config/event-meta";
import type { AnnouncementService, CalendarEventInput, CalendarService, DashboardService, NotificationService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushAudit, pushNotification } from "./store";
import { requireDemoNotImpersonating,demoActor, requireDemoPermission } from "./security";

export const mockAnnouncementService: AnnouncementService = {
  async list() {
    await delay();
    return clone(getState().announcements).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  },
  async create(input, authorId) {
    requireDemoPermission("manage:announcements");
    await delay();
    const state = getState();
    const announcement: Announcement = { id: uid("AN"), ...input, authorId, readBy: [authorId], createdAt: nowIso(), updatedAt: nowIso() };
    state.announcements.unshift(announcement);
    pushActivity(authorId, "announcement", `${findStaff(authorId)?.displayName ?? "Staff"} posted “${input.title}”`, "/dashboard/announcements");
    state.staff.filter((s) => s.id !== authorId).forEach((s) => pushNotification(s.id, "announcement", input.priority === "urgent" ? "Urgent announcement" : "New announcement", input.title, "/dashboard/announcements"));
    commit();
    return clone(announcement);
  },
  async markRead(id, userId) {
    await delay(0.2);
    const a = getState().announcements.find((x) => x.id === id);
    if (a && !a.readBy.includes(userId)) {
      a.readBy.push(userId);
      commit();
    }
  },
  async markAllRead(userId) {
    await delay(0.3);
    getState().announcements.forEach((a) => {
      if (!a.readBy.includes(userId)) a.readBy.push(userId);
    });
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

function allEvents(): CalendarEvent[] {
  requireDemoPermission('view:calendar');
  return clone(getState().calendar.filter(e=>!e.archivedAt)).sort((a,b)=>temporalKey(a.start).localeCompare(temporalKey(b.start))||a.id.localeCompare(b.id));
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
    const start=input.allDay?canonicalDate(input.start):parseInstant(input.start)?.toISOString();
    if(!start)throw new Error('Invalid event start.');patch.start=start;
  }
  if(input.end!==undefined){const end=input.allDay?canonicalDate(input.end):parseInstant(input.end)?.toISOString();if(input.end&&!end)throw new Error('Invalid event end.');patch.end=end??null;}
  if (input.relatedStaffId !== undefined) patch.relatedStaffId = input.relatedStaffId?.trim() ? input.relatedStaffId.trim() : null;
  if (patch.start && patch.end && temporalKey(patch.end) < temporalKey(patch.start)) {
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
      return clone(getState().calendar).sort((a, b) => temporalKey(a.start).localeCompare(temporalKey(b.start)));
    }
    return allEvents();
  },
  async getUpcoming(limit) {
    await delay(0.5);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allEvents().filter((e) => localCalendarDate(e.start) >= today).slice(0, limit);
  },
  async createEvent(input) {
    requireDemoPermission("create:calendar");
    await delay(0.8);
    const values = readEventInput(input, false);
    const event: CalendarEvent = {
      id: uid("EV"), createdBy:demoActor().id,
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
    requireDemoNotImpersonating();
    await delay(0.6);
    const event = getState().calendar.find((e) => e.id === id);
    if (!event) throw new Error("Event not found.");
    requireDemoPermission(event.createdBy===demoActor().id?'create:calendar':'manage:calendar');
    if(patch.allDay!==undefined && patch.allDay!==event.allDay && (!patch.start||event.end&&patch.end===undefined))throw new Error('Supply new event boundaries when changing precision.');
    const values=readEventInput({...patch,allDay:patch.allDay??event.allDay},true);
    const next={...event,...values};if(next.end&&temporalKey(next.end)<temporalKey(next.start))throw new Error('Event ends before it starts.');
    Object.assign(event,values);
    pushAudit({ actorId: demoActor().id, action: "calendar.event_updated", targetType: "calendar", targetId: id, severity: "info", summary: `Updated calendar event “${event.title}”` });
    commit();
    return clone(event);
  },
  async setEventArchived(id, archived) {
    requireDemoNotImpersonating();
    await delay(0.4);
    const event = getState().calendar.find((e) => e.id === id);
    if (!event) throw new Error("Event not found.");
    requireDemoPermission(archived&&event.createdBy===demoActor().id?"create:calendar":"manage:calendar");
    event.archivedAt = archived ? nowIso() : null;
    pushAudit({ actorId: demoActor().id, action: "calendar.event_updated", targetType: "calendar", targetId: id, severity: "warning", summary: `${archived ? "Archived" : "Restored"} calendar event “${event.title}”` });
    commit();
    return clone(event);
  },
  async deleteEvent(id) {
    requireDemoPermission("delete:calendar");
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
  async getSummary() {
    throw new Error('Dashboard summary is unavailable: online presence and personal panel statistics are not provided by the summary adapter.');
  },
};
