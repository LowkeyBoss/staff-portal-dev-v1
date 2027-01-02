"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import {
  ArrowLeft, ChevronDown, ClipboardList, Crown, GraduationCap, Lock, MessageSquarePlus, Network, PlayCircle,
  RotateCcw, Send, Pin, Sparkles, Users,
} from "lucide-react";
import type { Team, TrainingProgressRecord, TrainingTrack } from "@/lib/types";
import { ROLE_META, compareStaff } from "@/lib/permissions";
import { meetsRankRequirement, requirementLabel, trackAccentVars } from "@/lib/training";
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
import { Input, Textarea } from "@/components/ui/form";
import { Avatar } from "@/components/ui/avatar";
import { ProgressBar } from "@/components/ui/progress";
import { EmptyState, ErrorState, SkeletonCard, SkeletonGrid } from "@/components/ui/feedback";
import { MetaIcon } from "@/components/ui/icon";
import { RoleBadge, ToneChip } from "@/components/domain/badges";
import { StaffCard } from "@/components/domain/staff-card";
import { RequirePermission } from "@/components/domain/require-permission";

const teamColor = (t: Team) => t.color ?? "#a78bfa";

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

  const myTeam = useMemo(() => data?.teams.find((t) => t.memberIds.includes(me.id) || t.mentorId === me.id) ?? null, [data, me.id]);
  const active = useMemo(() => data?.teams.find((t) => t.id === (viewing ?? myTeam?.id)) ?? null, [data, viewing, myTeam]);
  const isOtherTeam = !!active && active.id !== myTeam?.id;
  const isMentorHere = !!active && active.mentorId === me.id;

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

          <TeamBanner team={active} isMine={!isOtherTeam} memberCount={active.memberIds.length + (active.mentorId ? 1 : 0)} />

          <Tabs<Tab>
            variant="pills"
            className="w-fit"
            ariaLabel="Team sections"
            value={tab}
            onChange={(v) => setTab(v)}
            items={[
              { value: "overview", label: "Overview" },
              ...(!isOtherTeam ? [{ value: "training" as const, label: "My training", icon: GraduationCap }] : []),
              { value: "roster", label: "Roster", count: active.memberIds.length + (active.mentorId ? 1 : 0) },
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
  const color = teamColor(team);
  return (
    <Card padding="none" className="overflow-hidden">
      {/* The backend stores no banner image for teams — a colour treatment derived from the team colour. */}
      <div className="relative h-32 sm:h-36" style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 35%, #0b0a12))` }} aria-hidden />
      <div className="px-5 pb-5 sm:px-7 sm:pb-6">
        <div className="relative z-10 -mt-10 flex flex-wrap items-end justify-between gap-4 sm:-mt-12">
          <div className="flex items-end gap-4">
            <span className="relative z-10 grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-3xl text-2xl font-bold text-white ring-[3px] ring-bg" style={{ background: color }}>
              {team.name.slice(0, 1)}
            </span>
            <div className="pb-1">
              <h2 className="font-display text-2xl font-semibold tracking-tight text-fg sm:text-3xl">{team.name}</h2>
              <p className="mt-0.5 max-w-xl text-sm text-muted">{team.description || "No description yet."}</p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 pb-1">
            {isMine && <Badge tone="accent">Your team</Badge>}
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
  const { can } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [title, setTitle] = useState("");
  const [bulletin, setBulletin] = useState("");
  const [pinned, setPinned] = useState(false);
  const [posting, setPosting] = useState(false);
  // Mentorship role AND the explicit bulletin permission — both required
  // (the service enforces team:post_bulletin the same way).
  const canPostBulletins = isMentorHere && can("team:post_bulletin");
  const lead = team.mentorId ? get(team.mentorId) : null;

  const members = team.memberIds.map(get).filter(Boolean).sort((a, b) => compareStaff(a!, b!));

  const post = async () => {
    if (title.trim().length < 3) return;
    setPosting(true);
    try {
      onUpdated(await teamService.postBulletin(team.id, { title: title.trim(), body: bulletin.trim(), pinned }, me.id));
      setBulletin("");
      setTitle("");
      setPinned(false);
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
          <CardHeader title="Team hierarchy" description="The team lead sets direction; members are ordered by rank, then by staff ID." icon={Users} />
          <div className="space-y-4">
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle"><Crown className="h-3 w-3 text-amber-400" />Team lead</p>
              <div className="space-y-2">
                {!lead && <p className="text-sm text-muted">No lead assigned yet.</p>}
                {lead && (
                  <Link href={`/dashboard/directory/${lead.id}`} className="rank-card flex items-center gap-3 rounded-2xl border border-border bg-surface-2/50 p-3" style={{ "--rank": ROLE_META[lead.role].hex, "--rank-2": ROLE_META[lead.role].hex2 } as React.CSSProperties}>
                    <Avatar name={lead.displayName} src={lead.avatar} size="md" rank={lead.role} status={lead.status} />
                    <span className="min-w-0 flex-1">
                      <span className="flex flex-wrap items-center gap-2"><span className="truncate font-semibold text-fg">{lead.displayName}</span><ToneChip color="#fbbf24" size="xs">Lead</ToneChip></span>
                      <span className="block truncate text-xs text-muted">{lead.modId} · {lead.timezone.split("/").pop()?.replace(/_/g, " ")}</span>
                    </span>
                    <RoleBadge role={lead.role} size="xs" short />
                  </Link>
                )}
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

      </div>

      <Card className="h-fit">
        <CardHeader title="Bulletin board" description={canPostBulletins ? "Post updates for your team." : "Updates from your mentors."} icon={MessageSquarePlus} />
        {canPostBulletins && (
          <div className="mb-4 space-y-2">
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Bulletin title" aria-label="Bulletin title" maxLength={160} />
            <Textarea rows={3} value={bulletin} onChange={(e) => setBulletin(e.target.value)} placeholder="Share an update, a reminder or a win…" aria-label="New bulletin" />
            <div className="flex items-center justify-between gap-2">
              <button type="button" onClick={() => setPinned((v) => !v)} aria-pressed={pinned} className={cn("inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition", pinned ? "border-accent/50 bg-accent/10 text-accent" : "border-border text-muted hover:text-fg")}><Pin className="h-3.5 w-3.5" />{pinned ? "Pinned" : "Pin to top"}</button>
              <Button size="sm" loading={posting} leftIcon={<Send className="h-3.5 w-3.5" />} onClick={() => void post()} disabled={title.trim().length < 3}>Post to board</Button>
            </div>
          </div>
        )}
        {team.bulletins.length === 0 ? (
          <EmptyState compact icon={MessageSquarePlus} title="Board is empty" description={canPostBulletins ? "Post the first update for your team." : "Your mentors haven't posted yet."} />
        ) : (
          <ul className="space-y-2.5">
            {team.bulletins.map((b) => {
              const author = get(b.authorId);
              return (
                <li key={b.id} className="rounded-2xl border border-border bg-surface-2/50 p-3.5">
                  <div className="flex flex-wrap items-center gap-2">
                    {b.pinned && <Badge tone="accent" size="sm">Pinned</Badge>}
                    <p className="text-sm font-semibold text-fg">{b.title}</p>
                  </div>
                  {b.body && <p className="mt-1.5 text-sm leading-6 text-muted">{b.body}</p>}
                  <p className="mt-2 flex items-center gap-1.5 text-xs text-subtle">
                    {author && <Avatar name={author.displayName} src={author.avatar} size="xs" rank={author.role} />}
                    {author?.displayName ?? "Team lead"} · {formatRelative(b.createdAt)}
                  </p>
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
  const trackUnlocked = (t: TrainingTrack) => meetsRankRequirement(t, me.role) || t.modules.some((m) => recFor(m.id)?.assignedBy);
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
        <StatCard label="Your team lead" value={team.mentorId ? get(team.mentorId)?.displayName.split(" ")[0] ?? "—" : "—"} icon={Crown} tone="pink" hint="Assigns your training" />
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
          const accentVars = trackAccentVars(track);
          return (
            <Card key={track.id} padding="none" className={cn("overflow-hidden", !unlocked && "opacity-70")}>
              <button type="button" onClick={() => setOpenTrack(open ? "" : track.id)} aria-expanded={open} className="flex w-full items-center gap-4 p-5 text-left transition hover:bg-surface-2/50">
                <span className="rank-gradient rank-glow grid h-14 w-14 shrink-0 place-items-center rounded-2xl text-white" style={accentVars as React.CSSProperties} aria-hidden>
                  <MetaIcon name={track.icon} className="h-6 w-6" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-lg font-semibold text-fg">{track.title}</span>
                    {!unlocked && <Badge tone="neutral" size="sm"><Lock className="h-3 w-3" />Available to {requirementLabel(track)}</Badge>}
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
  const rosterIds = [...new Set([...(team.mentorId ? [team.mentorId] : []), ...team.memberIds])];
  const everyone = rosterIds.map(get).filter(Boolean).sort((a, b) => compareStaff(a!, b!));
  // Same card layout as the directory, with team context chips.
  return (
    <div className="stagger grid gap-4 md:grid-cols-2 2xl:grid-cols-3">
      {everyone.map((m) => (
        <StaffCard
          key={m!.id}
          staff={m!}
          isSelf={m!.id === me.id}
          showScore={can("view:team_standings") || m!.id === me.id}
          chips={
            <>
              {team.mentorId === m!.id && <ToneChip color="#fbbf24" size="sm">Lead</ToneChip>}
              {m!.id === me.id && <Badge tone="accent" size="sm">You</Badge>}
            </>
          }
        />
      ))}
    </div>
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
        const color = teamColor(t);
        const people = [...new Set([...(t.mentorId ? [t.mentorId] : []), ...t.memberIds])].map(get).filter(Boolean);
        return (
          <button key={t.id} type="button" onClick={() => onOpen(t.id)} className="card-hover overflow-hidden rounded-2xl border border-border bg-surface text-left shadow-card">
            <div className="relative h-24 overflow-hidden" style={{ background: `linear-gradient(135deg, ${color}, color-mix(in oklab, ${color} 35%, #0b0a12))` }} />
            <div className="relative z-10 -mt-6 px-5 pb-5">
              <span className="relative z-10 grid h-12 w-12 place-items-center overflow-hidden rounded-2xl text-lg font-bold text-white ring-[3px] ring-surface" style={{ background: color }}>
                {t.name.slice(0, 1)}
              </span>
              <p className="mt-2.5 flex flex-wrap items-center gap-2 font-display text-base font-semibold text-fg">
                {t.name}
                {t.id === myTeamId && <Badge tone="accent" size="sm">Your team</Badge>}
              </p>
              <p className="mt-1 line-clamp-2 text-sm text-muted">{t.description}</p>
              <div className="mt-3 flex items-center gap-2">
                <ToneChip color={color} size="xs">#{t.slug}</ToneChip>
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
