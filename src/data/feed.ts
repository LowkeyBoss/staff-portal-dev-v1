import type { ActivityItem, Announcement, CalendarEvent, HistoryEvent, Notification } from "@/lib/types";
import { iso } from "./dates";

/* ------------------------------------------------------------------ */
/*  Announcements                                                      */
/* ------------------------------------------------------------------ */
const ann = (id: string, title: string, authorId: string, priority: Announcement["priority"], daysAgo: number, content: string, pinned = false, readBy: string[] = []): Announcement => ({
  id, title, authorId, priority, content, pinned, readBy, createdAt: iso(-daysAgo, 18), updatedAt: iso(-daysAgo, 18),
});

export const ANNOUNCEMENTS_SEED: Announcement[] = [
  ann("AN-101", "Handbook v3.2 — Emergency Procedures updated", "PH-0006", "urgent", 1, "The **Emergency Procedures** article has been rewritten following last month's raid wave.\n\nKey changes:\n- `/lockdown` now locks voice channels too\n- Only Senior Moderators and above may lift a lockdown\n- New section on compromised staff accounts\n\nPlease re-read the article within **7 days**. Reply in #staff-announcements with a once done.", true),
  ann("AN-102", "Q3 evaluation cycle begins next week", "PH-0002", "important", 2, "Q3 evaluations start on Monday. If you have a scheduled evaluation you will see it on your **Calendar** and under **Evaluations**.\n\nReminders:\n- Evaluators: use the updated Evaluation Template (v2.0).\n- Everyone: your activity figures in the portal are what evaluators see — check them now and flag anything that looks off.", true, ["PH-0002", "PH-0003"]),
  ann("AN-103", "Welcome our newest Junior Moderator: Egg! ", "PH-0001", "info", 4, "Please give a warm welcome to **Egg**, joining the staff team as our newest Junior Moderator. Mora will be mentoring Egg through the Academy.\n\nSay hi in #staff-lounge! ", false, ["PH-0002", "PH-0005", "PH-0009"]),
  ann("AN-104", "Pride Month event schedule is live", "PH-0003", "info", 6, "The full **Pride Month** event calendar is now on the staff calendar. We need two staff members per event for voice moderation — sign up in #events-staffing.\n\nHighlights: Drag Trivia Night, the Community Art Showcase and the Closing Ceremony livestream.", false, ["PH-0001", "PH-0010"]),
  ann("AN-105", "Scheduled maintenance: moderation bot", "PH-0003", "important", 8, "The moderation bot will be offline for approximately 2 hours during the maintenance window shown on the calendar. `/warn`, `/timeout` and `/dashboard/history` will be unavailable — use native Discord timeouts and log manually in #mod-logs during that time.", false, ["PH-0001", "PH-0004", "PH-0006"]),
  ann("AN-106", "Yuko promoted to Moderator ", "PH-0002", "info", 9, "Please join us in congratulating **Yuko**, promoted from Junior Moderator to Moderator!\n\nYuko has shown huge growth over the last quarter, especially in calm handling of heated late-night situations. Congratulations, Yuko; well deserved. ", false, ["PH-0001", "PH-0005", "PH-0009", "PH-0010"]),
  ann("AN-107", "New template: Ticket Response v1.6", "PH-0008", "info", 14, "The ticket response template now includes a **holding** message for tickets that take longer than 24 hours. Find it in Resources Templates.", false, ["PH-0001", "PH-0002", "PH-0010", "PH-0011"]),
  ann("AN-108", "Reminder: leave requests go through the portal", "PH-0003", "info", 21, "A friendly reminder that leave should be requested through the **Requests** page rather than in DMs — it keeps the roster accurate and protects your standing while you're away.", false, ["PH-0001", "PH-0002", "PH-0004", "PH-0005", "PH-0006"]),
];

/* ------------------------------------------------------------------ */
/*  Activity feed                                                      */
/* ------------------------------------------------------------------ */
const act = (id: string, staffId: string, type: ActivityItem["type"], message: string, hoursAgo: number, href: string | null = null): ActivityItem => ({
  id, staffId, type, message, href, createdAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
});

