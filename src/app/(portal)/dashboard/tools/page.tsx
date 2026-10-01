"use client";

import Link from "next/link";
import { useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  ArrowRight, BookMarked, CalendarCog, ClipboardList, Download, FileSearch, FileStack, Fingerprint, KeyRound, Library, Lock, Palette, RefreshCw, ScrollText, ShieldCheck,
  Network, Sparkles, Timer, UserRoundCog, Users, Wrench, History, FileLock2, ListChecks,
} from "lucide-react";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import type { Permission } from "@/lib/permissions";
import { cn, formatDate } from "@/lib/utils";
import { applicationsService, auditService, resetDemoData, teamService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, PageHeader, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState } from "@/components/ui/feedback";
import { RequirePermission } from "@/components/domain/require-permission";

interface Tool {
  id: string;
  title: string;
  description: string;
  icon: LucideIcon;
  /** Navigates to a dedicated tool page… */
  href?: string;
  /** …or runs an inline action. */
  action?: "reset" | "sweep" | "export";
  permission: Permission;
  group: "Governance" | "Team operations" | "Documentation" | "Portal" | "Data";
  accent: string;
  badge?: string;
}

const TOOLS: Tool[] = [
  { id: "permissions", title: "Global Permissions Manager", description: "Authoritative control over every view and action, by rank or by individual person. The whole dashboard obeys these rules.", icon: ShieldCheck, href: "/dashboard/tools/permissions", permission: "manage:permissions", group: "Governance", accent: "#a78bfa", badge: "Owner" },
  { id: "handbook-manager", title: "Handbook Manager", description: "Create, edit, reorder, hide and publish handbook chapters, with full version history and restores.", icon: BookMarked, href: "/dashboard/tools/handbook", permission: "view:handbook_manager", group: "Documentation", accent: "#a78bfa" },
  { id: "resource-manager", title: "Resource Manager", description: "Write and maintain the resource library. Publish what you author; invite collaborators to help.", icon: Library, href: "/dashboard/tools/resources", permission: "view:resource_manager", group: "Documentation", accent: "#34d399" },
  { id: "article-manager", title: "Article Manager", description: "Cross-library oversight: search every document, review flagged conflicts and administer lifecycle.", icon: FileStack, href: "/dashboard/tools/articles", permission: "view:article_manager", group: "Documentation", accent: "#60a5fa" },
  { id: "calendar-manager", title: "Calendar Manager", description: "Create and maintain the events on the Staff Calendar — meetings, evaluations, server events and more.", icon: CalendarCog, href: "/dashboard/tools/calendar", permission: "view:calendar_manager", group: "Documentation", accent: "#22d3ee" },
  { id: "teams", title: "Team Manager", description: "Create, rename, archive or delete teams. Assign mentors, add members and transfer people between teams.", icon: Network, href: "/dashboard/tools/teams", permission: "manage:teams", group: "Team operations", accent: "#60a5fa", badge: "Owner" },
  { id: "training-builder", title: "Training Builder", description: "Author the curriculum: tracks, modules, requirements, quizzes and lifecycle. Drafts and archived content live here only.", icon: ListChecks, href: "/dashboard/tools/training", permission: "view:training_builder", group: "Team operations", accent: "#34d399" },
  { id: "staff-records", title: "Staff Records", description: "Restricted internal warnings, concerns, probation and administrative actions. Private records never appear in staff timelines.", icon: FileLock2, href: "/dashboard/tools/staff-records", permission: "view:staff_records", group: "Governance", accent: "#f87171" },
  { id: "staff-history", title: "Staff History Manager", description: "Create and maintain dated profile milestones, search the chronology and preview the staff timeline.", icon: History, href: "/dashboard/tools/staff-history", permission: "view:staff_history", group: "Team operations", accent: "#60a5fa" },
  { id: "applications", title: "Staff Applications", description: "Open or close public staff applications and set the message members see while they're closed.", icon: ClipboardList, href: "/dashboard/tools/applications", permission: "view:application_forms", group: "Team operations", accent: "#34d399" },
  { id: "sweep", title: "Evaluation Sweep", description: "Check every quarter that has closed and flag mentors who missed a scheduled evaluation.", icon: Timer, action: "sweep", permission: "manage:evaluations", group: "Team operations", accent: "#fbbf24" },
  { id: "mentorship", title: "Academy & Assignments", description: "Your team's training dashboard: assigned tracks and modules, progress, deadlines and completion history.", icon: UserRoundCog, href: "/dashboard/mentorship", permission: "view:mentorship", group: "Team operations", accent: "#f472b6" },
  { id: "audit", title: "Audit Log", description: "Every recorded action in the portal, filterable by actor, severity and type, with CSV export.", icon: ScrollText, href: "/dashboard/audit", permission: "view:audit", group: "Governance", accent: "#22d3ee" },
  { id: "sessions", title: "Sessions & Tokens", description: "Active sessions across every account you administer: review devices, revoke sessions and rotate token versions.", icon: KeyRound, href: "/dashboard/tools/sessions", permission: "view:sessions", group: "Governance", accent: "#f87171" },
  { id: "login-history", title: "Login History", description: "Investigate recorded sign-in activity for a staff account: attempts, outcomes, method and related security events.", icon: Fingerprint, href: "/dashboard/tools/login-history", permission: "view:login_history", group: "Governance", accent: "#fbbf24" },
  { id: "analytics", title: "Analytics", description: "Team health, moderation workload, training funnels, engagement and portal usage with CSV/JSON export.", icon: FileSearch, href: "/dashboard/analytics", permission: "view:analytics", group: "Portal", accent: "#818cf8" },
  { id: "appearance", title: "Appearance Studio", description: "Themes, palettes, accents, backgrounds and effects. Everything that controls how the portal looks.", icon: Palette, href: "/dashboard/settings?section=appearance&from=tools", permission: "view:settings", group: "Portal", accent: "#e879f9" },
  { id: "export", title: "Data Export", description: "Download a JSON snapshot of the portal's current staff, teams and audit data.", icon: Download, action: "export", permission: "export:data", group: "Data", accent: "#94a3b8" },
  { id: "reset", title: "Reset Demo Data", description: "Restore the original sample dataset. Everything created in this session is discarded.", icon: RefreshCw, action: "reset", permission: "manage:portal", group: "Data", accent: "#fb7185", badge: "Demo" },
];

