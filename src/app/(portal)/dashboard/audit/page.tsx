"use client";

import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { Download, ScrollText, ShieldAlert } from "lucide-react";
import type { AuditAction, AuditEntry, AuditSeverity } from "@/lib/types";
import type { IconName } from "@/config/icons";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { IS_PRODUCTION } from "@/config/app.config";
import { auditStats } from "@/services/api/audit";
import { auditService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useDebouncedValue } from "@/hooks/use-misc";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Pagination, SearchInput } from "@/components/ui/controls";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { EmptyState, ErrorState, SkeletonList, SkeletonStats } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { Avatar } from "@/components/ui/avatar";
import { RequirePermission } from "@/components/domain/require-permission";

const SEVERITY: Record<AuditSeverity, { label: string; hex: string; icon: IconName }> = {
  info: { label: "Info", hex: "#60a5fa", icon: "statusActive" },
  notice: { label: "Notice", hex: "#a78bfa", icon: "eventImportant" },
  warning: { label: "Warning", hex: "#fbbf24", icon: "standingNeedsImprovement" },
  critical: { label: "Critical", hex: "#f87171", icon: "procedureEmergency" },
};

const ACTION_GROUPS: Array<{ value: string; label: string }> = [
  { value: "all", label: "All actions" },
  { value: "auth", label: "Authentication & sessions" },
  { value: "staff", label: "Staff changes" },
  { value: "evaluation", label: "Evaluations" },
  { value: "training", label: "Training" },
  { value: "request", label: "Requests" },
  { value: "suggestion", label: "Suggestions" },
  { value: "announcement", label: "Announcements" },
  { value: "warning", label: "Warnings" },
  { value: "permission", label: "Permissions" },
  { value: "settings", label: "Settings & other" },
];

const PAGE = 25;

export default function AuditPage() {
  return (
    <RequirePermission permission="view:audit">
      <Suspense fallback={null}>
        <Audit />
      </Suspense>
    </RequirePermission>
  );
}

