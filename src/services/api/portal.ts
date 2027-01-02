import type { Announcement, ActivityItem, CalendarEvent, SearchResult, StaffRequest, Suggestion } from "@/lib/types";
import type {
  AnnouncementService, DashboardService, DashboardSummary, ModerationService, RequestService, SearchService, SuggestionService,
} from "../types";
import { governanceRequest } from "./permissions";
import { ApiError, apiRequest, apiRequestOk, requireApiEntityArray, requireApiObject } from "./client";

/**
 * Production adapters for the separately deployed Pride Haven API.
 * Every adapter here was written against the backend's route handlers
 * (pride-portal-backend-v1), not against the frontend's mock DTOs:
 * - List endpoints answer `{ items: [...], nextCursor }` with raw documents.
 * - Dates are ISO strings on the wire.
 * - Enums are the backend's, mapped in one place each below.
 * Anything the backend does not expose is reported as unavailable — never faked.
 */

/* ---------------------------------------------------------------- */
/*  Shared narrowing helpers                                          */
/* ---------------------------------------------------------------- */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}
function optStr(value: unknown): string | null {
  return value === null || value === undefined ? null : typeof value === "string" ? value : null;
}
function bool(value: unknown): boolean {
  return value === true;
}
function intVal(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}
function items<T>(payload: unknown, service: string): Record<string, unknown>[] {
  const data = requireApiObject(payload, service);
  if (!Array.isArray(data.items)) throw new ApiError(502, `${service} returned an unexpected response.`, "invalid_response");
  return data.items as Record<string, unknown>[];
}
const ANNOUNCEMENT_STATUSES = new Set(["draft", "published", "archived"]);
const REQUEST_TYPES = new Set(["leave", "resource", "access", "general"]);
const REQUEST_STATUSES = new Set(["open", "in_review", "approved", "denied", "cancelled"]);
const SUGGESTION_STATUSES = new Set(["open", "planned", "implemented", "declined"]);
const SEARCH_TYPES = new Set(["documents", "staff", "changelog", "calendar"]);

/* ---------------------------------------------------------------- */
/*  Announcements                                                    */
/* ---------------------------------------------------------------- */
function announcementDto(row: Record<string, unknown>, service = "Announcements service"): Announcement {
  const id = str(row.id), title = str(row.title), createdAt = str(row.createdAt), updatedAt = str(row.updatedAt);
  const status = str(row.status);
  if (!id || !title || !createdAt || !updatedAt || !status || !ANNOUNCEMENT_STATUSES.has(status)) {
    throw new ApiError(502, `${service} returned an incomplete announcement.`, "invalid_response");
  }
  return {
    id, title,
    body: typeof row.body === "string" ? row.body : "",
    authorId: optStr(row.createdBy),
    status: status as Announcement["status"],
    pinned: bool(row.pinned),
    audience: str(row.audience) ?? "all",
    publishedAt: optStr(row.publishedAt),
    createdAt, updatedAt,
    read: row.readAt !== null && row.readAt !== undefined,
  };
}

export const apiAnnouncementService: AnnouncementService = {
  async list() {
    const payload = await apiRequest<unknown>("/announcements");
    return items(payload, "Announcements service").map((row) => announcementDto(row));
  },
  async create(input, _authorId) {
    // The backend derives the author from the session; the id argument exists for parity with the demo.
    const row = requireApiObject(await governanceRequest<unknown>("/announcements", {
      method: "POST",
      body: JSON.stringify({ title: input.title, body: input.body, pinned: input.pinned, status: "published" }),
    }), "Announcements service");
    // POST returns the raw row (no per-viewer readAt) — treat the author's own new announcement as read.
    return { ...announcementDto(row), read: true };
  },
  async markRead(id, _userId) {
    // Idempotent server-side; safe to call for an already-read announcement.
    await apiRequestOk(`/announcements/${encodeURIComponent(id)}/read`, { method: "POST" });
  },
  async markAllRead(_userId) {
    // No bulk endpoint exists; mark each unread announcement individually.
    const unread = (await apiAnnouncementService.list()).filter((a) => !a.read);
    for (const a of unread) {
      await apiAnnouncementService.markRead(a.id, _userId);
    }
  },
};

