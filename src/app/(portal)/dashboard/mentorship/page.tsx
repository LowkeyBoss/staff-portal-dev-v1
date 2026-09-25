"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpDown, CalendarCheck, CalendarClock, CheckCheck, ChevronRight, Crown, FileText, GraduationCap, Medal, Network, Search,
  Send, ShieldAlert, TriangleAlert, UserRoundCog, Users,
} from "lucide-react";
import type {
  EvaluationSchedule, Quarter, Role, StaffMember, StaffWarning, Team, TrainingAssignment, TrainingAssignmentLogRow,
  TrainingProgressSummaryRow, WarningSeverity,
} from "@/lib/types";
import { ROLE_META, STANDING_META, canManageRole, compareStaff, roleRank, standingMeta, standingScoreLabel } from "@/lib/permissions";
import { TEAM_FOCUS_META } from "@/config/team-focus";
import { cn, formatDate, formatRelative, pluralize } from "@/lib/utils";
import { mentorshipService, staffService, teamService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { ASSIGNMENT_STATUS_LABEL, checkModuleAssignable, isWithinRankProgression, trackAccentVars } from "@/lib/training";
import { useStaffDirectory } from "@/hooks/use-staff";
import type { MemberTrainingOverview } from "@/lib/training";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox, Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { ProgressBar } from "@/components/ui/progress";
import { Avatar } from "@/components/ui/avatar";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonCard, SkeletonList } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { RoleBadge, StandingBadge, StatusBadge, ToneChip } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { BackToToolsLink } from "@/components/domain/tool-page";
import { BannerImage, CoverImage } from "@/components/ui/media";

const SEVERITY_META: Record<WarningSeverity, { label: string; hex: string; description: string }> = {
  verbal: { label: "Verbal", hex: "#fbbf24", description: "A quiet word, recorded for context, not disciplinary." },
  documented: { label: "Documented", hex: "#fb923c", description: "A formal written warning with clear expectations." },
  final: { label: "Final", hex: "#f87171", description: "Final warning before demotion or removal is considered." },
};
const QUARTER_LABEL: Record<Quarter, string> = { 1: "Q1 · Jan–Mar", 2: "Q2 · Apr–Jun", 3: "Q3 · Jul–Sep", 4: "Q4 · Oct–Dec" };

type Tab = "team" | "program" | "evaluations" | "warnings";

export default function MentorshipPage() {
  return (
    // The back link lives outside the permission gate so it is available in
    // every state, exactly like the other Tools destinations.
    <div>
      <BackToToolsLink />
      <RequirePermission permission="view:mentorship">
        <Mentorship />
      </RequirePermission>
    </div>
  );
}