const GROUPS: Array<Tool["group"]> = ["Governance", "Team operations", "Documentation", "Portal", "Data"];
/** Only link to workflows that already have production backends and route gates. */
const PRODUCTION_TOOLS = new Set(["permissions", "handbook-manager", "resource-manager", "article-manager", "calendar-manager", "staff-records", "staff-history", "applications", "audit", "appearance", "sessions", "login-history", "training-builder"]);

export default function ToolsPage() {
  return (
    <RequirePermission permission="view:tools">
      <ToolsHub />
    </RequirePermission>
  );
}

function ToolsHub() {
  const me = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const [sweeping, setSweeping] = useState(false);
  const [sweepResult, setSweepResult] = useState<number | null>(null);

  const { data, error, reload } = useAsync(async () => {
    // The tools hub needs only public availability; managers' form/submission data stays on the guarded manager endpoint.
    const apps = await applicationsService.getPublic();
    if (IS_PRODUCTION) {
      const stats = can("view:audit") ? await auditService.stats().catch(() => null) : null;
      return { apps, teams: null, stats };
    }
    // Demo stats reveal the audit trail's shape — only fetch them with view:audit.
    const [teams, stats] = await Promise.all([teamService.list(true), can("view:audit") ? auditService.stats().catch(() => null) : Promise.resolve(null)]);
    return { apps, teams, stats };
  }, [can], { key: "tools:summary" });

  const q = query.trim().toLowerCase();
  const supported = TOOLS.filter((tool) => !IS_PRODUCTION || PRODUCTION_TOOLS.has(tool.id));
  const available = supported.filter((t) => can(t.permission) && (!q || `${t.title} ${t.description} ${t.group}`.toLowerCase().includes(q)));

  const runSweep = async () => {
    setSweeping(true);
    try {
      const flagged = await teamService.sweepMissed(me.id);
      setSweepResult(flagged);
      toast.success(flagged ? `${flagged} missed evaluation(s) flagged` : "Nothing overdue", flagged ? "Documented warnings were recorded against the responsible mentors." : "Every closed quarter has a completed evaluation.");
    } catch (e) {
      toast.error("Sweep failed", e instanceof Error ? e.message : undefined);
    } finally {
      setSweeping(false);
    }
  };

  const exportData = async () => {
    // export:data holders still export without view:audit — audit stats are
    // simply omitted (they're a privacy-sensitive projection of the log).
    const [teams, stats] = await Promise.all([teamService.list(true), can("view:audit") ? auditService.stats().catch(() => null) : Promise.resolve(null)]);
    const payload = { exportedAt: new Date().toISOString(), environment: APP_CONFIG.environment, teams, auditStats: stats };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `pridehaven-portal-export-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success("Export downloaded");
  };

  const onAction = (tool: Tool) => {
    if (tool.action === "reset") setConfirmReset(true);
    if (tool.action === "sweep") void runSweep();
    if (tool.action === "export") void exportData();
  };

  return (
    <div>
      <PageHeader
        eyebrow="Management"
        title="Tools"
        description="Everything that configures and governs the portal, in one place. Tools you don't have permission for stay hidden."
        actions={<Badge tone={IS_PRODUCTION ? "success" : "warning"}>{IS_PRODUCTION ? "Production" : APP_CONFIG.environmentLabel}</Badge>}
      />

      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Tools available" value={available.length} icon={Wrench} tone="accent" hint={`of ${supported.length} total`} />
        <StatCard label="Applications" value={data ? (data.apps.open ? "Open" : "Closed") : "—"} icon={ClipboardList} tone={data?.apps.open ? "success" : "warning"} hint={error ? "Status unavailable" : data?.apps.opensAt ? `Reopening ${formatDate(data.apps.opensAt, "medium")}` : data?.apps.form ? `Active: ${data.apps.form.versionLabel}` : data ? "No published form is active" : undefined} />
        <StatCard label="Teams" value={data?.teams?.filter((t) => !t.archived).length ?? "—"} icon={Users} tone="info" hint={data?.teams ? `${data.teams.filter((t) => t.archived).length} archived` : undefined} />
        <StatCard label="Audit events" value={data?.stats?.total ?? "—"} icon={ScrollText} tone="pink" hint={data?.stats ? `${data.stats.critical} critical` : undefined} />
      </div>
      {error && <ErrorState compact title="Application status is unavailable" description={error} onRetry={reload} className="mb-6" />}

      <SearchInput value={query} onChange={setQuery} placeholder="Search tools…" className="mb-6 max-w-sm" />

      {available.length === 0 ? (
        <EmptyState icon={Lock} title="No tools match" description="Try a different search, or ask the Owner for access." />
      ) : (
        GROUPS.filter((g) => available.some((t) => t.group === g)).map((group) => (
          <section key={group} className="mb-8">
            <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-subtle">{group}</h2>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {available.filter((t) => t.group === group).map((tool) => {
                const Icon = tool.icon;
                const inner = (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl" style={{ background: `color-mix(in oklab, ${tool.accent} 16%, transparent)`, color: tool.accent }}>
                        <Icon className="h-5.5 w-5.5" />
                      </span>
                      {tool.badge && <Badge tone={tool.badge === "Owner" ? "violet" : "warning"} size="sm">{tool.badge}</Badge>}
                    </div>
                    <h3 className="mt-4 text-base font-semibold text-fg">{tool.title}</h3>
                    <p className="mt-1 text-sm leading-6 text-muted">{tool.description}</p>
                    <p className="mt-3 inline-flex items-center gap-1 text-xs font-medium" style={{ color: tool.accent }}>
                      {tool.href ? "Open tool" : "Run"} <ArrowRight className="h-3.5 w-3.5" />
                    </p>
                  </>
                );
                const cls = "card-hover group flex h-full flex-col rounded-2xl border border-border bg-surface p-5 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60";
                return tool.href ? (
                  <Link key={tool.id} href={tool.href} className={cls}>{inner}</Link>
                ) : (
                  <button key={tool.id} type="button" onClick={() => onAction(tool)} disabled={sweeping && tool.action === "sweep"} className={cn(cls, sweeping && tool.action === "sweep" && "opacity-60")}>{inner}</button>
                );
              })}
            </div>
          </section>
        ))
      )}

      <Modal open={sweepResult !== null} onClose={() => setSweepResult(null)} size="sm" title="Evaluation sweep complete" footer={<Button onClick={() => setSweepResult(null)}>Done</Button>}>
        <div className="flex items-center gap-4">
          <span className={cn("grid h-12 w-12 place-items-center rounded-2xl", sweepResult ? "bg-warning/15 text-warning" : "bg-success/15 text-success")}>
            <Sparkles className="h-6 w-6" />
          </span>
          <p className="text-sm leading-6 text-muted">
            {sweepResult ? <>Flagged <span className="font-semibold text-fg">{sweepResult}</span> missed evaluation{sweepResult === 1 ? "" : "s"}. A documented warning was recorded against each responsible mentor and written to the audit log.</> : "Every closed quarter has a completed evaluation. Nothing to flag."}
          </p>
        </div>
      </Modal>

      <ConfirmDialog open={confirmReset} onClose={() => setConfirmReset(false)} tone="danger" confirmLabel="Reset data" title="Reset all demo data?" description="Teams, requests, suggestions, evaluations and audit entries return to the original sample dataset." onConfirm={() => { resetDemoData(); setConfirmReset(false); toast.success("Demo data reset"); setTimeout(() => window.location.reload(), 400); }} />
    </div>
  );
}
