"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, Check, Crown, Network, Plus, Users } from "lucide-react";
import type { Team } from "@/lib/types";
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
import { Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/avatar";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { RoleBadge, ToneChip } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

const teamColor = (t: Team) => t.color ?? "#a78bfa";
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

const COLORS = ["#a78bfa", "#60a5fa", "#34d399", "#f472b6", "#fbbf24", "#22d3ee", "#fb7185", "#818cf8"];

export default function TeamManagerPage() {
  return (
    <RequirePermission permission="manage:teams">
      <ToolPage title="Team Manager" description="Create teams, assign a lead, move members between teams and archive teams that are no longer active. Only the Owner can do this." icon={Network}>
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
  const { data, loading, error, reload, setData } = useAsync(() => teamService.list(true), [], { key: "teams:manage" });

  const teams = useMemo(() => data ?? [], [data]);
  const assigned = useMemo(() => new Set(teams.flatMap((t) => (t.mentorId ? [...t.memberIds, t.mentorId] : [...t.memberIds]))), [teams]);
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
              <div className="relative h-16 overflow-hidden" style={{ background: `linear-gradient(135deg, ${teamColor(t)}, color-mix(in oklab, ${teamColor(t)} 35%, #0b0a12))` }} />
              <div className="relative z-10 px-5 pb-5">
                <div className="relative z-10 -mt-7 flex items-end justify-between gap-3">
                  <span className="relative z-10 grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl text-xl font-bold text-white ring-[3px] ring-surface" style={{ background: teamColor(t) }}>
                    {t.name.slice(0, 1)}
                  </span>
                  <span className="flex flex-wrap items-center justify-end gap-1.5 pb-1">
                    {t.archived && <Badge tone="neutral" size="sm">Archived</Badge>}
                    <ToneChip color={teamColor(t)} size="xs">#{t.slug}</ToneChip>
                  </span>
                </div>
                <div className="mt-3 min-w-0">
                  <p className="font-display text-lg font-semibold text-fg">{t.name}</p>
                  <p className="mt-0.5 line-clamp-2 text-sm text-muted">{t.description || "No description"}</p>
                </div>

                <div className="mt-4 space-y-3">
                  <div>
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-subtle">Team lead</p>
                    <div className="flex flex-wrap gap-1.5">
                      {!t.mentorId && <span className="text-xs text-muted">No lead assigned</span>}
                      {t.mentorId && (() => {
                        const m = get(t.mentorId);
                        return m ? (
                          <span key={t.mentorId} className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface-2 py-1 pl-1 pr-2.5 text-xs">
                            <Avatar name={m.displayName} src={m.avatar} size="xs" rank={m.role} />
                            <span className="font-medium text-fg">{m.displayName}</span>
                            <Crown className="h-3 w-3 text-amber-400" />
                          </span>
                        ) : null;
                      })()}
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
                  {!t.archived && (
                    <Button size="xs" variant="ghost" leftIcon={<Archive className="h-3.5 w-3.5" />} onClick={async () => { try { await teamService.archive(t.id, me.id); reload(); toast.success("Team archived", "It's hidden from the Teams page. This can't be undone."); } catch (e) { toast.error("Unable to archive", e instanceof Error ? e.message : undefined); } }}>Archive</Button>
                  )}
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
    </div>
  );
}

function TeamEditor({ open, team, onClose, onSaved }: { open: boolean; team: Team | null; onClose(): void; onSaved(t: Team): void }) {
  const me = useCurrentUser();
  const toast = useToast();
  const { staff } = useStaffDirectory();
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [description, setDescription] = useState("");
  const [color, setColor] = useState<string | null>(COLORS[0]!);
  const [mentorId, setMentorId] = useState<string | null>(null);
  const [memberIds, setMemberIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Opening a different team intentionally initializes the editor fields.
    setName(team?.name ?? "");
    setSlug(team?.slug ?? "");
    setSlugTouched(!!team);
    setDescription(team?.description ?? "");
    setColor(team?.color ?? COLORS[0]!);
    setMentorId(team?.mentorId ?? null);
    setMemberIds(team?.memberIds ?? []);
  }, [open, team]);

  const mentorCandidates = staff.filter((s) => roleRank(s.role) >= roleRank("senior_mod"));
  const memberCandidates = staff.filter((s) => roleRank(s.role) < roleRank("admin") && s.id !== mentorId);
  const effectiveSlug = slugTouched ? slugify(slug) : slugify(name);

  const save = async () => {
    if (name.trim().length < 3) return toast.error("Name the team", "At least 3 characters.");
    if (!team && effectiveSlug.length < 2) return toast.error("Give the team a slug", "Lowercase letters, numbers and dashes.");
    setBusy(true);
    try {
      let saved: Team;
      if (team) {
        saved = await teamService.update(team.id, { name: name.trim(), description: description.trim(), color, mentorId }, me.id);
        saved = await teamService.setMembers(team.id, memberIds, me.id);
      } else {
        saved = await teamService.create({ name: name.trim(), slug: effectiveSlug, description: description.trim() || undefined, color, mentorId }, me.id);
        saved = await teamService.setMembers(saved.id, memberIds, me.id);
      }
      onSaved(saved);
    } catch (e) {
      toast.error("Unable to save team", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (list: string[], set: (v: string[]) => void, id: string) => set(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const toggleLead = (id: string) => setMentorId((cur) => (cur === id ? null : id));

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={team ? `Manage ${team.name}` : "Create a team"}
      description="The team lead runs the Mentorship console for this team. A member belongs to one team at a time; adding someone here transfers them automatically."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>{team ? "Save changes" : "Create team"}</Button></>}
    >
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,340px)]">
        {/* Left: identity */}
        <div className="space-y-5">
          <div className="relative h-24 overflow-hidden rounded-2xl" style={{ background: `linear-gradient(135deg, ${color ?? "#a78bfa"}, color-mix(in oklab, ${color ?? "#a78bfa"} 35%, #0b0a12))` }} aria-hidden />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Team name" htmlFor="tm-name" required><Input id="tm-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Aurora Team" /></Field>
            <Field label="Slug" htmlFor="tm-slug" required hint="Used in URLs. Lowercase, unique."><Input id="tm-slug" value={slugTouched ? slug : effectiveSlug} onChange={(e) => { setSlugTouched(true); setSlug(e.target.value); }} placeholder="aurora" disabled={!!team} /></Field>
          </div>
          <Field label="Description" htmlFor="tm-desc"><Textarea id="tm-desc" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What does this team focus on?" /></Field>
          <Field label="Team colour" hint="Used across cards and the roster. Stored on the team — the rest of the portal derives from it.">
            <div className="flex flex-wrap gap-2 pt-1">
              {COLORS.map((c) => (
                <button key={c} type="button" aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(color === c ? null : c)} className={cn("h-9 w-9 rounded-xl ring-2 transition hover:scale-105", color === c ? "ring-accent" : "ring-transparent hover:ring-border-strong")} style={{ background: c }} />
              ))}
              <button type="button" aria-label="No colour" aria-pressed={color === null} onClick={() => setColor(null)} className={cn("h-9 w-9 rounded-xl border border-dashed text-[10px] font-semibold uppercase text-muted transition hover:text-fg", color === null ? "border-accent text-accent" : "border-border")}>None</button>
            </div>
          </Field>
        </div>

        {/* Right: people */}
        <div className="space-y-4 lg:border-l lg:border-border lg:pl-6">
          <PeoplePicker
            title="Team lead"
            hint="Senior Moderator and above. The lead gains the Mentorship console for this team. Pick one — picking another replaces them."
            icon={Crown}
            options={mentorCandidates}
            selected={mentorId ? [mentorId] : []}
            onToggle={toggleLead}
            single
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

/** Compact, scrollable select used for the team lead (single) and members (multi). */
function PeoplePicker({ title, hint, icon: Icon, options, selected, onToggle, single = false }: { title: string; hint: string; icon: typeof Users; options: ReturnType<typeof useStaffDirectory>["staff"]; selected: string[]; onToggle(id: string): void; single?: boolean }) {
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
