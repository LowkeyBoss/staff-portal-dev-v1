"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { ArrowLeft, Clock, Crown, Flag, Globe, Hash, Heart, Mail, Pencil, ShieldCheck, Ticket, Zap } from "lucide-react";
import type { Evaluation, HistoryEventType } from "@/lib/types";
import type { IconName } from "@/config/icons";
import { rankVars } from "@/config/ranks";
import { ROLE_META, STANDING_META, canManageRole, roleRank, standingMeta, standingScoreLabel } from "@/lib/permissions";
import { formatDate, formatRelative, localTime, pluralize } from "@/lib/utils";
import { evaluationService, settingsService, staffService, teamService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Avatar } from "@/components/ui/avatar";
import { Card, CardHeader } from "@/components/ui/card";
import { LinkButton } from "@/components/ui/button";
import { Tabs, type TabItem } from "@/components/ui/tabs";
import { EmptyState, ErrorState, Skeleton, SkeletonCard } from "@/components/ui/feedback";
import { LineChart } from "@/components/ui/charts";
import { ProgressBar, RadialProgress } from "@/components/ui/progress";
import { Timeline, type TimelineEntry } from "@/components/ui/timeline";
import { Badge } from "@/components/ui/badge";
import { RoleBadge, StandingBadge, StatusBadge, ToneChip } from "./badges";
import { EvaluationCard, EvaluationDetailModal } from "./evaluation-card";
import { IconText } from "@/components/ui/icon";

type Tab = "overview" | "evaluations" | "training" | "history";

export const HISTORY_META: Record<HistoryEventType, { label: string; icon: IconName; hex: string }> = {
  promotion: { label: "Promotion", icon: "historyPromotion", hex: "#34d399" },
  demotion: { label: "Demotion", icon: "historyDemotion", hex: "#fbbf24" },
  added: { label: "Joined staff", icon: "historyAdded", hex: "#a78bfa" },
  removed: { label: "Removed", icon: "historyRemoved", hex: "#f87171" },
  standing_change: { label: "Standing change", icon: "historyStanding", hex: "#60a5fa" },
  leave: { label: "Leave", icon: "historyLeave", hex: "#38bdf8" },
  return: { label: "Returned", icon: "historyReturn", hex: "#22d3ee" },
  milestone: { label: "Milestone", icon: "historyMilestone", hex: "#f472b6" },
};

export function historyTitle(type: HistoryEventType, from: string | null, to: string | null): string {
  const roleLabel = (v: string | null) => (v && v in ROLE_META ? ROLE_META[v as keyof typeof ROLE_META].label : v ?? "");
  const standingLabel = (v: string | null) => (v && v in STANDING_META ? STANDING_META[v as keyof typeof STANDING_META].label : v ?? "");
  switch (type) {
    case "promotion":
    case "demotion":
      return `${roleLabel(from)} → ${roleLabel(to)}`;
    case "standing_change":
      return `${standingLabel(from)} → ${standingLabel(to)}`;
    case "added":
      return `Joined as ${roleLabel(to)}`;
    case "removed":
      return `Removed from ${roleLabel(from)}`;
    case "leave":
      return "Placed on leave";
    case "return":
      return "Returned from leave";
    default:
      return "Milestone";
  }
}

export const RELATIONSHIP_LABELS: Record<string, string> = {
  partner: "Partner",
  spouse: "Spouse",
  queerplatonic: "Queerplatonic partner",
  best_friend: "Best friend",
  sibling: "Sibling",
  mentor: "Mentor",
  duo: "Moderation duo",
};

