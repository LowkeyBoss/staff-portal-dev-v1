"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, ArchiveRestore, Check, Crown, Network, Plus, Trash2, Users } from "lucide-react";
import type { Team, TeamFocus } from "@/lib/types";
import { compareStaff, ROLE_META, roleRank } from "@/lib/permissions";
import { cn, formatDate } from "@/lib/utils";
import { teamService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { ConfirmDialog, Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { ImageField } from "@/components/domain/image-field";
import { RoleBadge, ToneChip } from "@/components/domain/badges";
import { TEAM_FOCUS_META, TEAM_FOCUS_ORDER } from "@/config/team-focus";
import { BannerEditor } from "@/components/domain/banner-editor";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";
import { CoverImage } from "@/components/ui/media";

const COLORS = ["#a78bfa", "#60a5fa", "#34d399", "#f472b6", "#fbbf24", "#22d3ee", "#fb7185", "#818cf8"];

export default function TeamManagerPage() {
  return (
    <RequirePermission permission="manage:teams">
      <ToolPage title="Team Manager" description="Create teams, assign mentors, move members between teams and archive teams that are no longer active. Only the Owner can do this." icon={Network}>
        <TeamManager />
      </ToolPage>
    </RequirePermission>
  );
}

function TeamManager() {
  const me = useCurrentUser();
  const toast = useToast();
  const { staff, get } = useStaffDirectory();
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<Team | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<Team | null>(null);
  const { data, loading, error, reload, setData } = useAsync(() => teamService.list(true), [], { key: "teams:manage" });

  const teams = useMemo(() => data ?? [], [data]);
  const assigned = useMemo(() => new Set(teams.flatMap((t) => [...t.memberIds, ...t.mentorIds])), [teams]);
  const unassigned = staff.filter((s) => !assigned.has(s.id) && s.account.status !== "terminated");

  const patch = (t: Team) => setData((d) => d?.map((x) => (x.id === t.id ? t : x)) ?? d);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">{teams.filter((t) => !t.archived).length} active · {teams.filter((t) => t.archived).length} archived · {unassigned.length} unassigned staff</p>
        <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setCreateOpen(true)}>Create team</Button>
      </div>

      {loading ? <SkeletonList rows={4} /> : error ? <ErrorState onRetry={reload} /> : teams.length === 0 ? (
        <EmptyState icon={Network} title="No teams yet" description="Create your first mini-team and assign a mentor to lead it." action={<Button onClick={() => setCreateOpen(true)}>Create team</Button>} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {teams.map((t) => (
            <Card key={t.id} className={cn("card-hover", t.archived && "opacity-70")} padding="none">
              <div className="relative h-20 overflow-hidden" style={{ background: `linear-gradient(135deg, ${t.color}, color-mix(in oklab, ${t.color} 35%, #0b0a12))` }}>
                {t.banner && <CoverImage src={t.banner} position={`50% ${t.bannerPosition ?? 50}%`} className="absolute inset-0" />}
                <div className="absolute inset-0 bg-gradient-to-t from-surface via-surface/25 to-transparent" />
              </div>
              <div className="relative z-10 px-5 pb-5">
                <div className="relative z-10 -mt-7 flex items-end justify-between gap-3">
                  <span className="relative z-10 grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl text-xl font-bold text-white ring-[3px] ring-surface" style={{ background: t.color }}>
                    {t.avatar ? <CoverImage src={t.avatar} /> : t.name.slice(0, 1)}
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-1.5 pb-1">
                    {t.archived && <Badge tone="neutral" size="sm">Archived</Badge>}
                    <ToneChip color={(TEAM_FOCUS_META[t.focus] ?? TEAM_FOCUS_META.training).hex} icon={(TEAM_FOCUS_META[t.focus] ?? TEAM_FOCUS_META.training).icon} size="xs">{(TEAM_FOCUS_META[t.focus] ?? TEAM_FOCUS_META.training).label}</ToneChip>
                  </span>
                </div>
                <div className="mt-3 min-w-0">
                  <p className="font-display text-lg font-semibold text-fg">{t.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">{t.description || "No description"}</p>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">Mentors</p>
                    <div className="flex flex-wrap gap-1.5">
                      {t.mentorIds.length === 0 && <span className="text-xs text-muted">No mentor assigned</span>}
                      {t.mentorIds.map((id) => {
                        const m = get(id);
                        return m ? (
                          <span key={id} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-1 pl-1 pr-2.5 text-xs">
                            <Avatar name={m.displayName} src={m.avatar} size="xs" rank={m.role} />
                            <span className="font-medium text-fg">{m.displayName}</span>
                            <Crown className="h-3 w-3 text-amber-400" />
                          </span>
                        ) : null;
                      })}
                    </div>
                  </div>
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">Members ({t.memberIds.length})</p>
                    <div className="flex flex-wrap gap-1.5">
                      {t.memberIds.length === 0 && <span className="text-xs text-muted">No members yet</span>}
                      {t.memberIds.map((id) => {
                        const m = get(id);
                        return m ? <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-surface-2 py-1 pl-1 pr-2.5 text-xs"><Avatar name={m.displayName} src={m.avatar} size="xs" rank={m.role} /><span className="text-fg">{m.displayName}</span></span> : null;
                      })}
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                  <Button size="xs" variant="secondary" onClick={() => setEditing(t)}>Manage</Button>
                  <Button size="xs" variant="ghost" leftIcon={t.archived ? <ArchiveRestore className="h-3.5 w-3.5" /> : <Archive className="h-3.5 w-3.5" />} onClick={async () => { patch(await teamService.setArchived(t.id, !t.archived, me.id)); toast.success(t.archived ? "Team restored" : "Team archived", t.archived ? undefined : "It's hidden from the Teams page."); }}>{t.archived ? "Restore" : "Archive"}</Button>
                  <Button size="xs" variant="ghost" className="ml-auto text-danger hover:bg-danger/10" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setConfirmDelete(t)}>Delete</Button>
                  <span className="w-full text-[11px] text-subtle">Created {formatDate(t.createdAt, "medium")}</span>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      {unassigned.length > 0 && (
        <Card>
          <CardHeader title="Unassigned staff" description="These members can't see a team on the Teams page yet." icon={Users} />
          <div className="flex flex-wrap gap-2">
            {unassigned.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-2 rounded-full border border-border bg-surface-2 py-1 pl-1 pr-3 text-xs">
                <Avatar name={s.displayName} src={s.avatar} size="xs" rank={s.role} />
                <span className="font-medium text-fg">{s.displayName}</span>
                <RoleBadge role={s.role} size="xs" short />
              </span>
            ))}
          </div>
        </Card>
      )}

      <TeamEditor open={createOpen} team={null} onClose={() => setCreateOpen(false)} onSaved={(t) => { setData((d) => [...(d ?? []), t]); setCreateOpen(false); toast.success(`${t.name} created`); }} />
      <TeamEditor open={!!editing} team={editing} onClose={() => setEditing(null)} onSaved={(t) => { patch(t); setEditing(null); toast.success(`${t.name} updated`); }} />
      <ConfirmDialog open={!!confirmDelete} onClose={() => setConfirmDelete(null)} tone="danger" confirmLabel="Delete team" title={`Delete ${confirmDelete?.name}?`} description="Members are unassigned and the team disappears from the Teams page. Consider archiving instead; that keeps the record." onConfirm={async () => { if (!confirmDelete) return; await teamService.remove(confirmDelete.id, me.id); setData((d) => d?.filter((x) => x.id !== confirmDelete.id) ?? d); setConfirmDelete(null); toast.success("Team deleted"); }} />
    </div>
  );
}

function TeamEditor({ open, team, onClose, onSaved }: { open: boolean; team: Team | null; onClose(): void; onSaved(t: Team): void }) {
  const me = useCurrentUser();
  const toast = useToast();
  const { staff } = useStaffDirectory();
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [color, setColor] = useState(COLORS[0]!);
  const [focus, setFocus] = useState<TeamFocus>("training");
  const [avatar, setAvatar] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);
  const [bannerPosition, setBannerPosition] = useState(50);
  const [mentorIds, setMentorIds] = useState<string[]>([]);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Opening a different team intentionally initializes the editor fields.
    setName(team?.name ?? "");
    setDescription(team?.description ?? "");
    setColor(team?.color ?? COLORS[0]!);
    setFocus(team?.focus ?? "training");
    setAvatar(team?.avatar ?? null);
    setBanner(team?.banner ?? null);
    setBannerPosition(team?.bannerPosition ?? 50);
    setMentorIds(team?.mentorIds ?? []);
    setMemberIds(team?.memberIds ?? []);
  }, [open, team]);

  const mentorCandidates = staff.filter((s) => roleRank(s.role) >= roleRank("senior_mod"));
  const memberCandidates = staff.filter((s) => roleRank(s.role) < roleRank("admin") && !mentorIds.includes(s.id));

  const save = async () => {
    if (name.trim().length < 3) return toast.error("Name the team", "At least 3 characters.");
    setBusy(true);
    try {
      let saved: Team;
      if (team) {
        saved = await teamService.update(team.id, { name: name.trim(), description: description.trim(), focus, color, avatar, banner, bannerPosition }, me.id);
        saved = await teamService.setMentors(team.id, mentorIds, me.id);
        saved = await teamService.setMembers(team.id, memberIds, me.id);
      } else {
        saved = await teamService.create({ name: name.trim(), description: description.trim(), focus, color, avatar, banner, bannerPosition, mentorIds, memberIds }, me.id);
      }
      onSaved(saved);
    } catch (e) {
      toast.error("Unable to save team", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={team ? `Manage ${team.name}` : "Create a team"}
      description="Mentors lead the team and unlock the Mentorship console. A member belongs to one team at a time; adding someone here transfers them automatically."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>{team ? "Save changes" : "Create team"}</Button></>}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        {/* Left: identity */}
        <div className="space-y-5">
          <BannerEditor value={banner} position={bannerPosition} onChange={setBanner} onPositionChange={setBannerPosition} color={color} overlayName={name || "Team"} overlayAvatar={avatar} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team name" htmlFor="tm-name" required><Input id="tm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aurora Team" /></Field>
            <Field label="Focus" htmlFor="tm-focus" hint="Every team also trains its members.">
              <SelectMenu<TeamFocus> ariaLabel="Team focus" value={focus} onChange={setFocus} options={TEAM_FOCUS_ORDER.map((f) => ({ value: f, label: TEAM_FOCUS_META[f].label, icon: TEAM_FOCUS_META[f].icon, color: TEAM_FOCUS_META[f].hex, description: TEAM_FOCUS_META[f].description }))} />
            </Field>
          </div>
          <Field label="Description" htmlFor="tm-desc"><Textarea id="tm-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does this team focus on?" /></Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <ImageField label="Team profile picture" value={avatar} onChange={setAvatar} folder="teams" rounded="rounded-2xl" />
            <Field label="Team colour" hint="Used across cards, banners and the roster.">
              <div className="flex flex-wrap gap-2 pt-1">
                {COLORS.map((c) => (
                  <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} className={cn("h-9 w-9 rounded-xl ring-2 transition hover:scale-105", color === c ? "ring-accent" : "ring-transparent hover:ring-border-strong")} style={{ background: c }} />
                ))}
              </div>
            </Field>
          </div>
        </div>

        {/* Right: people */}
        <div className="space-y-4 lg:border-l lg:border-border lg:pl-6">
          <PeoplePicker
            title="Mentors"
            hint="Senior Moderator and above. Mentors gain the Mentorship console for this team."
            icon={Crown}
            options={mentorCandidates}
            selected={mentorIds}
            onToggle={(id) => toggle(mentorIds, setMentorIds, id)}
          />
          <PeoplePicker
            title="Members"
            hint="Moderators and Junior Moderators mentored by this team."
            icon={Users}
            options={memberCandidates}
            selected={memberIds}
            onToggle={(id) => toggle(memberIds, setMemberIds, id)}
          />
        </div>
      </div>
    </Modal>
  );
}

