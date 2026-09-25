"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowUpDown, CalendarCheck, CalendarClock, CheckCheck, ChevronRight, Crown, FileText, GraduationCap, Medal, Network, Search,
  Send, ShieldAlert, TriangleAlert, UserRoundCog, Users,
} from "lucide-react";
import type { EvaluationSchedule, Quarter, Role, StaffMember, StaffWarning, Team, WarningSeverity } from "@/lib/types";
import { ROLE_META, STANDING_META, canManageRole, compareStaff, roleRank, standingMeta, standingScoreLabel } from "@/lib/permissions";
import { TEAM_FOCUS_META } from "@/config/team-focus";
import { ALL_MODULES, TRAINING_TRACKS } from "@/data/training";
import { cn, formatDate, formatRelative, pluralize } from "@/lib/utils";
import { mentorshipService, staffService, teamService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { ProgressBar } from "@/components/ui/progress";
import { Avatar } from "@/components/ui/avatar";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonCard, SkeletonList } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { RoleBadge, StandingBadge, StatusBadge, ToneChip } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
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
    <RequirePermission permission="view:mentorship">
      <Mentorship />
    </RequirePermission>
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
    const [staff, warnings, assignments] = await Promise.all([
      staffService.list(),
      // Record visibility is permission-based; members without it still get
      // their own warnings via the self path below.
      mentorshipService.listWarnings().catch(() => [] as StaffWarning[]),
      mentorshipService.listMentorships(),
    ]);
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
    return { staff, warnings, assignments, teams, schedules, now: Date.now() };
  }, [me.id], { key: `mentorship:${me.id}` });

  const myTeams = useMemo(() => (data?.teams ?? []).filter((t) => t.mentorIds.includes(me.id)), [data, me.id]);
  const isMentor = myTeams.length > 0 || (data?.assignments ?? []).some((a) => a.status === "active" && a.mentorId === me.id) || can("manage:staff") || can("manage:mentorship");
  const team = data?.teams ? myTeams[0] ?? null : null;

  const roster = useMemo(() => {
    if (!data) return [];
    const ids = new Set(myTeams.flatMap((t) => t.memberIds));
    const assignments = data.assignments.filter((a) => a.status === "active" && (a.mentorId === me.id || can("manage:mentorship"))).map((a) => a.menteeId);
    const list = data.staff.filter((s) => ids.has(s.id) || assignments.includes(s.id) || (myTeams.length === 0 && assignments.length === 0 && s.mentorId === me.id));
    const q = query.trim().toLowerCase();
    return list.filter((s) => !q || `${s.displayName} ${s.username} ${s.modId}`.toLowerCase().includes(q)).sort(compareStaff);
  }, [data, myTeams, me.id, query, can]);

  const myWarnings = (data?.warnings ?? []).filter((w) => w.staffId === me.id);
  const teamWarnings = (data?.warnings ?? []).filter((w) => roster.some((r) => r.id === w.staffId));
  const schedules = data?.schedules ?? [];
  const pendingPublish = schedules.filter((s) => !s.published && !s.completed);
  const overdue = schedules.filter((s) => s.missed);

  if (loading && !data) return <div className="space-y-6"><PageHeader eyebrow="Management" title="Mentorship" /><SkeletonCard lines={4} /><SkeletonList rows={4} /></div>;
  if (error || !data) return <ErrorState onRetry={reload} />;

  /* ---------- non-mentor view ---------- */
  if (!isMentor) {
    const mentor = get(me.mentorId);
    return (
      <div>
        <PageHeader eyebrow="Management" title="Mentorship" description="Your mentor, your development and any warnings recorded against you." />
        <div className="grid gap-6 lg:grid-cols-2">
          <Card>
            <CardHeader title="Your mentor" description="Your first point of contact for questions and feedback" icon={UserRoundCog} />
            {mentor ? (
              <Link href={`/dashboard/directory/${mentor.id}`} className="rank-card flex items-center gap-4 rounded-2xl border border-border p-4" style={{ "--rank": ROLE_META[mentor.role].hex, "--rank-2": ROLE_META[mentor.role].hex2 } as React.CSSProperties}>
                <Avatar name={mentor.displayName} src={mentor.avatar} size="lg" rank={mentor.role} status={mentor.status} />
                <span className="min-w-0"><span className="block truncate font-semibold text-fg">{mentor.displayName}</span><span className="block text-sm text-muted">{ROLE_META[mentor.role].label} · {mentor.modId}</span></span>
              </Link>
            ) : (
              <EmptyState compact icon={UserRoundCog} title="No mentor assigned" description="Ask an administrator to pair you with a mentor." />
            )}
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
        title="Mentorship console"
        description="Guide your team: assign training, schedule and publish evaluations, record warnings and commendations, and manage ranks."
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
          <p className="mt-2 text-sm leading-6 text-muted">Persistent mentorship assignments are live below, but team rosters and the evaluation schedule board still await their persistent backend, so those panels are unavailable in production instead of showing sample data.</p>
        </div>
      )}

      <div className="stagger mb-6 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Team members" value={roster.length} icon={Users} tone="accent" hint={team ? team.name : "Mentees assigned to you"} />
        <StatCard label="Needs support" value={roster.filter((t) => ["needs_improvement", "probation", "unsatisfactory"].includes(t.standing ?? "")).length} icon={TriangleAlert} tone="warning" />
        {data.schedules ? <StatCard label="Evaluations to publish" value={pendingPublish.length} icon={CalendarClock} tone={pendingPublish.length ? "warning" : "success"} hint={overdue.length ? `${overdue.length} missed` : "On track"} /> : <StatCard label="Evaluations to publish" value={0} icon={CalendarClock} tone="neutral" hint="Schedule board pending" />}
        <StatCard label="Avg training" value={`${Math.round(roster.reduce((n, t) => n + t.trainingProgress, 0) / Math.max(roster.length, 1))}%`} icon={GraduationCap} tone="success" />
      </div>

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <Tabs<Tab> variant="pills" className="w-fit" ariaLabel="Mentorship sections" value={tab} onChange={(v) => setTab(v)} items={[
          { value: "team", label: "My team", count: roster.length },
          { value: "program", label: "Academy & assignments", count: (data.assignments ?? []).filter((a) => a.status === "active").length },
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

      {tab === "program" && <AssignmentsSection assignments={data.assignments} staff={data.staff} now={data.now} readOnly={readOnly} onChanged={reload} />}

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
/*  Academy & mentorship assignments (persistent, Phase 4D)            */
/* ------------------------------------------------------------------ */
type Assignment = Awaited<ReturnType<typeof import("@/services").mentorshipService.listMentorships>>[number];

const ASSIGNMENT_STATUS_META: Record<string, { label: string; tone: "success" | "info" | "neutral" }> = {
  active: { label: "Active", tone: "success" },
  graduated: { label: "Graduated", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
};

function AssignmentsSection({ assignments, staff, now, readOnly, onChanged }: { assignments: Assignment[]; staff: StaffMember[]; now: number; readOnly: boolean; onChanged(): void }) {
  const { can } = useAuth();
  const toast = useToast();
  const [assignOpen, setAssignOpen] = useState(false);
  const [ending, setEnding] = useState<Assignment | null>(null);
  const manage = can("manage:mentorship") && !readOnly;
  const name = (id: string) => staff.find((m) => m.id === id)?.displayName ?? `staff ${id.slice(0, 8)}`;

  const act = async (label: string, fn: () => Promise<unknown>) => {
    try {
      await fn();
      onChanged();
      toast.success(label);
    } catch (err) {
      toast.error("Action failed", err instanceof Error ? err.message : undefined);
    }
  };

  const active = assignments.filter((a) => a.status === "active");
  const past = assignments.filter((a) => a.status !== "active");

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">The Junior Mod Academy runs six weeks with a senior moderator or admin as mentor, at most three active mentees per mentor, and extensions up to eight extra weeks. Graduation promotes the member to Moderator.</p>
        {manage && <Button variant="primary" size="sm" onClick={() => setAssignOpen(true)}>Assign mentor</Button>}
      </div>

      {active.length === 0 && past.length === 0 && (
        <EmptyState icon={GraduationCap} title="No assignments yet" description={manage ? "Pair a junior moderator with a mentor to start the Academy." : "Assignments appear here once they are created."} />
      )}

      {active.length > 0 && (
        <div className="grid gap-3 md:grid-cols-2">
          {active.map((a) => {
            const expected = a.expectedEnd ?? a.extendedUntil;
            const overdue = expected ? new Date(expected).getTime() < now : false;
            return (
              <Card key={a.id} padding="sm" className="p-4">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="accent" size="sm">{a.kind === "academy" ? "Academy" : "Mentorship"}</Badge>
                  <Badge tone={ASSIGNMENT_STATUS_META[a.status ?? "active"]?.tone ?? "success"} size="sm">{ASSIGNMENT_STATUS_META[a.status ?? "active"]?.label ?? a.status}</Badge>
                  {overdue && <Badge tone="warning" size="sm">Past expected end</Badge>}
                </div>
                <div className="mt-3 grid gap-2 text-sm">
                  <p className="text-muted"><span className="text-subtle">Mentor</span> <Link href={`/dashboard/directory/${a.mentorId}`} className="font-medium text-fg hover:text-accent">{name(a.mentorId)}</Link></p>
                  <p className="text-muted"><span className="text-subtle">Mentee</span> <Link href={`/dashboard/directory/${a.menteeId}`} className="font-medium text-fg hover:text-accent">{name(a.menteeId)}</Link></p>
                  <p className="text-xs text-subtle">Started {formatDate(a.startedAt, "medium")} · Expected end {expected ? formatDate(expected, "medium") : "not set"}{a.extendedUntil ? ` · Extended to ${formatDate(a.extendedUntil, "medium")}` : ""}</p>
                </div>
                {(a.goals?.length ?? 0) > 0 && (
                  <ul className="mt-2 list-disc space-y-0.5 pl-4 text-xs text-muted">{a.goals!.map((g, i) => <li key={i}>{g}</li>)}</ul>
                )}
                {(a.updates?.length ?? 0) > 0 && (
                  <div className="mt-3 border-t border-border pt-2">
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Latest update</p>
                    <p className="mt-1 text-xs leading-5 text-muted">{a.updates![a.updates!.length - 1]!.body}</p>
                  </div>
                )}
                {manage && (
                  <div className="mt-3 flex flex-wrap gap-1.5 border-t border-border pt-3">
                    <Button size="xs" variant="subtle" onClick={() => void act("Assignment extended", () => mentorshipService.extendAssignment(a.id))} disabled={a.kind !== "academy"}>Extend 2 weeks</Button>
                    <Button size="xs" variant="primary" leftIcon={<CheckCheck className="h-3.5 w-3.5" />} onClick={() => void act("Graduated to Moderator", () => mentorshipService.graduate(a.id))} disabled={a.kind !== "academy"}>Graduate</Button>
                    <Button size="xs" variant="ghost" onClick={() => setEnding(a)}>End</Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {past.length > 0 && (
        <Card padding="sm">
          <CardHeader title="Completed assignments" description="Graduations and ended pairings stay on record." />
          <ul className="divide-y divide-border">
            {past.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2 py-2.5 text-sm">
                <Badge tone={ASSIGNMENT_STATUS_META[a.status ?? "active"]?.tone ?? "neutral"} size="sm">{ASSIGNMENT_STATUS_META[a.status ?? "active"]?.label ?? a.status}</Badge>
                <span className="font-medium text-fg">{name(a.menteeId)}</span>
                <span className="text-muted">mentored by {name(a.mentorId)}</span>
                <span className="ml-auto text-xs text-subtle">{a.endedAt ? `Ended ${formatDate(a.endedAt, "medium")}` : ""}</span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {assignOpen && <AssignMentorModal onClose={() => setAssignOpen(false)} onDone={() => { setAssignOpen(false); onChanged(); toast.success("Mentor assigned"); }} staff={staff} />}
      {ending && (
        <Modal open onClose={() => setEnding(null)} title={`End assignment for ${name(ending.menteeId)}`} description="A reason is required and the action is audited." size="sm"
          footer={<EndAssignmentFooter assignment={ending} onClose={() => setEnding(null)} onDone={() => { setEnding(null); onChanged(); toast.success("Assignment ended"); }} />}>
          <p className="text-sm text-muted">The mentee keeps their rank and records. Only the pairing ends.</p>
        </Modal>
      )}
    </div>
  );
}

function EndAssignmentFooter({ assignment, onClose, onDone }: { assignment: Assignment; onClose(): void; onDone(): void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <>
      <Field label="Reason" htmlFor="end-assignment-reason" required className="flex-1">
        <Input id="end-assignment-reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Mentee transferred to another team" />
      </Field>
      <div className="flex items-center gap-2">
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button loading={busy} onClick={async () => {
          if (reason.trim().length < 4) return;
          setBusy(true);
          try { await mentorshipService.endAssignment(assignment.id, reason.trim()); onDone(); } finally { setBusy(false); }
        }}>End assignment</Button>
      </div>
    </>
  );
}

function AssignMentorModal({ onClose, onDone, staff }: { onClose(): void; onDone(): void; staff: StaffMember[] }) {
  const mentors = staff.filter((m) => ["senior_mod", "admin", "owner"].includes(m.role));
  const mentees = staff.filter((m) => m.role === "junior_mod" && m.account.status !== "terminated");
  const [mentorId, setMentorId] = useState("");
  const [menteeId, setMenteeId] = useState("");
  const [kind, setKind] = useState<"academy" | "mentorship">("academy");
  const [goals, setGoals] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mentorId || !menteeId) return setError("Pick both a mentor and a mentee.");
    setError(null);
    setBusy(true);
    try {
      await mentorshipService.assignMentor(menteeId, mentorId, "", kind, goals.split("\n").map((g) => g.trim()).filter(Boolean));
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to assign.");
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Assign a mentor" description="Academy pairings are for junior moderators; mentors must be senior moderator or above." size="sm"
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="assign-mentor" loading={busy}>Assign</Button></>}>
      <form id="assign-mentor" onSubmit={submit} noValidate className="space-y-4">
        {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error}</p>}
        <Field label="Mentee" htmlFor="am-mentee" required>
          <SelectMenu ariaLabel="Mentee" id="am-mentee" value={menteeId} onChange={setMenteeId} options={mentees.map((m) => ({ value: m.id, label: m.displayName, description: `${m.modId} · ${ROLE_META[m.role].label}` }))} />
        </Field>
        <Field label="Mentor" htmlFor="am-mentor" required>
          <SelectMenu ariaLabel="Mentor" id="am-mentor" value={mentorId} onChange={setMentorId} options={mentors.map((m) => ({ value: m.id, label: m.displayName, description: ROLE_META[m.role].label }))} />
        </Field>
        <Field label="Program" htmlFor="am-kind">
          <SelectMenu ariaLabel="Program" id="am-kind" value={kind} onChange={(v: string) => setKind(v as "academy" | "mentorship")} options={[{ value: "academy", label: "Junior Mod Academy (6 weeks)" }, { value: "mentorship", label: "General mentorship" }]} />
        </Field>
        <Field label="Goals (one per line, optional)" htmlFor="am-goals"><Textarea id="am-goals" rows={3} value={goals} onChange={(e) => setGoals(e.target.value)} /></Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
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
    setBusy(editing.id);
    try {
      onChanged(await teamService.rescheduleSchedule(editing.id, new Date(`${date}T17:00:00`).toISOString(), me.id));
      toast.success("Evaluation rescheduled");
      setEditing(null);
    } catch (e) {
      toast.error("Outside the quarter window", e instanceof Error ? e.message : undefined);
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

      <Modal open={!!editing} onClose={() => setEditing(null)} size="sm" title="Reschedule evaluation" description={editing ? `Must stay inside ${QUARTER_LABEL[editing.quarter]}.` : undefined} footer={<><Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button><Button loading={!!busy} onClick={() => void reschedule()}>Save date</Button></>}>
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
  const toast = useToast();
  const [severity, setSeverity] = useState<WarningSeverity>("documented");
  const [reason, setReason] = useState("");
  const [expectations, setExpectations] = useState("");
  const [reviewDays, setReviewDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const staff = staffId ? get(staffId) : null;

  const submit = async () => {
    if (!staffId) return;
    if (reason.trim().length < 10) return toast.error("Describe what happened", "At least 10 characters.");
    if (expectations.trim().length < 10) return toast.error("Set clear expectations", "At least 10 characters.");
    setBusy(true);
    try {
      const created = await mentorshipService.issueWarning({ staffId, severity, reason: reason.trim(), expectations: expectations.trim(), reviewDate: reviewDays ? new Date(Date.now() + Number(reviewDays) * 86_400_000).toISOString() : null }, me.id);
      setReason("");
      setExpectations("");
      onIssued(created);
    } catch (e) {
      toast.error("Unable to record warning", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="md" title={staff ? `Record a warning: ${staff.displayName}` : "Record a warning"} description="Warnings are private to staff leadership and the member, and appear in the audit log. Each warning also files a linked, restricted Staff Record — visible only to authorized staff in Tools → Staff Records." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Record warning</Button></>}>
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
  const me = useCurrentUser();
  const { get } = useStaffDirectory();
  const toast = useToast();
  const [trackId, setTrackId] = useState(TRAINING_TRACKS[0]!.id);
  const [moduleId, setModuleId] = useState(TRAINING_TRACKS[0]!.modules[0]!.id);
  const [dueDate, setDueDate] = useState(() => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10));
  const [busy, setBusy] = useState(false);
  const staff = staffId ? get(staffId) : null;
  const track = TRAINING_TRACKS.find((t) => t.id === trackId) ?? TRAINING_TRACKS[0]!;

  const submit = async () => {
    if (!staffId) return;
    setBusy(true);
    try {
      await trainingService.assign(staffId, moduleId, new Date(`${dueDate}T23:00:00`).toISOString(), me.id);
      onDone();
    } catch (e) {
      toast.error("Unable to assign training", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="md" title={staff ? `Assign training: ${staff.displayName}` : "Assign training"} description="Pick a track, then the specific module and a due date. They're notified immediately." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Assign module</Button></>}>
      <div className="space-y-4">
        <Field label="Training track" htmlFor="at-track">
          <div className="grid gap-2 sm:grid-cols-2">
            {TRAINING_TRACKS.map((t) => (
              <button key={t.id} type="button" aria-pressed={trackId === t.id} onClick={() => { setTrackId(t.id); setModuleId(t.modules[0]!.id); }} className={cn("flex items-center gap-2.5 rounded-xl border p-2.5 text-left text-sm transition", trackId === t.id ? "border-accent/50 bg-accent/8" : "border-border hover:bg-surface-2")}>
                <span className="rank-gradient grid h-9 w-9 shrink-0 place-items-center rounded-xl text-white" style={{ "--rank": ROLE_META[t.role].hex, "--rank-2": ROLE_META[t.role].hex2 } as React.CSSProperties}><MetaIcon name={t.icon} className="h-4 w-4" /></span>
                <span className="min-w-0"><span className="block truncate font-medium text-fg">{t.title}</span><span className="block text-[11px] text-subtle">{t.modules.length} modules</span></span>
              </button>
            ))}
          </div>
        </Field>
        <Field label="Module" htmlFor="at-module">
          <SelectMenu ariaLabel="Module" value={moduleId} onChange={setModuleId} options={track.modules.map((m) => ({ value: m.id, label: `${m.order}. ${m.title}`, description: `${m.durationMinutes} min · ${m.type}` }))} />
        </Field>
        <Field label="Due date" htmlFor="at-due"><Input id="at-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} /></Field>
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
      toast.error("Unable to change rank", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="sm" title={staff ? `Change rank: ${staff.displayName}` : "Change rank"} description={staff ? `Currently ${ROLE_META[staff.role].label}. Mentors move members between Junior Moderator and Moderator.` : undefined} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={options.length === 0} onClick={() => void submit()}>Confirm</Button></>}>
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
  const staff = staffId ? get(staffId) : null;

  const submit = async () => {
    if (!staffId) return;
    if (title.trim().length < 4) return toast.error("Give the commendation a title");
    setBusy(true);
    try {
      await teamService.commend({ staffId, title: title.trim(), body: body.trim() }, me.id);
      setTitle("");
      setBody("");
      onDone();
    } catch (e) {
      toast.error("Unable to record commendation", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={!!staffId} onClose={onClose} size="sm" title={staff ? `Commend ${staff.displayName}` : "Commend"} description="Positive recognition notifies them and appears in the audit log." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void submit()}>Record</Button></>}>
      <div className="space-y-4">
        <Field label="Title" htmlFor="cm-title" required><Input id="cm-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Outstanding raid response" /></Field>
        <Field label="Details" htmlFor="cm-body"><Textarea id="cm-body" rows={3} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What did they do well?" /></Field>
      </div>
    </Modal>
  );
}
