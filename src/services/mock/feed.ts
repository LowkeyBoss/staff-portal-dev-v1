import type { Announcement, CalendarEvent } from "@/lib/types";
import { daysUntilBirthday, nextBirthday, uid } from "@/lib/utils";
import type { AnnouncementService, CalendarService, DashboardService, NotificationService } from "../types";
import { clone, commit, delay, findStaff, getState, nowIso, pushActivity, pushNotification } from "./store";

export const mockAnnouncementService: AnnouncementService = {
  async list() {
    await delay();
    return clone(getState().announcements).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt));
  },
  async create(input, authorId) {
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
  return [...clone(getState().calendar), ...birthdayEvents()].sort((a, b) => a.start.localeCompare(b.start));
}

export const mockCalendarService: CalendarService = {
  async listEvents() {
    await delay();
    return allEvents();
  },
  async getUpcoming(limit) {
    await delay(0.5);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return allEvents().filter((e) => new Date(e.start) >= today).slice(0, limit);
  },
};

export const mockDashboardService: DashboardService = {
  async getSummary(userId) {
    await delay(1.1);
    const state = getState();
    const user = findStaff(userId);
    const quarterStart = new Date();
    quarterStart.setMonth(Math.floor(quarterStart.getMonth() / 3) * 3, 1);
    const visibleBirthdays = state.staff.filter((s) => s.birthday && s.birthdayVisible && daysUntilBirthday(s.birthday) <= 30);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return {
      staffOnline: state.staff.filter((s) => s.status === "active").length,
      staffTotal: state.staff.length,
      evaluationsPending: state.evaluations.filter((e) => e.status !== "completed").length,
      evaluationsCompletedThisQuarter: state.evaluations.filter((e) => e.status === "completed" && new Date(e.evaluationDate) >= quarterStart).length,
      trainingProgress: user?.trainingProgress ?? 0,
      upcomingBirthdays: visibleBirthdays.length,
      nextBirthday: clone([...visibleBirthdays].sort((a, b) => nextBirthday(a.birthday).getTime() - nextBirthday(b.birthday).getTime())[0] ?? null),
      activity: clone(state.activity).sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8),
      announcements: clone(state.announcements).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.createdAt.localeCompare(a.createdAt)).slice(0, 3),
      upcoming: allEvents().filter((e) => new Date(e.start) >= today).slice(0, 7),
    };
  },
};