function Audit() {
  const params = useSearchParams();
  const { can } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [severity, setSeverity] = useState<AuditSeverity | "all">("all");
  const [actorId, setActorId] = useState<string>("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<AuditEntry | null>(null);
  const debounced = useDebouncedValue(query, 200);

  const { data, loading, error, reload } = useAsync(async () => {
    const entries = await auditService.list({ limit: 800 });
    const stats = auditStats(entries);
    const staff = [...new Map(entries.filter((e) => e.actorId).map((e) => [e.actorId!, { id: e.actorId!, displayName: e.actorName, avatar: null }])).values()];
    return { entries, stats, staff };
  }, [can], { key: "audit:all" });

  useEffect(() => {
    const target = params.get("target");
    if (target && data) {
      const found = data.staff.find((s) => s.id === target);
      setQuery(found?.displayName ?? target);
    }
  }, [params, data]);

  const filtered = useMemo(() => {
    if (!data) return [];
    const q = debounced.trim().toLowerCase();
    return data.entries.filter((e) => {
      if (severity !== "all" && e.severity !== severity) return false;
      if (actorId && e.actorId !== actorId) return false;
      if (group !== "all") {
        const prefix = group === "settings" ? null : group;
        if (prefix && !e.action.startsWith(`${prefix}.`)) return false;
        if (!prefix && !["settings.updated", "resource.bookmarked", "mentorship.assigned"].includes(e.action)) return false;
      }
      if (q && !`${e.summary} ${e.actorName} ${e.targetName ?? ""} ${e.action} ${e.detail ?? ""}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [data, debounced, severity, actorId, group]);

  useEffect(() => setPage(1), [debounced, severity, actorId, group]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE));
  const shown = filtered.slice((page - 1) * PAGE, page * PAGE);

  const exportCsv = () => {
    const rows = [["Timestamp", "Actor", "Action", "Severity", "Target", "Summary", "Detail", "Impersonating", ...(can("view:ip_details") ? ["IP"] : [])], ...filtered.map((e) => [e.at, e.actorName, e.action, e.severity, e.targetName ?? "", e.summary, e.detail ?? "", e.impersonating ?? "", ...(can("view:ip_details") ? [e.ip ?? ""] : [])])];
    const csv = rows.map((r) => r.map((c) => `"${( /^[=+@\-\t\r]/.test(String(c)) ? `'${c}` : String(c)).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pridehaven-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("Audit log exported", `${filtered.length} entries downloaded.`);
  };

  return (
    <div>
      <PageHeader eyebrow="Management" title="Audit Log" description={IS_PRODUCTION ? "Recent security and administrative events from PostgreSQL. Filters, export and summary cards cover the latest 800 events; this is not an all-time archive or a tamper-evident ledger." : "Recent recorded actions inside the demo portal."} actions={<Button variant="secondary" leftIcon={<Download className="h-4 w-4" />} onClick={exportCsv} disabled={loading}>Export CSV</Button>} />

      {loading ? <SkeletonStats /> : data && (
        <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
          <StatCard label="Total events" value={data.stats.total} icon={ScrollText} tone="accent" hint={`${data.stats.today} today`} />
          <StatCard label="Critical events" value={data.stats.critical} icon={ShieldAlert} tone="danger" hint="Require leadership attention" />
          <StatCard label="Distinct actions" value={data.stats.byAction.length} icon={Download} tone="info" />
          <StatCard label="Most active actor" value={data.stats.byActor[0]?.actor.split(" ")[0] ?? "—"} icon={ScrollText} tone="pink" hint={data.stats.byActor[0] ? `${data.stats.byActor[0].count} events` : undefined} />
        </div>
      )}

      <div className="mb-5 grid gap-3 lg:grid-cols-[minmax(0,1fr)_auto_auto_auto]">
        <SearchInput value={query} onChange={setQuery} placeholder="Search summary, actor, target or action…" />
        <SelectMenu ariaLabel="Action group" value={group} onChange={setGroup} options={ACTION_GROUPS} className="lg:w-56" />
        <SelectMenu<AuditSeverity | "all"> ariaLabel="Severity" value={severity} onChange={(v) => setSeverity(v)} className="lg:w-44" options={[{ value: "all", label: "All severities" }, ...(Object.keys(SEVERITY) as AuditSeverity[]).map((s) => ({ value: s, label: SEVERITY[s].label, color: SEVERITY[s].hex, icon: SEVERITY[s].icon }))]} />
        <SelectMenu ariaLabel="Actor" value={actorId} onChange={setActorId} className="lg:w-56" options={[{ value: "", label: "All actors" }, ...(data?.staff ?? []).map((s) => ({ value: s.id, label: s.displayName, color: undefined }))]} />
      </div>

      {loading ? (
        <SkeletonList rows={10} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : shown.length === 0 ? (
        <EmptyState icon={ScrollText} title="No audit entries match" description="Try clearing filters or widening your search." action={<Button variant="secondary" onClick={() => { setQuery(""); setGroup("all"); setSeverity("all"); setActorId(""); }}>Clear filters</Button>} />
      ) : (
        <>
          <Card padding="none" className="overflow-hidden">
            <ol className="divide-y divide-border">
              {shown.map((e) => {
                const sev = SEVERITY[e.severity];
                const actor = data?.staff.find((s) => s.id === e.actorId);
                return (
                  <li key={e.id}>
                    <button type="button" onClick={() => setOpen(e)} className="flex w-full items-start gap-3 px-4 py-3 text-left transition hover:bg-surface-2 sm:px-5">
                      <span className="mt-0.5 grid h-9 w-9 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${sev.hex} 15%, transparent)`, color: sev.hex }}>
                        <MetaIcon name={sev.icon} className="h-4 w-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex flex-wrap items-center gap-2">
                          <code className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[11px] font-medium text-muted">{e.action}</code>
                          <Badge tone={e.severity === "critical" ? "danger" : e.severity === "warning" ? "warning" : "neutral"} size="sm">{sev.label}</Badge>
                          {e.impersonating && <Badge tone="warning" size="sm">While impersonating</Badge>}
                          <time className="ml-auto shrink-0 text-xs text-subtle" dateTime={e.at} title={formatDate(e.at, "datetime")}>{formatRelative(e.at)}</time>
                        </span>
                        <span className="mt-1 block text-sm font-medium text-fg">{e.summary}</span>
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
                          {actor ? <span className="flex items-center gap-1.5"><Avatar name={actor.displayName} src={actor.avatar} size="xs" />{e.actorName}</span> : <span>{e.actorName}</span>}
                          {e.targetName && <><span aria-hidden>→</span><span className="font-medium text-fg">{e.targetName}</span></>}
                          {e.detail && <span className="hidden truncate text-subtle sm:inline">· {e.detail}</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </Card>
          <div className="mt-4 flex flex-col items-center gap-3">
            <p className="text-xs text-muted">Showing {(page - 1) * PAGE + 1}–{Math.min(page * PAGE, filtered.length)} of {filtered.length}</p>
            <Pagination page={page} pageCount={pageCount} onChange={setPage} />
          </div>
        </>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title="Audit entry" size="md" footer={<Button onClick={() => setOpen(null)}>Close</Button>}>
        {open && (
          <dl className="space-y-3 text-sm">
            {[
              ["Action", open.action],
              ["Severity", SEVERITY[open.severity].label],
              ["Actor", `${open.actorName}${open.actorId ? ` (${open.actorId})` : ""}`],
              ["Impersonating", open.impersonating ?? "—"],
              ["Target", open.targetName ? `${open.targetName} (${open.targetId})` : "—"],
              ["Summary", open.summary],
              ["Detail", open.detail ?? "—"],
              ...(can("view:ip_details") ? [["IP address", open.ip ?? "—"]] : []),
              ["Timestamp", formatDate(open.at, "long") + " · " + formatDate(open.at, "time")],
            ].map(([k, v]) => (
              <div key={k as string} className="grid gap-1 rounded-xl border border-border bg-surface-2/50 p-3 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-3">
                <dt className="text-xs font-semibold uppercase tracking-wider text-subtle">{k}</dt>
                <dd className={cn("break-words text-fg", k === "Action" && "font-mono text-xs")}>{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>

      <Card className="mt-6">
        <CardHeader title="Events over the last 14 days" description="UTC dates, within the recent-event window" />
        <div className="flex items-end gap-1.5" style={{ height: 140 }}>
          {data?.stats.timeline.map((d) => {
            const max = Math.max(...data.stats.timeline.map((x) => x.value), 1);
            return (
              <div key={d.label} className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5">
                <span className="text-[10px] font-semibold text-muted opacity-0 transition group-hover:opacity-100">{d.value}</span>
                <div className="w-full max-w-[36px] rounded-t-md bg-brand transition group-hover:brightness-110" style={{ height: `${Math.max(3, (d.value / max) * 100)}%` }} title={`${d.label}: ${d.value}`} />
                <span className="w-full truncate text-center text-[10px] text-subtle">{d.label}</span>
              </div>
            );
          })}
        </div>
      </Card>

      <Card className="mt-6">
        <CardHeader title="Actions by type" />
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {data?.stats.byAction.slice(0, 12).map((a) => (
            <div key={a.action} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2">
              <code className="truncate text-xs text-muted">{a.action as AuditAction}</code>
              <span className="shrink-0 font-display text-base font-semibold text-fg">{a.count}</span>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