function Mentorship() {
  const me = useCurrentUser();
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [tab, setTab] = useState<Tab>("team");
  const [query, setQuery] = useState("");
  const [warningFor, setWarningFor] = useState<string | null>(null);
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [rankFor, setRankFor] = useState<string | null>(null);
  const [commendFor, setCommendFor] = useState<string | null>(null);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    // Assignments, warnings and the directory are persisted (Phase 4D/4E). Team
    // structures and evaluation schedules are not yet: they load opportunistically
    // and the console degrades to an explicit notice instead of failing.
    const [staff, warnings, assignments, completions] = await Promise.all([
      staffService.list(),
      // Record visibility is permission-based; members without it still get
      // their own warnings via the self path below.
      mentorshipService.listWarnings().catch(() => [] as StaffWarning[]),
      // The team training log replaces manual mentor pairing (retired): what a
      // member is assigned, by whom, when, and how far along they are.
      trainingService.listAssignmentLog().catch(() => [] as TrainingAssignmentLogRow[]),
      trainingService.listCompletions().catch(() => [] as TrainingProgressSummaryRow[]),
    ]);
    // "Overdue" is decided once per load: Date.now() is impure and must not be
    // called while rendering.
    const loadedAt = Date.now();
    const log = assignments.map((row) => ({
      ...row,
      overdue: row.assignment.status === "active" && !!row.assignment.dueDate && new Date(row.assignment.dueDate).getTime() < loadedAt,
    }));
    const seen = new Set(warnings.map((w) => w.id));
    const own = await mentorshipService.listWarnings(me.id).catch(() => []);
    for (const warning of own) if (!seen.has(warning.id)) warnings.push(warning);
    let teams: Team[] | null = null;
    let schedules: EvaluationSchedule[] | null = null;
    try {
      const [t, sch] = await Promise.all([teamService.list(), teamService.listSchedules({ mentorId: me.id })]);
      teams = t;
      schedules = sch;
    } catch {
      // Teams backend pending; the notice explains it inside the page.
    }
    return { staff, warnings, assignments: log, completions, teams, schedules, now: loadedAt };
  }, [me.id], { key: `mentorship:${me.id}` });

  const myTeams = useMemo(() => (data?.teams ?? []).filter((t) => t.mentorIds.includes(me.id)), [data, me.id]);
  const isMentor = myTeams.length > 0 || can("manage:staff") || can("manage:mentorship") || can("view:team_training") || can("view:training_builder");
  const team = data?.teams ? myTeams[0] ?? null : null;

  const roster = useMemo(() => {
    if (!data) return [];
    const ids = new Set(myTeams.flatMap((t) => t.memberIds));
    // Anyone with an open training assignment is in scope even when the team
    // roster backend is unavailable: the console is a training dashboard.
    const assigned = new Set(data.assignments.filter((a) => a.assignment.status === "active").map((a) => a.assignment.staffId));
    const list = data.staff.filter((s) => ids.has(s.id) || assigned.has(s.id));
    const q = query.trim().toLowerCase();
    return list.filter((s) => !q || `${s.displayName} ${s.username} ${s.modId}`.toLowerCase().includes(q)).sort(compareStaff);
  }, [data, myTeams, query]);

  const myWarnings = (data?.warnings ?? []).filter((w) => w.staffId === me.id);
  const teamWarnings = (data?.warnings ?? []).filter((w) => roster.some((r) => r.id === w.staffId));
  const schedules = data?.schedules ?? [];
  const pendingPublish = schedules.filter((s) => !s.published && !s.completed);
  const overdue = schedules.filter((s) => s.missed);

  if (loading && !data) return <div className="space-y-6"><PageHeader eyebrow="Management" title="Academy & Assignments" /><SkeletonCard lines={4} /><SkeletonList rows={4} /></div>;
  if (error || !data) return <ErrorState onRetry={reload} />;

  /* ---------- non-mentor view ---------- */
  if (!isMentor) {
    const myTeam = (data.teams ?? []).find((t) => t.memberIds.includes(me.id)) ?? null;
    const lead = myTeam?.mentorIds[0] ? get(myTeam.mentorIds[0]) : null;
    const myTraining = data.assignments.filter((a) => a.assignment.staffId === me.id);
    return (
      <div>
        <PageHeader eyebrow="Management" title="Academy & Assignments" description="Your team lead, your training assignments and any warnings recorded against you." />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Your team lead" description="The mentor responsible for your team" icon={UserRoundCog} />
            {lead ? (
              <Link href={`/dashboard/directory/${lead.id}`} className="rank-card flex items-center gap-4 rounded-2xl border border-border p-4" style={{ "--rank": ROLE_META[lead.role].hex, "--rank-2": ROLE_META[lead.role].hex2 } as React.CSSProperties}>
                <Avatar name={lead.displayName} src={lead.avatar} size="lg" rank={lead.role} status={lead.status} />
                <span className="min-w-0"><span className="block truncate font-semibold text-fg">{lead.displayName}</span><span className="block text-sm text-muted">{ROLE_META[lead.role].label} · {lead.modId}</span></span>
              </Link>
            ) : (
              <EmptyState compact icon={UserRoundCog} title="No team lead yet" description="Team leads are set on the team in Tools → Team Manager. The portal has no individual mentor pairing; your team lead is your first point of contact." />
            )}
            {myTeam && <p className="mt-3 text-xs text-subtle">You are on <Link href="/dashboard/teams" className="font-medium text-fg hover:text-accent">{myTeam.name}</Link>.</p>}
          </Card>
          <Card>
            <CardHeader title="Your development" />
            <div className="space-y-4">
              <ProgressBar value={me.trainingProgress} label="Training completion" showValue />
              <ProgressBar value={me.standingScore ?? 0} max={10} label={`Standing · ${standingMeta(me.standing).label}`} showValue />
              <LinkButton href="/dashboard/teams" variant="secondary" size="sm">Open my team</LinkButton>
            </div>
          </Card>
          <Card className="lg:col-span-2">
            <CardHeader title="Warnings" description="Recorded by your mentor or administration" icon={ShieldAlert} />
            {myWarnings.length === 0 ? <EmptyState compact icon={CheckCheck} title="Clean record" description="No warnings recorded against you." /> : (
              <div className="space-y-3">
                {myWarnings.map((w) => <WarningCard key={w.id} warning={w} staff={null} issuer={get(w.issuedBy)} canAcknowledge={!w.acknowledgedAt} onAcknowledge={async () => { const u = await mentorshipService.acknowledgeWarning(w.id, me.id); setData((d) => (d ? { ...d, warnings: d.warnings.map((x) => (x.id === w.id ? u : x)) } : d)); toast.success("Warning acknowledged"); }} />)}
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  }

  /* ---------- mentor console ---------- */
  const focus = team ? TEAM_FOCUS_META[team.focus] ?? TEAM_FOCUS_META.training : null;

  return (
    <div>
      <PageHeader
        eyebrow="Management"
        title="Academy & Assignments"
        description="Your team's training dashboard: assigned tracks and modules, progress and deadlines, completion history, warnings and evaluations."
        actions={team ? <LinkButton href="/dashboard/teams" variant="secondary" leftIcon={<Network className="h-4 w-4" />}>View team page</LinkButton> : undefined}
      />

      {/* Team card mirrors the Teams page design exactly: full-width banner with the
          picture, name and description overlapping it from below. */}
      {team && (
        <Card padding="none" className="mb-6 overflow-hidden">
          <BannerImage
            src={team.banner}
            alt={team.banner ? `${team.name} banner` : ""}
            position={team.bannerPosition ?? 50}
            style={{ background: `linear-gradient(135deg, ${team.color}, color-mix(in oklab, ${team.color} 35%, #0b0a12))` }}
          >
            <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" aria-hidden />
          </BannerImage>
          <div className="px-5 pb-5 sm:px-7 sm:pb-6">
            <div className="relative -mt-10 flex flex-wrap items-end justify-between gap-4 sm:-mt-12">
              <div className="flex items-end gap-4">
                <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-3xl text-2xl font-bold text-white ring-[3px] ring-bg" style={{ background: team.color }}>
                  {team.avatar ? <CoverImage src={team.avatar} /> : team.name.slice(0, 1)}
                </span>
                <div className="pb-1">
                  <h2 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{team.name}</h2>
                  <p className="mt-0.5 max-w-xl text-sm text-muted">{team.description || "No description yet."}</p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 pb-1">
                {focus && <ToneChip color={focus.hex} icon={focus.icon} size="sm">{focus.label}</ToneChip>}
                <ToneChip color="#a1a1aa" size="sm">{pluralize(roster.length, "member")}</ToneChip>
              </div>
            </div>
          </div>
        </Card>
      )}

      {!data.teams && (
        <div className="mb-6 rounded-2xl border border-border bg-surface p-5">
          <h2 className="font-display text-lg font-semibold text-fg">Team structures pending</h2>
          <p className="mt-2 text-sm leading-6 text-muted">The training log below is live, but team rosters and the evaluation schedule board still await their persistent backend, so those panels are unavailable in production instead of showing sample data.</p>
        </div>
      )}

      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Team members" value={roster.length} icon={Users} tone="accent" hint={team ? team.name : "Members in your care"} />
        <StatCard label="Needs support" value={roster.filter((t) => ["needs_improvement", "probation", "unsatisfactory"].includes(t.standing ?? "")).length} icon={TriangleAlert} tone="warning" />
        {data.schedules ? <StatCard label="Evaluations to publish" value={pendingPublish.length} icon={CalendarClock} tone={pendingPublish.length ? "warning" : "success"} hint={overdue.length ? `${overdue.length} missed` : "On track"} /> : <StatCard label="Evaluations to publish" value={0} icon={CalendarClock} tone="neutral" hint="Schedule board pending" />}
        <StatCard label="Avg training" value={`${Math.round(roster.reduce((n, t) => n + t.trainingProgress, 0) / Math.max(roster.length, 1))}%`} icon={GraduationCap} tone="success" />
      </div>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs<Tab> variant="pills" className="w-fit" ariaLabel="Mentorship sections" value={tab} onChange={(v) => setTab(v)} items={[
          { value: "team", label: "My team", count: roster.length },
          { value: "program", label: "Academy & Assignments", count: (data.assignments ?? []).filter((a) => a.assignment.status === "active").length },
          ...(data.schedules ? [{ value: "evaluations" as Tab, label: "Evaluations", count: data.schedules.filter((s) => !s.completed).length }] : []),
          { value: "warnings", label: "Warnings", count: teamWarnings.length },
        ]} />
        {tab === "team" && <SearchInput value={query} onChange={setQuery} placeholder="Search your team…" className="lg:w-72" />}
      </div>

      {tab === "team" && (
        roster.length === 0 ? (
          <EmptyState icon={Users} title="No mentees yet" description="Ask the Owner to assign members to your team in Tools → Team Manager." action={can("manage:teams") ? <LinkButton href="/dashboard/tools/teams" variant="primary">Open Team Manager</LinkButton> : undefined} />
        ) : (
          <div className="stagger grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
            {roster.map((m) => (
              <MemberCard
                key={m.id}
                member={m}
                warnings={teamWarnings.filter((w) => w.staffId === m.id).length}
                schedule={schedules.filter((s) => s.staffId === m.id && !s.completed).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))[0] ?? null}
                readOnly={readOnly}
                onAssign={() => setAssignFor(m.id)}
                onWarn={() => setWarningFor(m.id)}
                onCommend={() => setCommendFor(m.id)}
                onRank={() => setRankFor(m.id)}
              />
            ))}
          </div>
        )
      )}

      {tab === "program" && <AcademySection rows={data.assignments} completions={data.completions} staff={data.staff} readOnly={readOnly} onChanged={reload} />}

      {tab === "evaluations" && (
        <EvaluationSchedules
          schedules={schedules}
          onChanged={(s) => setData((d) => (d && d.schedules ? { ...d, schedules: d.schedules.map((x) => (x.id === s.id ? s : x)) } : d))}
          readOnly={readOnly}
        />
      )}

      {tab === "warnings" && (
        teamWarnings.length === 0 ? (
          <EmptyState icon={ShieldAlert} title="No warnings on your team" description="Nobody you mentor has an open warning." />
        ) : (
          <div className="mx-auto max-w-3xl space-y-3">
            {teamWarnings.map((w) => <WarningCard key={w.id} warning={w} staff={get(w.staffId)} issuer={get(w.issuedBy)} showStaff />)}
          </div>
        )
      )}

      <WarningModal staffId={warningFor} onClose={() => setWarningFor(null)} onIssued={(w) => { setData((d) => (d ? { ...d, warnings: [w, ...d.warnings] } : d)); setWarningFor(null); toast.success("Warning recorded", "The member has been notified."); }} />
      <AssignTrainingModal staffId={assignFor} onClose={() => setAssignFor(null)} onDone={() => { setAssignFor(null); toast.success("Training assigned"); reload(); }} />
      <RankModal staffId={rankFor} onClose={() => setRankFor(null)} onDone={() => { setRankFor(null); reload(); }} />
      <CommendModal staffId={commendFor} onClose={() => setCommendFor(null)} onDone={() => { setCommendFor(null); toast.success("Commendation recorded"); }} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Academy & Assignments — team training dashboard                    */
/* ------------------------------------------------------------------ */

/** Log row plus the overdue flag derived when the page loaded. */
interface LogRow extends TrainingAssignmentLogRow { overdue: boolean }

function AcademySection({ rows, completions, staff, readOnly, onChanged }: {
  rows: LogRow[]; completions: TrainingProgressSummaryRow[]; staff: StaffMember[]; readOnly: boolean; onChanged(): void;
}) {
  const { can } = useAuth();
  const toast = useToast();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<"active" | "completed" | "unassigned" | "all">("active");
  const [assignFor, setAssignFor] = useState<string | null>(null);
  const [unassigning, setUnassigning] = useState<TrainingAssignment | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const canAssign = !readOnly && (can("assign:training") || can("team:assign_training") || can("manage:training"));
  const canUnassign = !readOnly && (can("unassign:training") || can("manage:training"));
  const name = (id: string | null | undefined) => (id ? staff.find((m) => m.id === id)?.displayName ?? "Former staff" : "—");

  const q = query.trim().toLowerCase();
  const visible = rows
    .filter((row) => (status === "all" ? true : row.assignment.status === status))
    .filter((row) => !q || `${row.staff?.displayName ?? ""} ${row.track?.title ?? ""} ${row.modules.map((m) => m.title).join(" ")}`.toLowerCase().includes(q));

  const submitUnassign = async () => {
    if (!unassigning) return;
    setError(null);
    setBusy(true);
    try {
      await trainingService.unassign(unassigning.id, reason.trim());
      setUnassigning(null);
      setReason("");
      onChanged();
      toast.success("Assignment removed");
    } catch (err) {
      // The failure belongs to this dialog, not to a toast behind it.
      setError(err instanceof Error ? err.message : "Unable to remove the assignment.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <p className="max-w-2xl text-sm leading-6 text-muted">
          Track-then-module assignments per team member: who assigned what, when it is due and how far along it is. Completed modules stay on record even if an assignment is later removed.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <SelectMenu
            ariaLabel="Assignment status"
            className="w-40"
            value={status}
            onChange={(v) => setStatus(v as typeof status)}
            options={[
              { value: "active", label: "Active" },
              { value: "completed", label: "Completed" },
              { value: "unassigned", label: "Removed" },
              { value: "all", label: "All" },
            ]}
          />
          <SearchInput value={query} onChange={setQuery} placeholder="Search member, track or module…" className="lg:w-72" />
        </div>
      </div>

      {visible.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title={status === "active" ? "No active assignments" : "Nothing to show"}
          description={canAssign ? "Assign a track module to a team member to start the log." : "Assignments appear here as soon as a mentor creates one."}
          action={canAssign ? <Button variant="primary" onClick={() => setAssignFor("")}>Assign training</Button> : undefined}
        />
      ) : (
        <div className="space-y-3">
          {visible.map((row) => (
            <Card key={row.assignment.id} padding="sm" className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 items-start gap-3">
                  <Avatar name={row.staff?.displayName ?? "Former staff"} src={row.staff?.avatar ?? null} size="md" rank={row.staff?.role} status={row.staff?.status} />
                  <div className="min-w-0">
                    <Link href={`/dashboard/directory/${row.assignment.staffId}`} className="block truncate text-sm font-semibold text-fg hover:text-accent">
                      {row.staff?.displayName ?? row.assignment.staffId}
                    </Link>
                    <p className="truncate text-xs text-muted">
                      {row.track ? row.track.title : "Track removed"} · {pluralize(row.modules.length, "module")} · assigned {formatDate(row.assignment.assignedAt, "medium")} by {name(row.assignment.assignedBy)}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={row.assignment.status === "active" ? "accent" : row.assignment.status === "completed" ? "success" : "neutral"} size="sm">
                    {ASSIGNMENT_STATUS_LABEL[row.assignment.status] ?? row.assignment.status}
                  </Badge>
                  {row.assignment.dueDate && <ToneChip size="sm" color={row.overdue ? "#fb923c" : "#a1a1aa"}>Due {formatDate(row.assignment.dueDate, "short")}</ToneChip>}
                  {canAssign && row.assignment.status !== "unassigned" && (
                    <Button size="xs" variant="ghost" leftIcon={<GraduationCap className="h-3.5 w-3.5" />} onClick={() => setAssignFor(row.assignment.staffId)}>Add modules</Button>
                  )}
                  {canUnassign && row.assignment.status === "active" && (
                    <Button size="xs" variant="ghost" onClick={() => { setUnassigning(row.assignment); setReason(""); setError(null); }}>Unassign</Button>
                  )}
                </div>
              </div>
              <div className="mt-3 grid gap-2">
                <ProgressBar value={row.progress} label={`${row.completedModules}/${row.modules.length} modules complete`} showValue size="xs" />
                <ul className="flex flex-wrap gap-1.5">
                  {row.modules.map((module) => {
                    const done = row.assignment.status === "completed" || module.id === "";
                    return <li key={module.id} className={cn("rounded-lg border px-2 py-0.5 text-[11px]", done ? "border-success/30 bg-success/10 text-success" : "border-border bg-surface-2/60 text-muted")}>{module.order}. {module.title}</li>;
                  })}
                </ul>
                {row.assignment.note && <p className="text-xs text-subtle">Note: {row.assignment.note}</p>}
                {row.assignment.status === "unassigned" && (
                  <p className="text-xs text-subtle">Removed by {name(row.assignment.unassignedBy)} on {row.assignment.unassignedAt ? formatDate(row.assignment.unassignedAt, "medium") : "—"}{row.assignment.unassignReason ? ` · ${row.assignment.unassignReason}` : ""}</p>
                )}
                <details className="text-xs text-muted">
                  <summary className="cursor-pointer text-subtle">Assignment history ({row.assignment.events.length})</summary>
                  <ul className="mt-2 space-y-1">
                    {row.assignment.events.map((event) => <li key={event.id}>{formatDate(event.at, "medium")} · {event.detail}</li>)}
                  </ul>
                </details>
              </div>
            </Card>
          ))}
        </div>
      )}

      <MemberTrainingPanel staff={staff} readOnly={readOnly} canAssign={canAssign} onAssign={setAssignFor} />

      <Card padding="sm">
        <CardHeader title="Completed training" description="Finished modules across the team, newest first" icon={CheckCheck} />
        {completions.length === 0 ? (
          <EmptyState compact icon={CheckCheck} title="No completions yet" description="Finished modules appear here with the score and date." />
        ) : (
          <ul className="divide-y divide-border">
            {completions.slice(0, 25).map((row) => (
              <li key={`${row.staffId}-${row.module.id}`} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <span className="font-medium text-fg">{row.staff?.displayName ?? row.staffId}</span>
                <span className="text-muted">{row.track.title} · {row.module.title}</span>
                <span className="ml-auto flex items-center gap-2 text-xs text-subtle">
                  {row.score !== null && <ToneChip size="xs" color="#34d399">{row.score}%</ToneChip>}
                  {row.completedAt ? formatDate(row.completedAt, "medium") : "—"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {unassigning && (
        <Modal
          open
          onClose={() => setUnassigning(null)}
          size="sm"
          title={`Remove assignment for ${name(unassigning.staffId)}?`}
          description="Completed modules stay on the member's record; anything not started is withdrawn."
          error={error}
          footer={
            <>
              <Button variant="ghost" onClick={() => setUnassigning(null)}>Cancel</Button>
              <Button variant="danger" loading={busy} onClick={() => void submitUnassign()}>Remove assignment</Button>
            </>
          }
        >
          <Field label="Reason" htmlFor="ua-reason" required hint="Recorded in the audit log and in the member's assignment history.">
            <Textarea id="ua-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Training priorities changed for this quarter" />
          </Field>
        </Modal>
      )}

      <AssignTrainingModal staffId={assignFor} onClose={() => setAssignFor(null)} onDone={() => { setAssignFor(null); toast.success("Training assigned"); onChanged(); }} />
    </div>
  );
}

/** Per-member drill-down: completed, outstanding, assigned and rank-locked modules. */
function MemberTrainingPanel({ staff, readOnly, canAssign, onAssign }: { staff: StaffMember[]; readOnly: boolean; canAssign: boolean; onAssign(id: string): void }) {
  const [selected, setSelected] = useState("");
  const member = staff.find((m) => m.id === selected) ?? null;
  // The shared async hook owns loading/error/data, so there is no hand-rolled
  // effect state to drift (and no setState inside an effect body).
  const { data: overview, loading, error } = useAsync(
    async () => (selected ? trainingService.memberOverview(selected) : null),
    [selected],
    { key: `mentorship:member:${selected}`, enabled: !!selected },
  );
  const errorText = error ?? null;

  return (
    <Card padding="sm">
      <CardHeader title="Individual training" description="Pick a team member to see completed, outstanding, assigned and rank-locked modules" icon={GraduationCap}
        action={!readOnly && canAssign && member ? <Button size="xs" variant="subtle" onClick={() => onAssign(member.id)}>Assign modules</Button> : undefined} />
      <div className="space-y-4">
        <Field label="Team member" htmlFor="mt-member">
          <SelectMenu
            ariaLabel="Team member"
            value={selected}
            onChange={setSelected}
            options={[{ value: "", label: "Select a member…" }, ...staff.map((m) => ({ value: m.id, label: m.displayName, description: `${m.modId} · ${ROLE_META[m.role].label}` }))]}
          />
        </Field>
        {!selected && <p className="text-sm text-muted">Nothing selected yet.</p>}
        {loading && <SkeletonList rows={2} />}
        {errorText && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{errorText}</p>}
        {overview && member && (
          <div className="space-y-4">
            <ProgressBar value={overview.progress} label={`${member.displayName} · curriculum at their rank`} showValue />
            <div className="grid gap-4 md:grid-cols-2">
              <SectionList title="Currently assigned" empty="No active assignments." items={overview.assigned.map((entry) => ({ id: entry.module.id, title: entry.module.title, meta: entry.track.title, tone: "accent" as const }))} />
              <SectionList title="Outstanding" empty="Nothing outstanding." items={overview.required.map((entry) => ({ id: entry.module.id, title: entry.module.title, meta: entry.track.title, tone: "warning" as const }))} />
              <SectionList title="Completed" empty="No modules completed yet." items={overview.completed.map((entry) => ({ id: entry.module.id, title: entry.module.title, meta: `${entry.track.title}${entry.record.completedAt ? ` · ${formatDate(entry.record.completedAt, "medium")}` : ""}`, tone: "success" as const }))} />
              <SectionList title="Locked by rank progression" empty="Nothing is locked for this member." items={overview.locked.map((entry) => ({ id: entry.module.id, title: entry.module.title, meta: `${entry.track.title} · unlocks later`, tone: "neutral" as const }))} />
            </div>
          </div>
        )}
      </div>
    </Card>
  );
}

function SectionList({ title, empty, items }: { title: string; empty: string; items: Array<{ id: string; title: string; meta: string; tone: "accent" | "warning" | "success" | "neutral" }> }) {
  return (
    <div className="rounded-2xl border border-border bg-surface-2/40 p-3">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{title}</p>
      {items.length === 0 ? <p className="mt-2 text-xs text-subtle">{empty}</p> : (
        <ul className="mt-2 space-y-1.5">
          {items.map((item) => (
            <li key={item.id} className="flex items-start gap-2 text-sm">
              <Badge tone={item.tone} size="sm">{title.split(" ")[0]}</Badge>
              <span className="min-w-0"><span className="block truncate text-fg">{item.title}</span><span className="block truncate text-[11px] text-subtle">{item.meta}</span></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


function MemberCard({ member, warnings, schedule, readOnly, onAssign, onWarn, onCommend, onRank }: { member: StaffMember; warnings: number; schedule: EvaluationSchedule | null; readOnly: boolean; onAssign(): void; onWarn(): void; onCommend(): void; onRank(): void }) {
  const me = useCurrentUser();
  const { can, canAny } = useAuth();
  return (
    <Card padding="sm" className="rank-card flex flex-col p-4" style={{ "--rank": ROLE_META[member.role].hex, "--rank-2": ROLE_META[member.role].hex2 } as React.CSSProperties}>
      <div className="flex items-start gap-3">
        <Avatar name={member.displayName} src={member.avatar} size="md" status={member.status} rank={member.role} />
        <div className="min-w-0 flex-1">
          <Link href={`/dashboard/directory/${member.id}`} className="block truncate text-sm font-semibold text-fg hover:text-accent">{member.displayName}</Link>
          <p className="truncate text-xs text-muted">{member.modId} · @{member.username}</p>
          <div className="mt-2 flex flex-wrap gap-1.5"><RoleBadge role={member.role} size="xs" short /><StatusBadge status={member.status} size="xs" />{warnings > 0 && <ToneChip color="#fb923c" size="xs">{warnings} warning{warnings === 1 ? "" : "s"}</ToneChip>}</div>
        </div>
      </div>
      <div className="mt-3 space-y-2">
        <ProgressBar value={member.trainingProgress} label="Training" showValue size="xs" />
        <div className="flex items-center justify-between text-xs"><span className="text-muted">Standing</span><StandingBadge standing={member.standing} score={member.standingScore} size="xs" /></div>
        {schedule && (
          <div className="flex items-center justify-between rounded-lg bg-surface-2/70 px-2 py-1.5 text-xs">
            <span className="text-muted">Next evaluation</span>
            <span className={cn("font-medium", schedule.published ? "text-fg" : "text-warning")}>{QUARTER_LABEL[schedule.quarter].split(" ")[0]} · {schedule.published ? formatDate(schedule.scheduledFor, "short") : "unpublished"}</span>
          </div>
        )}
      </div>
      {!readOnly && (
        <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
          {(can("manage:training") || can("team:assign_training")) && <Button size="xs" variant="subtle" leftIcon={<GraduationCap className="h-3.5 w-3.5" />} onClick={onAssign}>Training</Button>}
          {(canAny(["team:issue_warning", "manage:warnings"]) || can("manage:staff_records")) && <Button size="xs" variant="secondary" leftIcon={<ShieldAlert className="h-3.5 w-3.5" />} onClick={onWarn}>Warn</Button>}
          {can("team:commend") && <Button size="xs" variant="ghost" leftIcon={<Medal className="h-3.5 w-3.5" />} onClick={onCommend}>Commend</Button>}
          {can("team:change_rank") && canManageRole(me.role, member.role) && <Button size="xs" variant="ghost" leftIcon={<ArrowUpDown className="h-3.5 w-3.5" />} onClick={onRank}>Rank</Button>}
        </div>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
function EvaluationSchedules({ schedules, onChanged, readOnly }: { schedules: EvaluationSchedule[]; onChanged(s: EvaluationSchedule): void; readOnly: boolean }) {
  const me = useCurrentUser();
  const { can } = useAuth();
  const { get } = useStaffDirectory();
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<EvaluationSchedule | null>(null);
  const [date, setDate] = useState("");
  const [editError, setEditError] = useState<string | null>(null);

  const byQuarter = ([1, 2, 3, 4] as Quarter[]).map((q) => ({ q, rows: schedules.filter((s) => s.quarter === q).sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor)) }));

  const publish = async (s: EvaluationSchedule) => {
    setBusy(s.id);
    try {
      onChanged(await teamService.publishSchedule(s.id, me.id));
      toast.success("Evaluation published", `${get(s.staffId)?.displayName ?? "The member"} can now see it on their dashboard.`);
    } catch (e) {
      toast.error("Unable to publish", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(null);
    }
  };

  const reschedule = async () => {
    if (!editing) return;
    setEditError(null);
    setBusy(editing.id);
    try {
      onChanged(await teamService.rescheduleSchedule(editing.id, new Date(`${date}T17:00:00`).toISOString(), me.id));
      toast.success("Evaluation rescheduled");
      setEditing(null);
    } catch (e) {
      setEditError(e instanceof Error ? e.message : "That date is outside the quarter window.");
    } finally {
      setBusy(null);
    }
  };

  if (schedules.length === 0) return <EmptyState icon={CalendarClock} title="No scheduled evaluations" description="Evaluations are generated automatically for each remaining quarter when a member joins your team." />;

  return (
    <>
      <div className="mb-4 flex items-start gap-3 rounded-2xl border border-accent/25 bg-accent/8 p-4">
        <CalendarCheck className="mt-0.5 h-5 w-5 shrink-0 text-accent" />
        <p className="text-sm leading-6 text-muted">
          The system schedules one evaluation per quarter for every member from the moment they join. Slots start <span className="font-medium text-fg">unpublished</span>. Review the date, move it anywhere inside that quarter, then publish so it appears on their dashboard. If a quarter closes without the evaluation being completed, a documented warning is recorded against you automatically.
        </p>
      </div>
      <div className="space-y-5">
        {byQuarter.filter((g) => g.rows.length > 0).map(({ q, rows }) => (
          <Card key={q} padding="none" className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-border bg-surface-2/50 px-5 py-3">
              <p className="text-sm font-semibold text-fg">{QUARTER_LABEL[q]}</p>
              <span className="text-xs text-muted">{rows.filter((r) => r.published).length} of {rows.length} published</span>
            </div>
            <ul className="divide-y divide-border">
              {rows.map((s) => {
                const member = get(s.staffId);
                return (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3 sm:px-5">
                    {member && <Avatar name={member.displayName} src={member.avatar} size="sm" rank={member.role} />}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{member?.displayName ?? s.staffId}</span>
                      <span className="block text-xs text-muted">{formatDate(s.scheduledFor, "long")}</span>
                    </span>
                    {s.completed ? <Badge tone="success" size="sm">Completed</Badge> : s.missed ? <Badge tone="danger" size="sm">Missed</Badge> : s.published ? <Badge tone="info" size="sm">Published</Badge> : <Badge tone="warning" size="sm">Unpublished</Badge>}
                    {!readOnly && !s.completed && (
                      <span className="flex gap-1.5">
                        {can("team:schedule_evaluation") && <Button size="xs" variant="ghost" onClick={() => { setEditing(s); setDate(s.scheduledFor.slice(0, 10)); }}>Reschedule</Button>}
                        {can("team:publish_evaluation") && !s.published && <Button size="xs" variant="subtle" loading={busy === s.id} leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void publish(s)}>Publish</Button>}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>
        ))}
      </div>

      <Modal open={!!editing} onClose={() => setEditing(null)} size="sm" error={editError} title="Reschedule evaluation" description={editing ? `Must stay inside ${QUARTER_LABEL[editing.quarter]}.` : undefined} footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button loading={!!busy} onClick={() => void reschedule()}>Save date</Button></>}>
        <Field label="New date" htmlFor="sched-date"><Input id="sched-date" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
      </Modal>
    </>
  );
}

/* ------------------------------------------------------------------ */
function WarningCard({ warning, staff, issuer, showStaff, canAcknowledge, onAcknowledge }: { warning: StaffWarning; staff: StaffMember | null; issuer: StaffMember | null; showStaff?: boolean; canAcknowledge?: boolean; onAcknowledge?(): void }) {
  const { can } = useAuth();
  const sev = SEVERITY_META[warning.severity];
  return (
    <article className="rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5" style={{ borderLeft: `3px solid ${sev.hex}` }}>
      <div className="flex flex-wrap items-center gap-2">
        <ToneChip color={sev.hex} size="sm">{sev.label} warning</ToneChip>
        {warning.acknowledgedAt ? <Badge tone="success" size="sm">Acknowledged {formatRelative(warning.acknowledgedAt)}</Badge> : <Badge tone="warning" size="sm">Awaiting acknowledgement</Badge>}
        <span className="ml-auto text-xs text-subtle">{formatDate(warning.createdAt, "long")}</span>
      </div>
      {showStaff && staff && (
        <Link href={`/dashboard/directory/${staff.id}`} className="mt-3 flex items-center gap-2 text-sm font-medium text-fg hover:text-accent"><Avatar name={staff.displayName} src={staff.avatar} size="xs" rank={staff.role} />{staff.displayName}</Link>
      )}
      <p className="mt-2 text-sm leading-6 text-fg">{warning.reason}</p>
      <p className="mt-2 rounded-xl border border-border bg-surface-2/60 p-3 text-sm leading-6 text-muted"><span className="font-medium text-fg">Expectations:</span> {warning.expectations}</p>
      <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
        <span>Issued by {issuer?.displayName ?? "Administration"}</span>
        {warning.reviewDate && <span className="inline-flex items-center gap-1"><CalendarClock className="h-3.5 w-3.5" />Review {formatDate(warning.reviewDate, "medium")}</span>}
        {warning.recordId && can("view:staff_records") && (
          <Link href={`/dashboard/tools/staff-records?record=${encodeURIComponent(warning.recordId)}`} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
            <FileText className="h-3.5 w-3.5" />View linked Staff Record
          </Link>
        )}
        {canAcknowledge && onAcknowledge && <Button size="xs" variant="subtle" className="ml-auto" leftIcon={<CheckCheck className="h-3.5 w-3.5" />} onClick={onAcknowledge}>Acknowledge</Button>}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
function WarningModal({ staffId, onClose, onIssued }: { staffId: string | null; onClose(): void; onIssued(w: StaffWarning): void }) {
  const me = useCurrentUser();
  const { get } = useStaffDirectory();
  const [severity, setSeverity] = useState<WarningSeverity>("documented");
  const [reason, setReason] = useState("");
  const [expectations, setExpectations] = useState("");
  const [reviewDays, setReviewDays] = useState("30");
  const [busy, setBusy] = useState(false);
  // Validation and service failures belong next to the form, inside this modal.
  const [error, setError] = useState<string | null>(null);
  const staff = staffId ? get(staffId) : null;

  const submit = async () => {
    if (!staffId) return;
    if (reason.trim().length < 10) return setError("Describe what happened in at least 10 characters.");
    if (expectations.trim().length < 10) return setError("Set clear expectations in at least 10 characters.");
    setError(null);
    setBusy(true);
    try {
      const created = await mentorshipService.issueWarning({ staffId, severity, reason: reason.trim(), expectations: expectations.trim(), reviewDate: reviewDays ? new Date(Date.now() + Number(reviewDays) * 86_400_000).toISOString() : null }, me.id);
      setReason("");
      setExpectations("");
      onIssued(created);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to record this warning. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="md" error={error} title={staff ? `Record a warning: ${staff.displayName}` : "Record a warning"} description="Warnings are private to staff leadership and the member, and appear in the audit log. Each warning also files a linked, restricted Staff Record — visible only to authorized staff in Tools → Staff Records." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Record warning</Button></>}>
      <div className="space-y-4">
        <Field label="Severity" htmlFor="w-sev">
          <SelectMenu<WarningSeverity> ariaLabel="Severity" value={severity} onChange={setSeverity} options={(Object.keys(SEVERITY_META) as WarningSeverity[]).map((s) => ({ value: s, label: SEVERITY_META[s].label, color: SEVERITY_META[s].hex, description: SEVERITY_META[s].description }))} />
        </Field>
        <Field label="What happened" htmlFor="w-reason" required><Textarea id="w-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Describe the behaviour or outcome factually." /></Field>
        <Field label="Expectations going forward" htmlFor="w-exp" required><Textarea id="w-exp" rows={3} value={expectations} onChange={(e) => setExpectations(e.target.value)} placeholder="What needs to change, and by when." /></Field>
        <Field label="Review in" htmlFor="w-review">
          <SelectMenu ariaLabel="Review period" value={reviewDays} onChange={setReviewDays} options={[{ value: "14", label: "14 days" }, { value: "30", label: "30 days" }, { value: "60", label: "60 days" }, { value: "", label: "No review date" }]} />
        </Field>
      </div>
    </Modal>
  );
}

function AssignTrainingModal({ staffId, onClose, onDone }: { staffId: string | null; onClose(): void; onDone(): void }) {
  const { data, loading } = useAsync(async () => trainingService.getTracks(), ["assign-training"], { enabled: !!staffId });
  const { get } = useStaffDirectory();
  const staff = staffId ? get(staffId) : null;
  const tracks = data ?? [];
  const [trackId, setTrackId] = useState("");
  const [moduleIds, setModuleIds] = useState<string[]>([]);
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const track = tracks.find((t) => t.id === trackId) ?? tracks[0] ?? null;
  // Rank progression: a member may only receive modules at their rank or below,
  // and only when the track's requirement (or explicit eligibility) allows it.
  const eligibility = track && staff ? checkModuleAssignable(track, staff) : { ok: false, reason: "Pick a track." };
  const available = track && staff && eligibility.ok ? track.modules.filter((m) => m.status !== "archived") : [];
  const visibleModules = staff ? available.filter((m) => isWithinRankProgression(track!, staff.role)) : [];

  const toggle = (id: string) => setModuleIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const submit = async () => {
    if (!staffId || !track) return;
    if (moduleIds.length === 0) return setError("Select at least one module to assign.");
    setError(null);
    setBusy(true);
    try {
      await trainingService.assign({
        staffId,
        trackId: track.id,
        moduleIds,
        dueDate: dueDate ? new Date(`${dueDate}T23:00:00`).toISOString() : null,
        note: note.trim() || null,
      });
      setModuleIds([]);
      setNote("");
      onDone();
    } catch (e) {
      // Failures stay visible in this dialog, next to the action that caused them.
      setError(e instanceof Error ? e.message : "Unable to assign training.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={!!staffId}
      onClose={onClose}
      size="lg"
      title={staff ? `Assign training: ${staff.displayName}` : "Assign training"}
      description="Pick a track, then the specific modules and a due date. They're notified immediately. Rank progression is enforced by the server as well as this picker."
      error={error}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!track || !eligibility.ok || moduleIds.length === 0} onClick={() => void submit()}>Assign {moduleIds.length || ""} module{moduleIds.length === 1 ? "" : "s"}</Button></>}
    >
      <div className="space-y-4">
        {loading && tracks.length === 0 && <SkeletonList rows={2} />}
        <Field label="Training track" htmlFor="at-track">
          <div className="grid gap-2 sm:grid-cols-2">
            {(tracks.length ? tracks : []).map((t) => (
              <button
                key={t.id}
                type="button"
                aria-pressed={track?.id === t.id}
                onClick={() => { setTrackId(t.id); setModuleIds([]); }}
                className={cn("flex items-center gap-2.5 rounded-xl border p-2.5 text-left text-sm transition", track?.id === t.id ? "border-accent/50 bg-accent/8" : "border-border hover:bg-surface-2")}
              >
                <span className="rank-gradient grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={trackAccentVars(t) as React.CSSProperties}><MetaIcon name={t.icon} className="h-4 w-4" /></span>
                <span className="min-w-0"><span className="block truncate font-medium text-fg">{t.title}</span><span className="block text-[11px] text-subtle">{t.modules.length} modules</span></span>
              </button>
            ))}
          </div>
          {!loading && tracks.length === 0 && <p className="mt-2 text-sm text-muted">No published tracks are available to assign yet.</p>}
        </Field>

        {track && staff && (
          <Field label="Modules" htmlFor="at-modules" hint={eligibility.ok ? "Only modules at this member's rank or below are listed." : undefined}>
            {!eligibility.ok ? (
              <p role="alert" className="rounded-xl border border-warning/30 bg-warning/10 px-3 py-2 text-sm text-warning">{eligibility.reason}</p>
            ) : visibleModules.length === 0 ? (
              <p className="text-sm text-muted">This member has no assignable modules left in this track.</p>
            ) : (
              <ul className="max-h-64 space-y-1.5 overflow-y-auto pr-1">
                {visibleModules.map((module) => (
                  <li key={module.id}>
                    <label className="flex cursor-pointer items-start gap-2.5 rounded-xl border border-border bg-surface-2/40 p-2.5 text-sm transition hover:border-accent/40">
                      <Checkbox checked={moduleIds.includes(module.id)} onChange={() => toggle(module.id)} label={<span className="min-w-0"><span className="block truncate font-medium text-fg">{module.order}. {module.title}</span><span className="block text-[11px] text-subtle">{module.durationMinutes} min · {module.type}</span></span>} />
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </Field>
        )}

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Due date" htmlFor="at-due"><Input id="at-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
          <Field label="Note (optional)" htmlFor="at-note"><Input id="at-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Context shown in the assignment log" /></Field>
        </div>
      </div>
    </Modal>
  );
}


function RankModal({ staffId, onClose, onDone }: { staffId: string | null; onClose(): void; onDone(): void }) {
  const me = useCurrentUser();
  const { get } = useStaffDirectory();
  const toast = useToast();
  const staff = staffId ? get(staffId) : null;
  const [role, setRole] = useState<Role>("moderator");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Mentors move members between Junior Moderator and Moderator only.
  const options: Role[] = (["junior_mod", "moderator"] as Role[]).filter((r) => r !== staff?.role && canManageRole(me.role, r));

  const submit = async () => {
    if (!staffId) return;
    setBusy(true);
    try {
      await staffService.changeRole(staffId, role, me.id, note || "Rank change by mentor.");
      toast.success("Rank updated", `${staff?.displayName} is now ${ROLE_META[role].label}.`);
      setNote("");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to change rank.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="sm" error={error} title={staff ? `Change rank: ${staff.displayName}` : "Change rank"} description={staff ? `Currently ${ROLE_META[staff.role].label}. Mentors move members between Junior Moderator and Moderator.` : undefined} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={options.length === 0} onClick={() => void submit()}>Confirm</Button></>}>
      <div className="space-y-4">
        <Field label="New rank" htmlFor="rk-role">
          <SelectMenu<Role> ariaLabel="New rank" value={role} onChange={setRole} options={options.map((r) => ({ value: r, label: ROLE_META[r].label, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex }))} />
        </Field>
        <Field label="Reason" htmlFor="rk-note"><Textarea id="rk-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Why is this person ready?" /></Field>
      </div>
    </Modal>
  );
}

function CommendModal({ staffId, onClose, onDone }: { staffId: string | null; onClose(): void; onDone(): void }) {
  const me = useCurrentUser();
  const { get } = useStaffDirectory();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const staff = staffId ? get(staffId) : null;

  const submit = async () => {
    if (!staffId) return;
    if (title.trim().length < 4) return setError("Give the commendation a title of at least 4 characters.");
    setError(null);
    setBusy(true);
    try {
      await teamService.commend({ staffId, title: title.trim(), body: body.trim() }, me.id);
      setTitle("");
      setBody("");
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to record commendation.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="sm" error={error} title={staff ? `Commend ${staff.displayName}` : "Commend"} description="Positive recognition notifies them and appears in the audit log." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Record</Button></>}>
      <div className="space-y-4">
        <Field label="Title" htmlFor="cm-title" required><Input id="cm-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Outstanding raid response" /></Field>
        <Field label="Details" htmlFor="cm-body"><Textarea id="cm-body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What did they do well?" /></Field>
      </div>
    </Modal>
  );
}