export function StaffProfileView({ staffId, backHref }: { staffId: string; backHref?: string }) {
  const me = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const isSelf = me.id === staffId;
  const canSeeEvaluations = isSelf || can("view:team_evaluations");
  const canSeeScore = isSelf || can("view:team_standings");
  const canSeeSensitive = isSelf || can("view:sensitive_info");
  const [tab, setTab] = useState<Tab>("overview");
  const [openEval, setOpenEval] = useState<Evaluation | null>(null);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    const staff = await staffService.getById(staffId);
    if (!staff) return null;
    const [evaluations, tracks, progress, history, links] = await Promise.all([
      canSeeEvaluations ? evaluationService.listForStaff(staffId) : Promise.resolve([] as Evaluation[]),
      trainingService.getTracks(),
      trainingService.getProgress(staffId),
      staffService.getHistory(staffId),
      settingsService.listLinks(staffId),
    ]);
    const team = await teamService.getForStaff(staffId);
    return { staff, evaluations, tracks, progress, history, links, team };
  }, [staffId, canSeeEvaluations]);

  const acknowledge = async (id: string) => {
    const updated = await evaluationService.acknowledge(id);
    setData((d) => (d ? { ...d, evaluations: d.evaluations.map((e) => (e.id === id ? updated : e)) } : d));
    setOpenEval(updated);
    toast.success("Evaluation marked as read");
  };

  const relevantTracks = useMemo(() => (data ? data.tracks.filter((t) => roleRank(t.role) <= roleRank(data.staff.role)) : []), [data]);

  if (loading) return <ProfileSkeleton />;
  if (error) return <ErrorState onRetry={reload} />;
  if (!data) return <EmptyState emoji="" title="Staff member not found" description="They may have left the team or the link is out of date." action={<LinkButton href="/dashboard/directory" variant="primary">Back to directory</LinkButton>} />;

  const { staff, evaluations, progress, history, links, team } = data;
  const standing = standingMeta(staff.standing);
  const role = ROLE_META[staff.role];
  const completedEvals = evaluations.filter((e) => e.status === "completed");
  const canManage = !isSelf && can("manage:staff") && canManageRole(me.role, staff.role);

  const tabs: TabItem<Tab>[] = [
    { value: "overview", label: "Overview" },
    ...(canSeeEvaluations ? [{ value: "evaluations" as const, label: "Evaluations", count: completedEvals.length }] : []),
    { value: "training", label: "Training" },
    { value: "history", label: "History", count: history.length },
  ];

  return (
    <div className="space-y-6">
      {backHref && (
        <Link href={backHref} className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg">
          <ArrowLeft className="h-4 w-4" /> Back to directory
        </Link>
      )}

      {/* Header */}
      <Card padding="none" className="overflow-hidden">
        <div className="rank-gradient relative h-28 overflow-hidden sm:h-36" style={rankVars(staff.role)}>
          {staff.banner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={staff.banner} alt="" className="absolute inset-0 h-full w-full object-cover opacity-60 mix-blend-luminosity" />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/25 to-transparent" aria-hidden />
        </div>
        <div className="px-5 pb-5 sm:px-8 sm:pb-7">
          {/* `relative` keeps the overlap row painted above the banner image. */}
          <div className="relative -mt-12 flex flex-col gap-4 sm:-mt-14 sm:flex-row sm:items-end sm:justify-between">
            <div className="flex items-end gap-4">
              <Avatar name={staff.displayName} src={staff.avatar} size="2xl" status={staff.status} rank={staff.role} ring />
              <div className="pb-1">
                <h1 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{staff.displayName}</h1>
                <p className="text-sm text-muted">@{staff.username}{staff.pronouns ? ` · ${staff.pronouns}` : ""}</p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2 sm:pb-1">
              {isSelf && <LinkButton href="/dashboard/settings" variant="secondary" size="sm" leftIcon={<Pencil className="h-4 w-4" />}>Edit profile</LinkButton>}
              {canManage && <LinkButton href={`/dashboard/management?staff=${staff.id}`} variant="primary" size="sm" leftIcon={<Crown className="h-4 w-4" />}>Manage</LinkButton>}
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <RoleBadge role={staff.role} />
            {team && (
              <Link href="/dashboard/teams" className="transition hover:opacity-80">
                <ToneChip color={team.color} icon="rankModerator" size="md">{team.name}{team.mentorIds.includes(staff.id) ? " · Mentor" : ""}</ToneChip>
              </Link>
            )}
            <StatusBadge status={staff.status} />
            <StandingBadge standing={staff.standing} score={canSeeScore ? staff.standingScore : undefined} />
          </div>
          {staff.bio && <p className="mt-4 max-w-2xl text-sm leading-6 text-muted">{staff.bio}</p>}
          <dl className="mt-5 grid grid-cols-2 gap-x-6 gap-y-3 text-sm md:grid-cols-4">
            <Meta icon={Hash} label="Mod ID" value={staff.modId} />
            <Meta icon={Clock} label="Staff since" value={`${formatDate(staff.staffSince, "medium")} · ${formatRelative(staff.staffSince).replace(" ago", "")}`} />
            {staff.timezone ? (
              <Meta icon={Globe} label="Local time" value={`${localTime(staff.timezone)} · ${staff.timezone.split("/").pop()?.replace(/_/g, " ")}`} />
            ) : (
              <Meta icon={Globe} label="Local time" value="Not shared" muted />
            )}
            {canSeeSensitive ? <Meta icon={Mail} label="Email" value={staff.email} /> : <Meta icon={Mail} label="Email" value="Restricted" muted />}
          </dl>
        </div>
      </Card>

      <Tabs<Tab> items={tabs} value={tab} onChange={(v) => setTab(v)} ariaLabel="Profile sections" />

      {tab === "overview" && (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader title="Activity trend" description="Weekly activity score, last 8 weeks" />
            <LineChart data={staff.statistics.activityTrend} labels={["8w", "7w", "6w", "5w", "4w", "3w", "2w", "Now"]} height={200} formatValue={(v) => `${v} pts`} />
            <div className="mt-5 grid grid-cols-3 gap-3">
              <Stat icon={Flag} label="Reports" value={staff.statistics.reportsHandled} />
              <Stat icon={Ticket} label="Tickets" value={staff.statistics.ticketsHandled} />
              <Stat icon={ShieldCheck} label="Moderations" value={staff.statistics.moderations} />
            </div>
          </Card>
          <div className="space-y-6">
            <Card>
              <CardHeader title="Standing" />
              <div className="flex items-center gap-4">
                <RadialProgress value={canSeeScore ? staff.standingScore ?? 0 : 0} max={10} size={80} stroke={8} color={standing.hex}>
                  <span className="font-display text-lg font-semibold text-fg">{canSeeScore ? standingScoreLabel(staff.standingScore) : "—"}</span>
                </RadialProgress>
                <div>
                  <IconText icon={standing.icon} className="font-semibold text-fg">{standing.label}</IconText>
                  <p className="mt-0.5 text-xs text-muted">{standing.description}</p>
                </div>
              </div>
              {canSeeScore && staff.standingHistory.filter((p) => p.score !== null).length > 1 && (
                <div className="mt-4">
                  <p className="mb-1 text-xs text-subtle">Performance history</p>
                  <p className="text-sm font-medium text-fg">{staff.standingHistory.filter((p) => p.score !== null).map((p) => p.score!.toFixed(1)).join("  →  ")}</p>
                </div>
              )}
            </Card>
            <Card>
              <CardHeader title="Training" />
              <ProgressBar value={staff.trainingProgress} label="Overall completion" showValue size="md" />
              <p className="mt-3 text-xs text-muted">{progress.filter((p) => p.status === "completed").length} modules completed across {pluralize(relevantTracks.length, "track")}.</p>
            </Card>
            {links.length > 0 && (
              <Card>
                <CardHeader title="Connections" description="Profiles linked to this staff member" icon={Heart} />
                <ul className="space-y-2">
                  {links.map((l) => {
                    const partner = l.staffId ? get(l.staffId) : null;
                    const label = RELATIONSHIP_LABELS[l.relationship] ?? "Connected";
                    const inner = (
                      <>
                        <span className="relative inline-flex">
                          <Avatar name={l.displayName} src={partner?.avatar ?? l.avatar} size="sm" rank={partner?.role} />
                          <span className="absolute -bottom-1 -right-1 grid h-4 w-4 place-items-center rounded-full bg-surface text-pink-500 ring-1 ring-border"><Heart className="h-2.5 w-2.5 fill-current" /></span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-medium text-fg">{l.displayName}</span>
                          <span className="block truncate text-xs text-muted">{label}{l.since ? ` · since ${formatDate(l.since, "medium")}` : ""}{!l.staffId ? " · not on the team" : ""}</span>
                        </span>
                        {!l.confirmed && <Badge tone="warning" size="sm">Pending</Badge>}
                      </>
                    );
                    return (
                      <li key={l.id}>
                        {partner ? (
                          <Link href={`/dashboard/directory/${partner.id}`} className="flex items-center gap-3 rounded-xl border border-border p-2.5 transition hover:bg-surface-2">{inner}</Link>
                        ) : (
                          <div className="flex items-center gap-3 rounded-xl border border-border p-2.5">{inner}</div>
                        )}
                      </li>
                    );
                  })}
                </ul>
                {isSelf && <p className="mt-3 text-xs text-subtle">Manage your connections in Settings → Account.</p>}
              </Card>
            )}
            <Card>
              <CardHeader title="Engagement" />
              <div className="space-y-3 text-sm">
                <Row label="Activity score" value={<Badge tone={staff.statistics.activityScore >= 80 ? "success" : staff.statistics.activityScore >= 60 ? "info" : "warning"} size="sm"><Zap className="h-3 w-3" />{staff.statistics.activityScore}/100</Badge>} />
                <Row label="Messages (30d)" value={staff.statistics.messages30d.toLocaleString()} />
                <Row label="Voice hours (30d)" value={`${staff.statistics.voiceHours30d}h`} />
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "evaluations" && (
        completedEvals.length === 0 ? (
          <EmptyState emoji="" title="No evaluations yet" description={isSelf ? "Your first evaluation will appear here once it's completed." : "This staff member hasn't been evaluated yet."} />
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {completedEvals.map((e) => (
              <EvaluationCard key={e.id} evaluation={e} evaluator={get(e.evaluatorId)} onOpen={() => setOpenEval(e)} />
            ))}
          </div>
        )
      )}

      {tab === "training" && (
        <div className="grid gap-4 md:grid-cols-2">
          {relevantTracks.map((t) => {
            const done = t.modules.filter((m) => progress.some((p) => p.moduleId === m.id && p.status === "completed")).length;
            return (
              <Card key={t.id}>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <IconText icon={t.icon} className="text-base font-semibold text-fg">{t.title}</IconText>
                    <p className="text-xs text-muted">{done} / {t.modules.length} modules completed</p>
                  </div>
                  {isSelf && <LinkButton href="/dashboard/training" size="xs" variant="ghost">Open</LinkButton>}
                </div>
                <ProgressBar value={done} max={t.modules.length} className="mt-3" />
                <ul className="mt-4 space-y-1.5">
                  {t.modules.map((m) => {
                    const rec = progress.find((p) => p.moduleId === m.id);
                    const st = rec?.status ?? "not_started";
                    return (
                      <li key={m.id} className="flex items-center justify-between gap-3 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${st === "completed" ? "bg-emerald-500" : st === "in_progress" ? "bg-amber-400" : "bg-surface-3 ring-1 ring-border-strong"}`} aria-hidden />
                          <span className="truncate text-fg">{m.title}</span>
                        </span>
                        <span className="shrink-0 text-xs text-subtle">{st === "completed" ? (rec?.score != null ? `${rec.score}%` : "Done") : st === "in_progress" ? "In progress" : "—"}</span>
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </div>
      )}

      {tab === "history" && (
        history.length === 0 ? (
          <EmptyState emoji="" title="No history yet" description="Promotions, standing changes and milestones will appear here." />
        ) : (
          <Card>
            <Timeline
              groupByYear
              entries={history.map((h) => {
                const meta = HISTORY_META[h.type];
                return { id: h.id, date: h.date, icon: meta.icon, color: meta.hex, title: `${meta.label} · ${historyTitle(h.type, h.from, h.to)}`, description: h.note, meta: h.actorId ? <span className="text-xs text-subtle">by {get(h.actorId)?.displayName ?? "Administration"}</span> : null } satisfies TimelineEntry;
              })}
            />
          </Card>
        )
      )}

      <EvaluationDetailModal evaluation={openEval} evaluator={openEval ? get(openEval.evaluatorId) : null} open={!!openEval} onClose={() => setOpenEval(null)} canAcknowledge={isSelf} onAcknowledge={acknowledge} />
    </div>
  );
}

function Meta({ icon: Icon, label, value, muted }: { icon: typeof Hash; label: string; value: string; muted?: boolean }) {
  return (
    <div className="min-w-0">
      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle"><Icon className="h-3 w-3" />{label}</dt>
      <dd className={`mt-0.5 truncate text-sm ${muted ? "italic text-subtle" : "text-fg"}`}>{value}</dd>
    </div>
  );
}
function Stat({ icon: Icon, label, value }: { icon: typeof Hash; label: string; value: number }) {
  return (
    <div className="rounded-xl border border-border bg-surface-2/60 p-3">
      <p className="flex items-center gap-1.5 text-xs text-muted"><Icon className="h-3.5 w-3.5" />{label}</p>
      <p className="mt-1 font-display text-xl font-semibold text-fg">{value.toLocaleString()}</p>
    </div>
  );
}
function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-muted">{label}</span>
      <span className="font-medium text-fg">{value}</span>
    </div>
  );
}
function ProfileSkeleton() {
  return (
    <div className="space-y-6" role="status" aria-label="Loading profile">
      <Card padding="none" className="overflow-hidden">
        <Skeleton className="h-28 rounded-none sm:h-32" />
        <div className="px-5 pb-5 sm:px-8">
          <div className="-mt-12 flex items-end gap-4">
            <Skeleton className="h-28 w-28 rounded-[1.5rem]" />
            <div className="space-y-2 pb-1"><Skeleton className="h-6 w-48" /><Skeleton className="h-4 w-28" /></div>
          </div>
          <div className="mt-4 flex gap-2"><Skeleton className="h-6 w-28 rounded-full" /><Skeleton className="h-6 w-20 rounded-full" /><Skeleton className="h-6 w-32 rounded-full" /></div>
          <Skeleton className="mt-4 h-4 w-2/3" />
        </div>
      </Card>
      <Skeleton className="h-10 w-full max-w-md" />
      <div className="grid gap-6 lg:grid-cols-3"><SkeletonCard className="lg:col-span-2" lines={5} /><SkeletonCard /></div>
    </div>
  );
}
