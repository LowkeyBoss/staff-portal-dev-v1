"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft, CalendarDays, ChevronDown, ClipboardList, Crown, GraduationCap, Lock, MessageSquarePlus, Network, PlayCircle,
  RotateCcw, Send, Sparkles, Trash2, Users,
} from "lucide-react";
import type { Team, TrainingProgressRecord, TrainingTrack } from "@/lib/types";
import { ROLE_META, compareStaff, roleRank } from "@/lib/permissions";
import { TEAM_FOCUS_META } from "@/config/team-focus";
import { cn, formatDate, formatRelative, pluralize } from "@/lib/utils";
import { teamService, trainingService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader, StatCard } from "@/components/ui/card";
import { Tabs } from "@/components/ui/tabs";
import { Button, LinkButton } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/avatar";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState, ErrorState, SkeletonCard, SkeletonGrid } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { RoleBadge, StandingBadge, StatusBadge, ToneChip } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";

type Tab = "overview" | "training" | "roster" | "directory";

export default function TeamsPage() {
  return (
    <RequirePermission permission="view:teams">
      <Teams />
    </RequirePermission>
  );
}

function Teams() {
  const me = useCurrentUser();
  const { can, readOnly } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [tab, setTab] = useState<Tab>("overview");
  const [viewing, setViewing] = useState<string | null>(null);

  const { data, loading, error, reload, setData } = useAsync(async () => {
    const [teams, tracks, progress] = await Promise.all([teamService.list(), trainingService.getTracks(), trainingService.getProgress(me.id)]);
    return { teams, tracks, progress };
  }, [me.id], { key: `teams:${me.id}` });

  const myTeam = useMemo(() => data?.teams.find((t) => t.memberIds.includes(me.id) || t.mentorIds.includes(me.id)) ?? null, [data, me.id]);
  const active = useMemo(() => data?.teams.find((t) => t.id === (viewing ?? myTeam?.id)) ?? null, [data, viewing, myTeam]);
  const isOtherTeam = !!active && active.id !== myTeam?.id;
  const isMentorHere = !!active && active.mentorIds.includes(me.id);

  if (loading && !data) return <div className="space-y-6"><PageHeader eyebrow="Staff" title="Teams" /><SkeletonCard lines={4} /><SkeletonGrid count={3} /></div>;
  if (error || !data) return <ErrorState onRetry={reload} />;

  const patch = (t: Team) => setData((d) => (d ? { ...d, teams: d.teams.map((x) => (x.id === t.id ? t : x)) } : d));

  return (
    <div>
      <PageHeader
        eyebrow="Staff"
        title="Teams"
        description="Your mini-team, its mentors, the training assigned to you, and every other active team."
        actions={can("manage:teams") ? <LinkButton href="/dashboard/tools/teams" variant="secondary" leftIcon={<Network className="h-4 w-4" />}>Manage teams</LinkButton> : undefined}
      />

      {!myTeam && !viewing ? (
        <>
          <EmptyState icon={Network} title="You haven't been assigned to a team yet" description="Teams are created and staffed by the Owner. You can still browse every active team below; your training unlocks once a mentor assigns it." className="mb-6" />
          <TeamDirectory teams={data.teams} myTeamId={null} onOpen={(id) => { setViewing(id); setTab("overview"); }} />
        </>
      ) : !active ? (
        <ErrorState title="Team not found" onRetry={() => setViewing(null)} />
      ) : (
        <div className="space-y-6">
          {isOtherTeam && (
            <button type="button" onClick={() => setViewing(null)} className="group inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg">
              <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
              {myTeam ? "Back to my team" : "Back to all teams"}
            </button>
          )}

          <TeamBanner team={active} isMine={!isOtherTeam} memberCount={active.memberIds.length + active.mentorIds.length} />

          <Tabs<Tab>
            variant="pills"
            className="w-fit"
            ariaLabel="Team sections"
            value={tab}
            onChange={(v) => setTab(v)}
            items={[
              { value: "overview", label: "Overview" },
              ...(!isOtherTeam ? [{ value: "training" as const, label: "My training", icon: GraduationCap }] : []),
              { value: "roster", label: "Roster", count: active.memberIds.length + active.mentorIds.length },
              { value: "directory", label: "All teams", count: data.teams.length },
            ]}
          />

          {tab === "overview" && <TeamOverview team={active} isMentorHere={isMentorHere && !readOnly} onUpdated={patch} />}
          {tab === "training" && <MyTraining tracks={data.tracks} progress={data.progress} team={active} />}
          {tab === "roster" && <TeamRoster team={active} />}
          {tab === "directory" && <TeamDirectory teams={data.teams} myTeamId={myTeam?.id ?? null} onOpen={(id) => { setViewing(id === myTeam?.id ? null : id); setTab("overview"); }} />}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Banner — shown in full, never cropped awkwardly                     */
/* ------------------------------------------------------------------ */
function TeamBanner({ team, isMine, memberCount }: { team: Team; isMine: boolean; memberCount: number }) {
  const focus = TEAM_FOCUS_META[team.focus] ?? TEAM_FOCUS_META.training;
  return (
    <Card padding="none" className="overflow-hidden">
      <div className="relative aspect-[1100/280] w-full overflow-hidden" style={{ background: `linear-gradient(135deg, ${team.color}, color-mix(in oklab, ${team.color} 35%, #0b0a12))` }}>
        {team.banner && (
          // Full-width cover with configurable vertical framing so nothing important is cut off.
          <img src={team.banner} alt={`${team.name} banner`} className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `50% ${team.bannerPosition ?? 50}%` }} />
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/35 to-transparent" aria-hidden />
      </div>
      <div className="px-5 pb-5 sm:px-7 sm:pb-6">
        {/* `relative` lifts this overlap row above the banner: the banner image
           is absolutely positioned, so without positioning here it would paint
           on top of the team picture that intentionally overlaps it. */}
        <div className="relative -mt-10 flex flex-wrap items-end justify-between gap-4 sm:-mt-12">
          <div className="flex items-end gap-4">
            <span className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-3xl text-2xl font-bold text-white ring-[3px] ring-bg" style={{ background: team.color }}>
              {team.avatar ? <img src={team.avatar} alt="" className="h-full w-full object-cover" /> : team.name.slice(0, 1)}
            </span>
            <div className="pb-1">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{team.name}</h2>
              <p className="mt-0.5 max-w-xl text-sm text-muted">{team.description || "No description yet."}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-1">
            {isMine && <Badge tone="accent">Your team</Badge>}
            <ToneChip color={focus.hex} icon={focus.icon} size="sm">{focus.label}</ToneChip>
            <ToneChip color="#a1a1aa" icon="eventMeeting" size="sm">Established {formatDate(team.createdAt, "medium")}</ToneChip>
            <ToneChip color="#a1a1aa" size="sm">{pluralize(memberCount, "member")}</ToneChip>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  Overview: hierarchy + bulletin board                                */
/* ------------------------------------------------------------------ */
function TeamOverview({ team, isMentorHere, onUpdated }: { team: Team; isMentorHere: boolean; onUpdated(t: Team): void }) {
  const me = useCurrentUser();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [bulletin, setBulletin] = useState("");
  const [posting, setPosting] = useState(false);
  const focus = TEAM_FOCUS_META[team.focus] ?? TEAM_FOCUS_META.training;

  const mentors = team.mentorIds.map(get).filter(Boolean).sort((a, b) => compareStaff(a!, b!));
  const members = team.memberIds.map(get).filter(Boolean).sort((a, b) => compareStaff(a!, b!));

  const post = async () => {
    if (bulletin.trim().length < 3) return;
    setPosting(true);
    try {
      onUpdated(await teamService.postBulletin(team.id, bulletin, me.id));
      setBulletin("");
      toast.success("Posted to the bulletin board");
    } catch (e) {
      toast.error("Unable to post", e instanceof Error ? e.message : undefined);
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Team hierarchy" description="Mentors lead the team; members are ordered by rank, then by staff ID." icon={Users} />
          <div className="space-y-4">
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle"><Crown className="h-3 w-3 text-amber-400" />Mentors</p>
              <div className="space-y-2">
                {mentors.length === 0 && <p className="text-sm text-muted">No mentor assigned yet.</p>}
                {mentors.map((m) => (
                  <Link key={m!.id} href={`/dashboard/directory/${m!.id}`} className="rank-card flex items-center gap-3 rounded-2xl border border-border bg-surface-2/50 p-3" style={{ "--rank": ROLE_META[m!.role].hex, "--rank-2": ROLE_META[m!.role].hex2 } as React.CSSProperties}>
                    <Avatar name={m!.displayName} src={m!.avatar} size="md" rank={m!.role} status={m!.status} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2"><span className="truncate font-semibold text-fg">{m!.displayName}</span><ToneChip color="#fbbf24" size="xs">Mentor</ToneChip></span>
                      <span className="block truncate text-xs text-muted">{m!.modId} · {m!.timezone.split("/").pop()?.replace(/_/g, " ")}</span>
                    </span>
                    <RoleBadge role={m!.role} size="xs" short />
                  </Link>
                ))}
              </div>
            </div>
            <div>
              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-subtle">Members</p>
              <div className="grid gap-2 sm:grid-cols-2">
                {members.length === 0 && <p className="text-sm text-muted">No members assigned yet.</p>}
                {members.map((m) => (
                  <Link key={m!.id} href={`/dashboard/directory/${m!.id}`} className="rank-card flex items-center gap-3 rounded-xl border border-border p-2.5" style={{ "--rank": ROLE_META[m!.role].hex, "--rank-2": ROLE_META[m!.role].hex2 } as React.CSSProperties}>
                    <Avatar name={m!.displayName} src={m!.avatar} size="sm" rank={m!.role} status={m!.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{m!.displayName}</span>
                      <span className="block truncate text-xs text-subtle">{m!.modId} · {ROLE_META[m!.role].short}</span>
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </Card>

        <Card>
          <CardHeader title="What this team does" icon={Sparkles} />
          <div className="flex items-start gap-3 rounded-2xl border border-border bg-surface-2/50 p-4">
            <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${focus.hex} 16%, transparent)`, color: focus.hex }}>
              <MetaIcon name={focus.icon} className="h-5 w-5" />
            </span>
            <div>
              <p className="text-sm font-semibold text-fg">{focus.label}</p>
              <p className="mt-0.5 text-sm leading-6 text-muted">{focus.description}</p>
              {team.focus !== "training" && <p className="mt-2 text-xs text-subtle">Every team also trains and evaluates its own members; this is the team's additional specialism.</p>}
            </div>
          </div>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader title="Bulletin board" description={isMentorHere ? "Post updates for your team." : "Updates from your mentors."} icon={MessageSquarePlus} />
        {isMentorHere && (
          <div className="mb-4">
            <Textarea rows={3} value={bulletin} onChange={(e) => setBulletin(e.target.value)} placeholder="Share an update, a reminder or a win…" aria-label="New bulletin" />
            <Button size="sm" className="mt-2" loading={posting} leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void post()} disabled={bulletin.trim().length < 3}>Post to board</Button>
          </div>
        )}
        {team.bulletins.length === 0 ? (
          <EmptyState compact icon={MessageSquarePlus} title="Board is empty" description={isMentorHere ? "Post the first update for your team." : "Your mentors haven't posted yet."} />
        ) : (
          <ul className="space-y-2.5">
            {team.bulletins.map((b) => {
              const author = get(b.authorId);
              return (
                <li key={b.id} className="group relative rounded-2xl border border-border bg-surface-2/50 p-3.5">
                  {b.pinned && <Badge tone="accent" size="sm" className="mb-2">Pinned</Badge>}
                  <p className="text-sm leading-6 text-fg">{b.body}</p>
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-subtle">
                    {author && <Avatar name={author.displayName} src={author.avatar} size="xs" rank={author.role} />}
                    {author?.displayName ?? "Mentor"} · {formatRelative(b.createdAt)}
                  </p>
                  {isMentorHere && (
                    <button type="button" aria-label="Delete bulletin" onClick={async () => { onUpdated(await teamService.removeBulletin(team.id, b.id)); toast.success("Bulletin removed"); }} className="absolute right-2 top-2 rounded-lg p-1.5 text-subtle opacity-0 transition hover:bg-surface-3 hover:text-danger group-hover:opacity-100">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Training — assigned by your mentor, surfaced inside your team       */
/* ------------------------------------------------------------------ */
function MyTraining({ tracks, progress, team }: { tracks: TrainingTrack[]; progress: TrainingProgressRecord[]; team: Team }) {
  const me = useCurrentUser();
  const { get } = useStaffDirectory();
  const [openTrack, setOpenTrack] = useState<string | null>(null);

  const recFor = (moduleId: string) => progress.find((p) => p.moduleId === moduleId) ?? null;
  // A module is available when a mentor assigned it, or it belongs to a track for your rank.
  const trackUnlocked = (t: TrainingTrack) => roleRank(t.role) <= roleRank(me.role) || t.modules.some((m) => recFor(m.id)?.assignedBy);
  const assigned = progress.filter((p) => p.assignedBy && p.status !== "completed");
  const allModules = tracks.flatMap((t) => t.modules);
  const completed = progress.filter((p) => p.status === "completed").length;
  const relevant = tracks.filter(trackUnlocked);
  const totalRelevant = relevant.reduce((n, t) => n + t.modules.length, 0);
  const firstOpen = openTrack ?? relevant.find((t) => t.modules.some((m) => recFor(m.id)?.status !== "completed"))?.id ?? relevant[0]?.id ?? null;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Overall progress" value={`${totalRelevant ? Math.round((completed / totalRelevant) * 100) : 0}%`} icon={GraduationCap} tone="accent" hint={`${completed} of ${totalRelevant} modules`} />
        <StatCard label="Assigned to you" value={assigned.length} icon={ClipboardList} tone={assigned.length ? "warning" : "success"} hint={assigned.length ? "Awaiting completion" : "Nothing outstanding"} />
        <StatCard label="Unlocked tracks" value={relevant.length} icon={Sparkles} tone="info" hint={`of ${tracks.length} total`} />
        <StatCard label="Your mentor" value={get(team.mentorIds[0] ?? "")?.displayName.split(" ")[0] ?? "—"} icon={Crown} tone="pink" hint="Assigns your training" />
      </div>

      {assigned.length > 0 && (
        <Card className="border-accent/30 bg-accent/5">
          <CardHeader title="Assigned by your mentor" description="These have a due date, so complete them first." icon={ClipboardList} />
          <ul className="space-y-2">
            {assigned.map((p) => {
              const mod = allModules.find((m) => m.id === p.moduleId);
              const track = tracks.find((t) => t.id === mod?.trackId);
              if (!mod) return null;
              const overdue = p.dueDate ? new Date(p.dueDate) < new Date() : false;
              return (
                <li key={p.id}>
                  <Link href={`/dashboard/training/${mod.id}`} className="flex items-center gap-3 rounded-xl border border-border bg-surface p-3 transition hover:bg-surface-2">
                    <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><MetaIcon name={track?.icon ?? "moduleLesson"} className="h-4 w-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium text-fg">{mod.title}</span>
                      <span className="block truncate text-xs text-muted">{track?.title} · assigned by {get(p.assignedBy)?.displayName ?? "your mentor"}</span>
                    </span>
                    {p.dueDate && <Badge tone={overdue ? "danger" : "warning"} size="sm">{overdue ? "Overdue" : `Due ${formatDate(p.dueDate, "short")}`}</Badge>}
                  </Link>
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      <div className="space-y-4">
        {tracks.map((track) => {
          const unlocked = trackUnlocked(track);
          const done = track.modules.filter((m) => recFor(m.id)?.status === "completed").length;
          const open = firstOpen === track.id;
          const role = ROLE_META[track.role];
          return (
            <Card key={track.id} padding="none" className={cn("overflow-hidden", !unlocked && "opacity-70")}>
              <button type="button" onClick={() => setOpenTrack(open ? "" : track.id)} aria-expanded={open} className="flex w-full items-center gap-4 p-5 text-left transition hover:bg-surface-2/50">
                <span className="rank-gradient rank-glow grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white" style={{ "--rank": role.hex, "--rank-2": role.hex2 } as React.CSSProperties} aria-hidden>
                  <MetaIcon name={track.icon} className="h-6 w-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-semibold text-fg">{track.title}</span>
                    {!unlocked && <Badge tone="neutral" size="sm"><Lock className="h-3 w-3" />Unlocks at {role.label}</Badge>}
                    {unlocked && done === track.modules.length && <Badge tone="success" size="sm">Complete</Badge>}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted">{track.description}</span>
                  <span className="mt-3 block max-w-md">
                    <ProgressBar value={done} max={track.modules.length} size="sm" barClassName="rank-gradient" />
                    <span className="mt-1.5 block text-xs font-medium text-muted">{done} / {track.modules.length} modules</span>
                  </span>
                </span>
                <ChevronDown className={cn("h-5 w-5 shrink-0 text-subtle transition-transform", open && "rotate-180")} />
              </button>
              {open && (
                <ol className="divide-y divide-border border-t border-border">
                  {track.modules.map((m) => {
                    const rec = recFor(m.id);
                    const status = rec?.status ?? "not_started";
                    const assignedByMentor = !!rec?.assignedBy;
                    const canOpen = unlocked || assignedByMentor;
                    return (
                      <li key={m.id} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                        <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl text-sm font-semibold", status === "completed" ? "bg-emerald-500/15 text-emerald-500" : status === "in_progress" ? "bg-amber-500/15 text-amber-500" : "bg-surface-3 text-muted")}>
                          {status === "completed" ? "✓" : m.order}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-fg">{m.title}</span>
                            <Badge tone="neutral" size="sm" className="capitalize">{m.type}</Badge>
                            {assignedByMentor && <Badge tone="accent" size="sm">Assigned</Badge>}
                            {rec?.dueDate && status !== "completed" && <Badge tone={new Date(rec.dueDate) < new Date() ? "danger" : "warning"} size="sm">Due {formatDate(rec.dueDate, "short")}</Badge>}
                          </span>
                          <span className="mt-0.5 block text-sm text-muted">{m.description}</span>
                          <span className="mt-1 block text-xs text-subtle">{m.durationMinutes} min{m.quiz.length ? ` · ${m.quiz.length} questions` : ""}{rec?.score != null ? ` · scored ${rec.score}%` : ""}</span>
                        </span>
                        <span className="shrink-0">
                          {canOpen ? (
                            <LinkButton href={`/dashboard/training/${m.id}`} size="sm" variant={status === "completed" ? "secondary" : status === "in_progress" ? "primary" : "subtle"} leftIcon={status === "completed" ? <RotateCcw className="h-3.5 w-3.5" /> : <PlayCircle className="h-3.5 w-3.5" />}>
                              {status === "completed" ? "Review" : status === "in_progress" ? "Continue" : "Start"}
                            </LinkButton>
                          ) : (
                            <Badge tone="neutral" size="sm"><Lock className="h-3 w-3" />Locked</Badge>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ol>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Roster                                                              */
/* ------------------------------------------------------------------ */
function TeamRoster({ team }: { team: Team }) {
  const { get } = useStaffDirectory();
  const { can } = useAuth();
  const me = useCurrentUser();
  const everyone = [...team.mentorIds, ...team.memberIds].map(get).filter(Boolean).sort((a, b) => compareStaff(a!, b!));
  return (
    <Card padding="none" className="overflow-hidden">
      <ul className="divide-y divide-border">
        {everyone.map((m) => (
          <li key={m!.id}>
            <Link href={m!.id === me.id ? "/dashboard/profile" : `/dashboard/directory/${m!.id}`} className="flex flex-wrap items-center gap-3 px-4 py-3 transition hover:bg-surface-2 sm:px-5">
              <Avatar name={m!.displayName} src={m!.avatar} size="md" rank={m!.role} status={m!.status} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-medium text-fg">{m!.displayName}</span>
                  {team.mentorIds.includes(m!.id) && <ToneChip color="#fbbf24" size="xs">Mentor</ToneChip>}
                  {m!.id === me.id && <Badge tone="accent" size="sm">You</Badge>}
                </span>
                <span className="block truncate text-xs text-subtle">{m!.modId} · @{m!.username} · joined {formatDate(m!.staffSince, "medium")}</span>
              </span>
              <RoleBadge role={m!.role} size="sm" short />
              <StatusBadge status={m!.status} size="sm" className="hidden sm:inline-flex" />
              {(can("view:team_standings") || m!.id === me.id) && <StandingBadge standing={m!.standing} size="sm" className="hidden md:inline-flex" />}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/*  All teams                                                           */
/* ------------------------------------------------------------------ */
function TeamDirectory({ teams, myTeamId, onOpen }: { teams: Team[]; myTeamId: string | null; onOpen(id: string): void }) {
  const { get } = useStaffDirectory();
  if (teams.length === 0) return <EmptyState icon={Network} title="No active teams" description="The Owner hasn't created any teams yet." />;
  return (
    <div className="stagger grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {teams.map((t) => {
        const focus = TEAM_FOCUS_META[t.focus] ?? TEAM_FOCUS_META.training;
        const people = [...t.mentorIds, ...t.memberIds].map(get).filter(Boolean);
        return (
          <button key={t.id} type="button" onClick={() => onOpen(t.id)} className="card-hover overflow-hidden rounded-2xl border border-border bg-surface text-left shadow-card">
            <div className="relative h-24 overflow-hidden" style={{ background: `linear-gradient(135deg, ${t.color}, color-mix(in oklab, ${t.color} 35%, #0b0a12))` }}>
              {t.banner && <img src={t.banner} alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: `50% ${t.bannerPosition ?? 50}%` }} />}
              <div className="absolute inset-0 bg-gradient-to-t from-surface/90 to-transparent" />
            </div>
            <div className="-mt-6 px-5 pb-5">
              <span className="grid h-12 w-12 place-items-center overflow-hidden rounded-2xl text-lg font-bold text-white ring-[3px] ring-surface" style={{ background: t.color }}>
                {t.avatar ? <img src={t.avatar} alt="" className="h-full w-full object-cover" /> : t.name.slice(0, 1)}
              </span>
              <p className="mt-2.5 flex flex-wrap items-center gap-2 font-display text-base font-semibold text-fg">
                {t.name}
                {t.id === myTeamId && <Badge tone="accent" size="sm">Your team</Badge>}
              </p>
              <p className="mt-1 line-clamp-2 text-sm text-muted">{t.description}</p>
              <div className="mt-3 flex items-center gap-2">
                <ToneChip color={focus.hex} icon={focus.icon} size="xs">{focus.label}</ToneChip>
                <span className="ml-auto flex -space-x-2">
                  {people.slice(0, 4).map((m) => <Avatar key={m!.id} name={m!.displayName} src={m!.avatar} size="xs" rank={m!.role} ring />)}
                  {people.length > 4 && <span className="grid h-6 w-6 place-items-center rounded-full bg-surface-3 text-[10px] font-medium text-muted ring-[3px] ring-bg">+{people.length - 4}</span>}
                </span>
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}