export const ACTIVITY_SEED: ActivityItem[] = [
  act("AC-2", "PH-0015", "training", "Bob completed Junior Moderator Academy · Module 4", 5, "/dashboard/training"),
  act("AC-3", "PH-0005", "evaluation", "Mora's Q2 evaluation was completed by Amai", 9, "/dashboard/evaluations"),
  act("AC-4", "PH-0011", "suggestion", "Milk submitted a staff suggestion: “Shift hand-off notes channel”", 14, "/dashboard/suggestions"),
  act("AC-5", "PH-0006", "announcement", "Aidyn posted “Handbook v3.2 — Emergency Procedures updated”", 22, "/dashboard/announcements"),
  act("AC-6", "PH-0009", "training", "Yuko started Moderator Training · Ticket Mastery", 30, "/dashboard/training"),
  act("AC-7", "PH-0007", "leave", "Bip's leave request was approved by Hydra", 41, "/dashboard/requests"),
  act("AC-8", "PH-0010", "moderation", "Rye moderated the Drag Trivia Night voice event", 52),
  act("AC-10", "PH-0019", "join", "Egg joined the staff team as a Junior Moderator", 96, "/dashboard/directory/PH-0019"),
  act("AC-12", "PH-0009", "promotion", "Yuko was promoted from Junior Moderator to Moderator", 216, "/dashboard/history"),
  act("AC-13", "PH-0008", "moderation", "Miko cleared the weekend ticket backlog (23 tickets)", 240),
  act("AC-14", "PH-0014", "standing", "Lena was placed on Probation", 1320, "/dashboard/history"),
];

/* ------------------------------------------------------------------ */
/*  History (audit trail)                                              */
/* ------------------------------------------------------------------ */
const hist = (id: string, staffId: string, type: HistoryEvent["type"], daysAgo: number, from: string | null, to: string | null, note: string, actorId: string | null = "PH-0002"): HistoryEvent => ({
  id, staffId, actorId, type, from, to, note, date: iso(-daysAgo, 14),
});

export const HISTORY_SEED: HistoryEvent[] = [
  hist("HS-1", "PH-0019", "added", 4, null, "junior_mod", "Joined the staff team via the summer recruitment round.", "PH-0001"),
  hist("HS-2", "PH-0007", "leave", 2, "active", "on_leave", "Approved leave for university exams. Expected back in 3 weeks.", "PH-0003"),
  hist("HS-4", "PH-0009", "promotion", 9, "junior_mod", "moderator", "Completed the Academy with a 92% assessment score and two strong evaluations.", "PH-0002"),
  hist("HS-5", "PH-0015", "milestone", 14, null, null, "Passed probationary review with an 8.1 overall.", "PH-0005"),
  hist("HS-8", "PH-0014", "standing_change", 55, "needs_improvement", "probation", "No contact for five weeks. Placed on probation pending response.", "PH-0004"),
  hist("HS-9", "PH-0008", "standing_change", 27, "good", "satisfactory", "Tone concerns in tickets; burnout discussed. Load being redistributed.", "PH-0004"),
  hist("HS-10", "PH-0006", "milestone", 40, null, "senior_mod", "Led the response to the largest raid in server history — 340 accounts banned in 12 minutes.", "PH-0001"),
  hist("HS-12", "PH-0005", "promotion", 99, "moderator", "senior_mod", "Two consecutive 8.5+ evaluations and consistent mentorship of junior staff.", "PH-0002"),
  hist("HS-14", "PH-0010", "milestone", 130, null, null, "Recognised as Staff Member of the Month for event support.", "PH-0003"),
  hist("HS-16", "PH-0003", "promotion", 380, "senior_mod", "admin", "Promoted to Administrator to lead events and partnerships.", "PH-0001"),
  hist("HS-17", "PH-0020", "removed", 200, "moderator", null, "Removed from staff following a code of conduct violation.", "PH-0001"),
];

/* ------------------------------------------------------------------ */
/*  Notifications (for the demo user, plus a few generic ones)         */
/* ------------------------------------------------------------------ */
const notif = (id: string, userId: string, type: Notification["type"], title: string, body: string, hoursAgo: number, href: string | null, read = false): Notification => ({
  id, userId, type, title, body, href, read, createdAt: new Date(Date.now() - hoursAgo * 3_600_000).toISOString(),
});

