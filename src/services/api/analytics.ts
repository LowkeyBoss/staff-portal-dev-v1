import type { AnalyticsService, PortalMetrics } from "../types";
import { ApiError, apiRequest, requireApiObject } from "./client";

/**
 * Production adapter for /analytics (view:analytics). The endpoint already
 * aggregates everything; the frontend renders exactly what it receives.
 * Numbers the backend cannot know (page views, messages, quiz scores) do not
 * exist in this contract and are not synthesized.
 */
function num(row: unknown, fallback = 0): number {
  return typeof row === "number" && Number.isFinite(row) ? row : fallback;
}
function numOrNull(row: unknown): number | null {
  return typeof row === "number" && Number.isFinite(row) ? Math.round(row) : null;
}
function recordOf(row: unknown): Record<string, unknown> {
  return typeof row === "object" && row !== null && !Array.isArray(row) ? row as Record<string, unknown> : {};
}
const intRecord = (row: unknown): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(recordOf(row))) if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
  return out;
};

export const apiAnalyticsService: AnalyticsService = {
  async getMetrics(): Promise<PortalMetrics> {
    const payload = requireApiObject(await apiRequest<unknown>("/analytics"), "Analytics service");
    const staff = recordOf(payload.staff);
    const documents = recordOf(payload.documents);
    const training = recordOf(payload.training);
    const evaluations = recordOf(payload.evaluations);
    const applications = recordOf(payload.applications);
    const suggestions = recordOf(payload.suggestions);
    const sensitiveRaw = payload.sensitive;
    if (typeof payload.generatedAt !== "string") {
      throw new ApiError(502, "The analytics service returned an incomplete response.", "invalid_response");
    }
    return {
      generatedAt: payload.generatedAt,
      staff: {
        total: num(staff.total),
        active: num(staff.active),
        suspended: num(staff.suspended),
        goodStanding: num(staff.goodStanding),
        joinedLast30: num(staff.joinedLast30),
        byRank: intRecord(staff.byRank),
      },
      documents: { total: num(documents.total), published: num(documents.published), drafts: num(documents.drafts) },
      training: { assignments: num(training.assignments), completed: num(training.completed) },
      evaluations: {
        total: num(evaluations.total),
        completedLast90: num(evaluations.completedLast90),
        averageScore: numOrNull(evaluations.averageScore),
      },
      applications: { total: num(applications.total), last30: num(applications.last30), accepted: num(applications.accepted) },
      suggestions: { total: num(suggestions.total), open: num(suggestions.open), implemented: num(suggestions.implemented) },
      sensitive: sensitiveRaw === null || sensitiveRaw === undefined ? null : (() => {
        const sensitive = recordOf(sensitiveRaw);
        const logins = recordOf(sensitive.logins);
        const audit = recordOf(sensitive.audit);
        const records = recordOf(sensitive.records);
        return {
          logins: { last7: num(logins.last7), failedLast7: num(logins.failedLast7) },
          audit: { last7: num(audit.last7), critical: num(audit.critical) },
          records: { warnings: num(records.warnings), last30: num(records.last30) },
        };
      })(),
    };
  },
};