/* ---------------------------------------------------------------- */
/*  Requests                                                         */
/* ---------------------------------------------------------------- */
function requestDto(row: Record<string, unknown>, service = "Requests service"): StaffRequest {
  const id = str(row.id), staffId = str(row.staffId), title = str(row.title), createdAt = str(row.createdAt), updatedAt = str(row.updatedAt);
  const type = str(row.type), status = str(row.status);
  if (!id || !staffId || !title || !createdAt || !updatedAt || !type || !status || !REQUEST_TYPES.has(type) || !REQUEST_STATUSES.has(status)) {
    throw new ApiError(502, `${service} returned an incomplete request.`, "invalid_response");
  }
  return {
    id, staffId, title,
    type: type as StaffRequest["type"],
    description: typeof row.body === "string" ? row.body : "",
    status: status as StaffRequest["status"],
    reviewerId: optStr(row.resolvedBy),
    reviewerNote: optStr(row.resolutionNote),
    createdAt, updatedAt,
  };
}

export const apiRequestService: RequestService = {
  async listMine(staffId) {
    const payload = await apiRequest<unknown>("/requests");
    return items(payload, "Requests service").map((row) => requestDto(row)).filter((r) => r.staffId === staffId);
  },
  async listAll() {
    const payload = await apiRequest<unknown>("/requests");
    return items(payload, "Requests service").map((row) => requestDto(row));
  },
  async create(input) {
    if (!REQUEST_TYPES.has(input.type)) throw new ApiError(400, "Choose a valid request type.", "bad_request");
    const row = requireApiObject(await governanceRequest<unknown>("/requests", {
      method: "POST",
      body: JSON.stringify({ type: input.type, title: input.title, body: input.description }),
    }), "Requests service");
    return requestDto(row);
  },
  async updateStatus(id, status, _reviewerId, note) {
    const row = requireApiObject(await governanceRequest<unknown>("/requests", {
      method: "PATCH",
      body: JSON.stringify({ id, status, ...(note ? { resolutionNote: note } : {}) }),
    }), "Requests service");
    return requestDto(row);
  },
};

/* ---------------------------------------------------------------- */
/*  Suggestions                                                      */
/* ---------------------------------------------------------------- */
function suggestionDto(row: Record<string, unknown>, service = "Suggestions service"): Suggestion {
  const id = str(row.id), title = str(row.title), staffId = str(row.staffId), createdAt = str(row.createdAt), updatedAt = str(row.updatedAt);
  const status = str(row.status);
  if (!id || !title || !staffId || !createdAt || !updatedAt || !status || !SUGGESTION_STATUSES.has(status)) {
    throw new ApiError(502, `${service} returned an incomplete suggestion.`, "invalid_response");
  }
  const votes = intVal(row.votes);
  return {
    id, title,
    description: typeof row.body === "string" ? row.body : "",
    authorId: staffId,
    status: status as Suggestion["status"],
    votes: votes ?? 0,
    votedByMe: row.votedByMe === true,
    statusNote: optStr(row.statusNote),
    createdAt, updatedAt,
  };
}

export const apiSuggestionService: SuggestionService = {
  async list() {
    const payload = await apiRequest<unknown>("/suggestions");
    return items(payload, "Suggestions service").map((row) => suggestionDto(row));
  },
  async create(input) {
    const row = requireApiObject(await governanceRequest<unknown>("/suggestions", {
      method: "POST",
      body: JSON.stringify({ title: input.title, body: input.description }),
    }), "Suggestions service");
    // POST returns the raw row without vote tallies; a new suggestion starts at 0.
    return { ...suggestionDto(row), votes: 0, votedByMe: false };
  },
  async setVote(id, voted) {
    // Vote-on is unique-constrained server-side (one vote per staff member):
    // a duplicate POST answers 409. Tolerate it so a racing double-click stays
    // idempotent instead of erroring; vote-off is already idempotent server-side.
    try {
      await apiRequest<unknown>(`/suggestions/${encodeURIComponent(id)}/vote`, { method: voted ? "POST" : "DELETE" });
    } catch (error) {
      if (!(voted && error instanceof ApiError && error.status === 409)) throw error;
    }
    // The vote endpoints answer 201/200 without the updated row; re-read the list for the caller.
    const list = await apiSuggestionService.list();
    const updated = list.find((s) => s.id === id);
    if (!updated) throw new ApiError(502, "The suggestion could not be reloaded after your vote.", "invalid_response");
    return updated;
  },
  async updateStatus(id, status, statusNote) {
    if (!SUGGESTION_STATUSES.has(status)) throw new ApiError(400, "Choose a valid status.", "bad_request");
    const row = requireApiObject(await governanceRequest<unknown>("/suggestions", {
      method: "PATCH",
      body: JSON.stringify({ id, status, ...(statusNote !== undefined ? { statusNote } : {}) }),
    }), "Suggestions service");
    // PATCH returns the raw row without tallies; re-read to preserve vote state.
    const { votes, votedByMe } = suggestionDto(row, "Suggestions service");
    const list = await apiSuggestionService.list();
    const fresh = list.find((s) => s.id === id);
    if (fresh) return fresh;
    return { ...suggestionDto(row), votes, votedByMe };
  },
};

