import type { Commendation, EvaluationSchedule, Team } from "@/lib/types";
import type { TeamService } from "../types";
import { governanceRequest } from "./permissions";
import { ApiError, apiRequest, apiRequestOk, requireApiObject } from "./client";

/**
 * Production adapter for teams, bulletins, commendations and evaluation cadences.
 * Written against pride-portal-backend-v1's route handlers. Key facts:
 * - Teams carry no focus/banner/avatar; exactly one nullable `leadId`; soft archive via DELETE.
 * - Bulletins are separate rows (pinned first), each requiring a title.
 * - There is no bulletin delete, no team stats, no quarter/publish evaluation model.
 * - Member rosters are joined server-side by /teams/:id/members.
 * Listing is N+1 by design (one member call per team) — the adapter keeps it to the
 * same shape the call sites already expect.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function str(value: unknown): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}
function optStr(value: unknown): string | null {
  return value === null || value === undefined ? null : typeof value === "string" ? value : null;
}
function intVal(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value) : null;
}
function items(payload: unknown, service: string): Record<string, unknown>[] {
  const data = requireApiObject(payload, service);
  if (!Array.isArray(data.items)) throw new ApiError(502, `${service} returned an unexpected response.`, "invalid_response");
  return data.items as Record<string, unknown>[];
}

/** The backend's calendar days are MM-DD-YYYY on the wire; the FE speaks ISO YYYY-MM-DD internally. */
function wireDayToIso(value: string): string | null {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value; // already ISO (e.g. if backend defaults ever change)
  const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(value);
  return m ? `${m[3]}-${m[1]}-${m[2]}` : null;
}
function isoDayToWire(value: string): string | null {
  if (/^\d{2}-\d{2}-\d{4}$/.test(value)) return value; // already wire format
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? `${m[2]}-${m[3]}-${m[1]}` : null;
}

interface TeamRow { id: string; slug: string; name: string; description: string; color: string | null; leadId: string | null; archivedAt: string | null; createdAt: string; createdBy: string | null }
interface BulletinRow { id: string; teamId: string; title: string; body: string; pinned: boolean; createdAt: string; createdBy: string | null }

function teamRow(row: Record<string, unknown>, service = "Teams service"): TeamRow {
  const id = str(row.id), slug = str(row.slug), name = str(row.name), createdAt = str(row.createdAt);
  if (!id || !slug || !name || !createdAt) {
    throw new ApiError(502, `${service} returned an incomplete team.`, "invalid_response");
  }
  return {
    id, slug, name,
    description: typeof row.description === "string" ? row.description : "",
    color: optStr(row.color),
    leadId: optStr(row.leadId),
    archivedAt: optStr(row.archivedAt),
    createdAt,
    createdBy: optStr(row.createdBy),
  };
}

function bulletinRow(row: Record<string, unknown>, service = "Team bulletins"): BulletinRow {
  const id = str(row.id), teamId = str(row.teamId), title = str(row.title), createdAt = str(row.createdAt);
  if (!id || !teamId || !title || !createdAt) {
    throw new ApiError(502, `${service} returned an incomplete bulletin.`, "invalid_response");
  }
  return {
    id, teamId, title,
    body: typeof row.body === "string" ? row.body : "",
    pinned: row.pinned === true,
    createdAt,
    createdBy: optStr(row.createdBy),
  };
}

async function teamWithExtras(row: TeamRow): Promise<Team> {
  const [membersPayload, bulletinsPayload] = await Promise.all([
    apiRequest<unknown>(`/teams/${encodeURIComponent(row.id)}/members`),
    apiRequest<unknown>(`/teams/${encodeURIComponent(row.id)}/bulletins`),
  ]);
  const memberIds = items(membersPayload, "Team members").flatMap((m) => {
    const staffId = str(m.staffId);
    return staffId ? [staffId] : [];
  });
  const bulletins = items(bulletinsPayload, "Team bulletins").flatMap((b) => {
    try {
      const parsed = bulletinRow(b);
      return [{ id: parsed.id, authorId: parsed.createdBy, title: parsed.title, body: parsed.body, pinned: parsed.pinned, createdAt: parsed.createdAt }];
    } catch {
      return [];
    }
  });
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    description: row.description,
    color: row.color,
    mentorId: row.leadId,
    memberIds,
    createdAt: row.createdAt,
    createdBy: row.createdBy,
    archived: row.archivedAt !== null,
    bulletins,
  };
}