/** Compact, scrollable multi-select used for mentors and members. */
function PeoplePicker({ title, hint, icon: Icon, options, selected, onToggle }: { title: string; hint: string; icon: typeof Users; options: ReturnType<typeof useStaffDirectory>["staff"]; selected: string[]; onToggle(id: string): void }) {
  const [filter, setFilter] = useState("");
  const q = filter.trim().toLowerCase();
  const list = options.filter((s) => !q || `${s.displayName} ${s.username} ${s.modId}`.toLowerCase().includes(q)).sort(compareStaff);
  return (
    <div className="rounded-2xl border border-border bg-surface-2/40 p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="grid h-7 w-7 place-items-center rounded-lg bg-accent/12 text-accent"><Icon className="h-3.5 w-3.5" /></span>
        <p className="text-sm font-semibold text-fg">{title}</p>
        <span className="ml-auto rounded-md bg-surface-3 px-1.5 py-0.5 text-[11px] font-semibold text-muted">{selected.length}</span>
      </div>
      <p className="mb-2 text-[11px] leading-4 text-subtle">{hint}</p>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter…" aria-label={`Filter ${title}`} className="mb-2 h-8 w-full rounded-lg border border-border bg-surface px-2.5 text-[13px] text-fg placeholder:text-subtle focus:border-accent/60 focus:outline-none" />
      <div className="max-h-52 space-y-1 overflow-y-auto no-scrollbar pr-0.5">
        {list.length === 0 && <p className="px-1 py-3 text-xs text-muted">No matches.</p>}
        {list.map((s) => {
          const on = selected.includes(s.id);
          return (
            <label key={s.id} className={cn("flex cursor-pointer items-center gap-2.5 rounded-xl border p-2 text-sm transition", on ? "border-accent/50 bg-accent/8" : "border-transparent hover:bg-surface-2")}>
              <input type="checkbox" className="sr-only" checked={on} onChange={() => onToggle(s.id)} />
              <span className={cn("grid h-4 w-4 shrink-0 place-items-center rounded-md border transition", on ? "border-transparent bg-brand text-white" : "border-border-strong")}>{on && <Check className="h-3 w-3" />}</span>
              <Avatar name={s.displayName} src={s.avatar} size="xs" rank={s.role} />
              <span className="min-w-0 flex-1 truncate text-fg">{s.displayName}</span>
              <span className="shrink-0 text-[11px] text-subtle">{s.modId}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}