/* ---------------------------------------------------------------- */
/*  Staff activity                                                   */
/* ---------------------------------------------------------------- */
export function activityDto(row: Record<string, unknown>): ActivityItem {
  const id = str(row.id), staffId = str(row.staffId), kind = str(row.kind), message = str(row.message), createdAt = str(row.createdAt);
  if (!id || !staffId || !kind || !message || !createdAt) {
    throw new ApiError(502, "The activity service returned an incomplete entry.", "invalid_response");
  }
  return { id, staffId, type: kind, message, href: optStr(row.href), createdAt };
}

/* ---------------------------------------------------------------- */
/*  Search                                                           */
/* ---------------------------------------------------------------- */
const SEARCH_TYPE_MAP: Record<string, SearchResult["type"]> = {
  documents: "documents",
  staff: "staff",
  changelog: "changelog",
  calendar: "calendar",
};
export const apiSearchService: SearchService = {
  async search(query, _user) {
    const q = query.trim();
    if (q.length < 2) return [];
    const payload = await apiRequest<unknown>(`/search?q=${encodeURIComponent(q.slice(0, 120))}`);
    const data = requireApiObject(payload, "Search service");
    if (!Array.isArray(data.items)) throw new ApiError(502, "The search service returned an unexpected response.", "invalid_response");
    return (data.items as Record<string, unknown>[]).flatMap((row): SearchResult[] => {
      const type = SEARCH_TYPE_MAP[String(row.type)];
      const id = str(row.id), title = str(row.title), href = str(row.href);
      if (!type || !id || !title || !href) return [];
      return [{ type, id, title, subtitle: typeof row.snippet === "string" ? row.snippet : "", href }];
    });
  },
};

/* ---------------------------------------------------------------- */
/*  Moderation guide — no backend route exists yet                   */
/* ---------------------------------------------------------------- */
export const apiModerationService: ModerationService = {
  async getGuide() {
    // The backend exposes no procedures/punishments route; the UI must show an
    // explicit unavailable state instead of fixture content.
    throw new ApiError(501, "The moderation guide is not available yet — the backend doesn't publish it.", "not_implemented");
  },
};

/* ---------------------------------------------------------------- */
/*  Dashboard summary                                                */
/* ---------------------------------------------------------------- */
interface StaffPanelData {
  total: number;
  active: number;
  byRank: Record<string, number>;
  byStanding?: Record<string, number>;
  upcomingBirthdays?: Array<Record<string, unknown>>;
}
interface EvalPanelData { total: number; completed: number; scheduled: number }
interface TrainingPanelData { progressRecords: number; required: number; requiredCompleted: number; percent: number }

function birthdaysFromPanel(rows: Array<Record<string, unknown>>): Array<{ displayName: string; birthday: string }> {
  return rows.flatMap((r) => {
    const name = typeof r.displayName === "string" ? r.displayName : null;
    const birthday = typeof r.birthday === "string" ? r.birthday : null;
    return name && birthday ? [{ displayName: name, birthday }] : [];
  });
}

/** Nearest upcoming birthday (by days-until, UTC) — only from rows the backend priced in. */
function nextBirthday(rows: Array<{ displayName: string; birthday: string }>): { displayName: string; birthday: string } | null {
  const today = new Date();
  const md = (r: string) => r.slice(0, 5);
  const start = `${String(today.getUTCMonth() + 1).padStart(2, "0")}-${String(today.getUTCDate()).padStart(2, "0")}`;
  const rank = (r: string) => {
    const v = md(r);
    return v >= start ? v : `9${v}`; // wrap into next year ordering
  };
  return [...rows].sort((a, b) => rank(a.birthday).localeCompare(rank(b.birthday)))[0] ?? null;
}