async function listTeams(includeArchived: boolean): Promise<Team[]> {
  const payload = await apiRequest<unknown>(`/teams${includeArchived ? "?includeArchived=true" : ""}`);
  const rows = items(payload, "Teams service").map((r) => teamRow(r));
  return Promise.all(rows.map((row) => teamWithExtras(row)));
}

export const apiTeamService: TeamService = {
  list(includeArchived = false) {
    return listTeams(includeArchived);
  },
  async getById(id) {
    const teams = await listTeams(true);
    return teams.find((t) => t.id === id) ?? null;
  },
  async getForStaff(staffId) {
    const teams = await listTeams(false);
    return teams.find((t) => t.memberIds.includes(staffId) || t.mentorId === staffId) ?? null;
  },
  async create(input) {
    // The backend requires a slug; the UI derives one from the name and lets the Owner edit it.
    const row = requireApiObject(await governanceRequest<unknown>("/teams", {
      method: "POST",
      body: JSON.stringify({
        slug: input.slug,
        name: input.name,
        description: input.description ?? "",
        ...(input.color !== undefined ? { color: input.color } : {}),
        ...(input.mentorId ? { leadId: input.mentorId } : {}),
      }),
    }), "Teams service");
    const created = teamRow(row);
    // POST /teams does not attach members; populate the roster explicitly.
    return teamWithExtras(created);
  },
  async update(teamId, patch) {
    const row = requireApiObject(await governanceRequest<unknown>(`/teams/${encodeURIComponent(teamId)}`, {
      method: "PATCH",
      body: JSON.stringify({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.color !== undefined ? { color: patch.color } : {}),
        ...(patch.mentorId !== undefined ? { leadId: patch.mentorId } : {}),
      }),
    }), "Teams service");
    return teamWithExtras(teamRow(row));
  },
  async archive(teamId) {
    // The backend archives (soft delete); there is no un-archive.
    await apiRequestOk(`/teams/${encodeURIComponent(teamId)}`, { method: "DELETE" });
  },
  async setMembers(teamId, memberIds, _actorId) {
    const teams = await listTeams(true);
    const current = teams.find((t) => t.id === teamId);
    if (!current) throw new ApiError(404, "Team not found.", "not_found");
    const before = new Set(current.memberIds);
    const after = new Set(memberIds);
    const toAdd = [...after].filter((id) => !before.has(id));
    const toRemove = [...before].filter((id) => !after.has(id));
    for (const staffId of toAdd) {
      await governanceRequest<unknown>(`/teams/${encodeURIComponent(teamId)}/members`, { method: "POST", body: JSON.stringify({ staffId }) });
    }
    for (const staffId of toRemove) {
      await apiRequestOk(`/teams/${encodeURIComponent(teamId)}/members?staffId=${encodeURIComponent(staffId)}`, { method: "DELETE" });
    }
    const updated = (await listTeams(true)).find((t) => t.id === teamId);
    if (!updated) throw new ApiError(502, "The team could not be reloaded after the roster change.", "invalid_response");
    return updated;
  },
  async postBulletin(teamId, input) {
    requireApiObject(await governanceRequest<unknown>(`/teams/${encodeURIComponent(teamId)}/bulletins`, {
      method: "POST",
      body: JSON.stringify({ title: input.title, body: input.body, pinned: input.pinned }),
    }), "Team bulletins");
    const updated = (await listTeams(true)).find((t) => t.id === teamId);
    if (!updated) throw new ApiError(502, "The team could not be reloaded after posting.", "invalid_response");
    return updated;
  },
  async listCommendations(staffId) {
    const payload = await apiRequest<unknown>(`/commendations${staffId ? `?staffId=${encodeURIComponent(staffId)}` : ""}`);
    return items(payload, "Commendations service").map((row): Commendation => {
      const id = str(row.id), recipient = str(row.staffId), message = str(row.message), createdAt = str(row.createdAt);
      if (!id || !recipient || !message || !createdAt) {
        throw new ApiError(502, "The commendations service returned an incomplete commendation.", "invalid_response");
      }
      return { id, staffId: recipient, teamId: optStr(row.teamId), message, createdAt, createdBy: optStr(row.createdBy) };
    });
  },
  async commend(input, _actorId) {
    const row = requireApiObject(await governanceRequest<unknown>("/commendations", {
      method: "POST",
      body: JSON.stringify({ staffId: input.staffId, message: input.message, ...(input.teamId ? { teamId: input.teamId } : {}) }),
    }), "Commendations service");
    const id = str(row.id), recipient = str(row.staffId), message = str(row.message), createdAt = str(row.createdAt);
    if (!id || !recipient || !message || !createdAt) {
      throw new ApiError(502, "The commendations service returned an incomplete commendation.", "invalid_response");
    }
    return { id, staffId: recipient, teamId: optStr(row.teamId), message, createdAt, createdBy: optStr(row.createdBy) };
  },
  async listSchedules(filter = {}) {
    // The backend has no staffId query parameter; filter client-side.
    const payload = await apiRequest<unknown>("/evaluation-schedules");
    return items(payload, "Evaluation schedules").map(scheduleDto).filter((s) => !filter.staffId || s.staffId === filter.staffId);
  },
  async upsertSchedule(input) {
    const row = requireApiObject(await governanceRequest<unknown>("/evaluation-schedules", {
      method: "POST",
      body: JSON.stringify({
        staffId: input.staffId,
        ...(input.cadenceDays !== undefined ? { cadenceDays: input.cadenceDays } : {}),
        ...(() => {
          if (input.nextDueAt === undefined || input.nextDueAt === null) return {};
          const wire = isoDayToWire(input.nextDueAt);
          return wire ? { nextDueAt: wire } : {};
        })(),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
      }),
    }), "Evaluation schedules");
    return scheduleDto(row);
  },
  async updateSchedule(id, patch) {
    const row = requireApiObject(await governanceRequest<unknown>("/evaluation-schedules", {
      method: "PATCH",
      body: JSON.stringify({
        id,
        ...(patch.cadenceDays !== undefined ? { cadenceDays: patch.cadenceDays } : {}),
        ...(() => {
          if (patch.nextDueAt === undefined) return {};
          const wire = isoDayToWire(patch.nextDueAt);
          return wire ? { nextDueAt: wire } : {};
        })(),
        ...(patch.assigneeId !== undefined ? { assigneeId: patch.assigneeId } : {}),
      }),
    }), "Evaluation schedules");
    return scheduleDto(row);
  },
};

function scheduleDto(row: Record<string, unknown>): EvaluationSchedule {
  const id = str(row.id), staffId = str(row.staffId), rawDue = str(row.nextDueAt), createdAt = str(row.createdAt), updatedAt = str(row.updatedAt);
  if (!id || !staffId || !rawDue || !createdAt || !updatedAt) {
    throw new ApiError(502, "The evaluation-schedules service returned an incomplete schedule.", "invalid_response");
  }
  const nextDueAt = wireDayToIso(rawDue);
  if (!nextDueAt) {
    throw new ApiError(502, "The evaluation-schedules service returned an unrecognized date.", "invalid_response");
  }
  const cadenceDays = intVal(row.cadenceDays);
  if (cadenceDays === null || cadenceDays < 7 || cadenceDays > 365) {
    throw new ApiError(502, "The evaluation-schedules service returned an invalid cadence.", "invalid_response");
  }
  return {
    id, staffId,
    cadenceDays,
    nextDueAt: nextDueAt.slice(0, 10),
    lastCompletedAt: optStr(row.lastCompletedAt),
    assigneeId: optStr(row.assigneeId),
    createdAt, updatedAt,
  };
}
