import type { StaffRequest, Suggestion } from "@/lib/types";
import { uid } from "@/lib/utils";
import { REQUEST_STATUS_META, REQUEST_TYPE_META, SUGGESTION_STATUS_META } from "@/data/community";
import type { RequestService, SuggestionService } from "../types";
import { clone, commit, delay, getState, nowIso, pushActivity, pushNotification, staffName } from "./store";
import { requireDemoPermission } from "./security";

const newestFirst = <T extends { createdAt: string }>(a: T, b: T) => b.createdAt.localeCompare(a.createdAt);

export const mockRequestService: RequestService = {
  async listMine(staffId) {
    await delay();
    return clone(getState().requests.filter((r) => r.staffId === staffId)).sort(newestFirst);
  },
  async listAll() {
    await delay();
    return clone(getState().requests).sort(newestFirst);
  },
  async create(input) {
    requireDemoPermission("create:requests");
    await delay(1.2);
    const request: StaffRequest = { id: uid("RQ"), ...input, status: "pending", reviewerId: null, reviewerNote: null, createdAt: nowIso(), updatedAt: nowIso() };
    getState().requests.unshift(request);
    pushActivity(input.staffId, "request", `${staffName(input.staffId)} submitted a ${REQUEST_TYPE_META[input.type].label.toLowerCase()}`, "/dashboard/requests");
    getState().staff.filter((s) => s.role === "admin" || s.role === "owner").forEach((s) => pushNotification(s.id, "request", "New staff request", `${staffName(input.staffId)}: ${input.title}`, "/dashboard/requests"));
    commit();
    return clone(request);
  },
  async updateStatus(id, status, reviewerId, note) {
    requireDemoPermission("manage:requests");
    await delay();
    const r = getState().requests.find((x) => x.id === id);
    if (!r) throw new Error("Request not found.");
    r.status = status;
    r.reviewerId = reviewerId;
    r.reviewerNote = note || r.reviewerNote;
    r.updatedAt = nowIso();
    pushNotification(r.staffId, "request", `Request ${REQUEST_STATUS_META[status].label.toLowerCase()}`, `${staffName(reviewerId)} marked “${r.title}” as ${REQUEST_STATUS_META[status].label}.`, "/dashboard/requests");
    commit();
    return clone(r);
  },
};

export const mockSuggestionService: SuggestionService = {
  async list() {
    await delay();
    return clone(getState().suggestions).sort(newestFirst);
  },
  async create(input) {
    requireDemoPermission("create:suggestions");
    await delay(1);
    const suggestion: Suggestion = { id: uid("SG"), ...input, status: "considering", votes: [input.authorId], createdAt: nowIso(), updatedAt: nowIso() };
    getState().suggestions.unshift(suggestion);
    pushActivity(input.authorId, "suggestion", `${staffName(input.authorId)} submitted a staff suggestion: “${input.title}”`, "/dashboard/suggestions");
    commit();
    return clone(suggestion);
  },
  async toggleVote(id, userId) {
    await delay(0.25);
    const s = getState().suggestions.find((x) => x.id === id);
    if (!s) throw new Error("Suggestion not found.");
    s.votes = s.votes.includes(userId) ? s.votes.filter((v) => v !== userId) : [...s.votes, userId];
    commit();
    return clone(s);
  },
  async updateStatus(id, status) {
    requireDemoPermission("manage:suggestions");
    await delay(0.5);
    const s = getState().suggestions.find((x) => x.id === id);
    if (!s) throw new Error("Suggestion not found.");
    s.status = status;
    s.updatedAt = nowIso();
    pushNotification(s.authorId, "system", "Suggestion status updated", `“${s.title}” is now ${SUGGESTION_STATUS_META[status].label}.`, "/dashboard/suggestions");
    commit();
    return clone(s);
  },
};
