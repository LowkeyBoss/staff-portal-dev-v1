import type { AuditEntry, AuditSeverity } from "@/lib/types";
import type { AuditService, AuditStats } from "../types";
import { governanceRequest } from "./permissions";
import { ApiError, requireApiObject, requireApiEntityArray } from "./client";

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
    const entries: AuditEntry[] = [];
    const seen = new Set<string>();
    const severityMap: Record<string, AuditSeverity> = {low:'info',moderate:'notice',high:'warning',critical:'critical'};
    let cursor = '';
    do {
      const params = new URLSearchParams({limit:'100'});
      if(cursor) params.set('cursor',cursor);
      if(filters?.actorId) params.set('actorId',filters.actorId);
      if(filters?.action && filters.action!=='all') params.set('action',filters.action);
      const payload = requireApiObject(await governanceRequest<unknown>(`/audit?${params}`),'Audit');
      for(const row of requireApiEntityArray<Record<string,unknown>>(payload,'items','Audit')) {
        if(typeof row.id!=='string'||typeof row.createdAt!=='string'||typeof row.action!=='string'||!severityMap[String(row.severity)]) throw new ApiError(502,'Unexpected audit event.','invalid_response');
        const text=(value:unknown)=>typeof value==='string'?value:null;
        const entry: AuditEntry={id:row.id,at:row.createdAt,actorId:text(row.actorId),actorName:text(row.actorId)??'System',impersonating:text(row.impersonatedId),action:row.action as AuditEntry['action'],targetType:text(row.entityType) as AuditEntry['targetType'],targetId:text(row.entityId),targetName:text(row.entityId),severity:severityMap[String(row.severity)],summary:row.action,detail:row.metadata?JSON.stringify(row.metadata):null,ip:text(row.ip)};
        if ((!filters?.targetId||filters.targetId===entry.targetId)&&(!filters?.severity||filters.severity==='all'||entry.severity===filters.severity)&&(!filters?.query||`${entry.summary} ${entry.actorName}`.toLowerCase().includes(filters.query.toLowerCase()))) entries.push(entry);
        if(filters?.limit && entries.length>=filters.limit) return entries;
      }
      if(payload.nextCursor!==null && (typeof payload.nextCursor!=='string'||!payload.nextCursor||seen.has(payload.nextCursor))) throw new ApiError(502,'Invalid audit continuation.','invalid_response');
      cursor=payload.nextCursor??''; seen.add(cursor);
    } while(cursor);
    return entries;
  },
  async stats() { return auditStats(await apiAuditService.list()); },
  async record() { throw new Error("Audit events are recorded by authorized server operations, not supplied by clients."); },
};