export const NOTIFICATIONS_SEED: Notification[] = [
  notif("NT-1", "PH-0001", "evaluation", "New evaluation available", "Amai completed your Q2 Leadership Review: 9.6 overall.", 3, "/dashboard/evaluations"),
  notif("NT-2", "PH-0001", "request", "Request awaiting review", "Bob submitted a schedule request that needs a decision.", 6, "/dashboard/requests"),
  notif("NT-4", "PH-0001", "announcement", "Urgent announcement", "Aidyn posted “Handbook v3.2 — Emergency Procedures updated”.", 22, "/dashboard/announcements"),
  notif("NT-5", "PH-0001", "training", "Training due soon", "Administrator Training · Policy & Crisis Leadership is due in 12 days.", 26, "/dashboard/training", true),
  notif("NT-6", "PH-0001", "promotion", "Staff promotion", "Yuko was promoted from Junior Moderator to Moderator.", 216, "/dashboard/history", true),
  notif("NT-7", "PH-0001", "evaluation_reminder", "Evaluations scheduled", "4 evaluations are scheduled over the next three weeks.", 48, "/dashboard/evaluations", true),
  notif("NT-8", "PH-0001", "system", "Welcome to the new Staff Portal", "This is a demo environment with sample data. Explore freely; nothing here affects the live server.", 240, "/dashboard", true),
];

/* ------------------------------------------------------------------ */
/*  Calendar (non-birthday events; birthdays are derived from staff)   */
/* ------------------------------------------------------------------ */
const ev = (id: string, title: string, type: CalendarEvent["type"], daysOffset: number, hour: number, durationHours: number | null, description: string, location: string | null = null, relatedStaffId: string | null = null): CalendarEvent => ({
  id, title, type, start: iso(daysOffset, hour), end: durationHours === null ? null : iso(daysOffset, hour + durationHours), allDay: durationHours === null, description, location, relatedStaffId,
});

export const CALENDAR_SEED: CalendarEvent[] = [
  ev("CE-1", "Weekly staff meeting", "meeting", 1, 19, 1, "Weekly sync: report queue health, upcoming events, open questions.", "Staff Voice"),
  ev("CE-2", "Moderation bot maintenance", "maintenance", 3, 2, 2, "Bot offline for upgrades. Use native timeouts and log manually.", null),
  ev("CE-3", "Evaluation: Bob", "evaluation", 5, 17, 1, "Probationary review with Mora.", "DM", "PH-0015"),
  ev("CE-4", "Drag Trivia Night", "server_event", 6, 20, 2, "Pride Month event. Two staff needed for voice moderation.", "Events Stage"),
  ev("CE-5", "Weekly staff meeting", "meeting", 8, 19, 1, "Weekly sync.", "Staff Voice"),
  ev("CE-6", "Evaluation: Milk", "evaluation", 9, 18, 1, "Q3 check-in with Aidyn.", "DM", "PH-0011"),
  ev("CE-7", "Training deadline: Senior Assessment (Mora)", "training", 9, 23, null, "Senior Moderator Training assessment due.", null, "PH-0005"),
  ev("CE-8", "Community Art Showcase", "server_event", 12, 18, 3, "Pride Month showcase. Gallery channel moderation needed.", "Art Gallery"),
  ev("CE-9", "Training deadline: Policy & Crisis Leadership (Carlos)", "training", 12, 23, null, "Administrator Training module due.", null, "PH-0001"),
  ev("CE-10", "Q3 evaluation cycle opens", "important", 7, 9, null, "Evaluators begin Q3 reviews.", null),
  ev("CE-11", "Weekly staff meeting", "meeting", 15, 19, 1, "Weekly sync.", "Staff Voice"),
  ev("CE-13", "Pride Closing Ceremony livestream", "server_event", 20, 19, 3, "Closing event with community awards. All hands.", "Events Stage"),
  ev("CE-14", "Evaluation: Egg", "evaluation", 22, 17, 1, "Probationary review with Mora.", "DM", "PH-0019"),
  ev("CE-15", "Server anniversary ", "important", 34, 12, null, "Pride Haven turns four!", null),
  ev("CE-16", "Weekly staff meeting", "meeting", -6, 19, 1, "Weekly sync.", "Staff Voice"),
  ev("CE-17", "Admin retro: raid response", "meeting", -4, 20, 1, "Blameless review of last month's raid wave.", "Admin Voice"),
  ev("CE-18", "Weekly staff meeting", "meeting", 22, 19, 1, "Weekly sync.", "Staff Voice"),
  ev("CE-19", "Weekly staff meeting", "meeting", 29, 19, 1, "Weekly sync.", "Staff Voice"),
];
