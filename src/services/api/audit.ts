import type { AuditEntry, AuditSeverity } from "@/lib/types";
import type { AuditService, AuditStats } from "../types";
import { governanceRequest } from "./permissions";
import { requireApiEntityArray } from "./client";

export function auditStats(entries: AuditEntry[]): AuditStats {
  const counts = (values: string[]) => [...new Set(values)].map((value) => ({ value, count: values.filter((v) => v === value).length })).sort((a, b) => b.count - a.count);
  const today = new Date().toISOString().slice(0, 10);
  return {
    total: entries.length, today: entries.filter((e) => e.at.startsWith(today)).length,
    critical: entries.filter((e) => e.severity === "critical").length,
    byAction: counts(entries.map((e) => e.action)).map((e) => ({ action: e.value, count: e.count })),
    bySeverity: counts(entries.map((e) => e.severity)).map((e) => ({ severity: e.value as AuditSeverity, count: e.count })),
    byActor: counts(entries.map((e) => e.actorName)).map((e) => ({ actor: e.value, count: e.count })),
    timeline: Array.from({ length: 14 }, (_, i) => {
      const date = new Date(); date.setUTCDate(date.getUTCDate() - 13 + i);
      const day = date.toISOString().slice(0, 10);
      return { label: day, value: entries.filter((e) => e.at.startsWith(day)).length };
    }),
  };
}
export const apiAuditService: AuditService = {
  async list(filters) {
    const payload = await governanceRequest<unknown>(`/audit?limit=${Math.min(800, Math.max(1, filters?.limit ?? 800))}`);
    const entries = requireApiEntityArray<AuditEntry>(payload, "entries", "Audit service");
    return entries.filter((e) => (!filters?.actorId || e.actorId === filters.actorId) && (!filters?.targetId || e.targetId === filters.targetId) && (!filters?.severity || filters.severity === "all" || e.severity === filters.severity) && (!filters?.action || filters.action === "all" || e.action === filters.action) && (!filters?.query || `${e.summary} ${e.actorName}`.toLowerCase().includes(filters.query.toLowerCase())));
  },
  async stats() { return auditStats(await apiAuditService.list()); },
  async record() { throw new Error("Audit events are recorded by authorized server operations, not supplied by clients."); },
};