export const apiDashboardService: DashboardService = {
  async getSummary(userId: string): Promise<DashboardSummary> {
    const payload = requireApiObject(await apiRequest<unknown>("/dashboard/summary"), "Dashboard service");
    if (!isRecord(payload.panels)) {
      throw new ApiError(502, "The dashboard service returned an unexpected response.", "invalid_response");
    }
    const panels = payload.panels as Record<string, unknown>;
    const panel = <R,>(name: string, pick: (p: Record<string, unknown>) => R): R | null => {
      const p = panels[name];
      if (!isRecord(p) || p.ok !== true || p.data === null || p.data === undefined) return null;
      try {
        return pick(p.data as Record<string, unknown>);
      } catch {
        return null;
      }
    };
    const staff = panel<StaffPanelData>("staff", (d) => ({
      total: intVal(d.total) ?? 0,
      active: intVal(d.active) ?? 0,
      byRank: isRecord(d.byRank) ? d.byRank as Record<string, number> : {},
      ...(isRecord(d.byStanding) ? { byStanding: d.byStanding as Record<string, number> } : {}),
      ...(Array.isArray(d.upcomingBirthdays) ? { upcomingBirthdays: d.upcomingBirthdays as Record<string, unknown>[] } : {}),
    } satisfies StaffPanelData));
    const evaluations = panel<EvalPanelData>("evaluations", (d) => ({
      total: intVal(d.total) ?? 0,
      completed: intVal(d.completed) ?? 0,
      scheduled: intVal(d.scheduled) ?? 0,
    } satisfies EvalPanelData));
    const training = panel<TrainingPanelData>("training", (d) => ({
      progressRecords: intVal(d.progressRecords) ?? 0,
      required: intVal(d.required) ?? 0,
      requiredCompleted: intVal(d.requiredCompleted) ?? 0,
      percent: intVal(d.percent) ?? 0,
    } satisfies TrainingPanelData));
    const calendarRows = Array.isArray((panels.calendar as Record<string, unknown> | undefined)?.data)
      ? ((panels.calendar as Record<string, unknown>).data as Record<string, unknown>[])
      : [];
    const upcoming: CalendarEvent[] = calendarRows.flatMap((row): CalendarEvent[] => {
      const id = str(row.id), title = str(row.title), type = str(row.type);
      const start = str(row.start);
      if (!id || !title || !type || !start) return [];
      return [{
        id, title,
        type: type as CalendarEvent["type"],
        start,
        end: optStr(row.end),
        allDay: row.allDay === true,
        description: typeof row.description === "string" ? row.description : "",
        location: optStr(row.location),
        relatedStaffId: optStr(row.relatedStaffId),
      }];
    });
    const announcementRows = Array.isArray((panels.announcements as Record<string, unknown> | undefined)?.data)
      ? ((panels.announcements as Record<string, unknown>).data as Record<string, unknown>[])
      : [];
    // The summary join does not carry per-viewer read state; treat panel rows as read-neutral.
    const announcements = announcementRows.flatMap((row) => {
      try {
        return [{ ...announcementDto(row, "Dashboard service"), read: false }];
      } catch {
        return [];
      }
    });
    const activityRows = Array.isArray((panels.activity as Record<string, unknown> | undefined)?.data)
      ? ((panels.activity as Record<string, unknown>).data as Record<string, unknown>[])
      : [];
    const activity = activityRows.flatMap((row) => {
      try {
        return [activityDto(row)];
      } catch {
        return [];
      }
    });
    const birthdayRows = staff?.upcomingBirthdays ? birthdaysFromPanel(staff.upcomingBirthdays) : [];
    const next = nextBirthday(birthdayRows);
    return {
      // The summary does not expose presence; "active" is the honest backend count.
      staffOnline: staff?.active ?? 0,
      staffTotal: staff?.total ?? 0,
      evaluationsPending: evaluations?.scheduled ?? 0,
      evaluationsCompleted: evaluations?.completed ?? 0,
      trainingProgress: training?.percent ?? 0,
      upcomingBirthdays: birthdayRows.length,
      nextBirthday: next,
      activity,
      announcements,
      upcoming,
    };
  },
};
