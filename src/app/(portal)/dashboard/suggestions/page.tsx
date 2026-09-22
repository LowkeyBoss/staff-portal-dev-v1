"use client";

import { useMemo, useState, type FormEvent } from "react";
import { ChevronUp, Lightbulb, MoreHorizontal, Plus } from "lucide-react";
import type { Suggestion, SuggestionStatus } from "@/lib/types";
import { SUGGESTION_STATUS_META } from "@/data/community";
import { cn, formatRelative } from "@/lib/utils";
import { suggestionService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/controls";
import { Field, Input, Select as NativeSelect, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal } from "@/components/ui/modal";
import { Avatar } from "@/components/ui/avatar";
import { Dropdown, DropdownItem, DropdownLabel } from "@/components/ui/dropdown";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { SuggestionStatusBadge } from "@/components/domain/badges";
import { Can, RequirePermission } from "@/components/domain/require-permission";
import { IconText } from "@/components/ui/icon";

type Filter = "all" | "open" | SuggestionStatus;
type Sort = "votes" | "newest";
const STATUSES = Object.keys(SUGGESTION_STATUS_META) as SuggestionStatus[];
const CATEGORIES = ["Process", "Events", "Training", "Portal", "Culture", "Tooling", "Policy", "Other"];

export default function SuggestionsPage() {
  return (
    <RequirePermission permission="view:suggestions">
      <Suggestions />
    </RequirePermission>
  );
}

function Suggestions() {
  const user = useCurrentUser();
  const { can } = useAuth();
  const toast = useToast();
  const { get } = useStaffDirectory();
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("votes");
  const [composeOpen, setComposeOpen] = useState(false);
  const { data, loading, error, reload, setData } = useAsync(() => suggestionService.list(), [], { key: "suggestions" });

  const list = useMemo(() => {
    const items = (data ?? []).filter((s) => (filter === "all" ? true : filter === "open" ? !["implemented", "declined"].includes(s.status) : s.status === filter));
    return items.sort((a, b) => (sort === "votes" ? b.votes.length - a.votes.length || b.createdAt.localeCompare(a.createdAt) : b.createdAt.localeCompare(a.createdAt)));
  }, [data, filter, sort]);

  const vote = async (s: Suggestion) => {
    const voted = s.votes.includes(user.id);
    setData((d) => d?.map((x) => (x.id === s.id ? { ...x, votes: voted ? x.votes.filter((v) => v !== user.id) : [...x.votes, user.id] } : x)) ?? d);
    try {
      await suggestionService.toggleVote(s.id, user.id);
    } catch {
      toast.error("Unable to save your vote");
      reload();
    }
  };
  const setStatus = async (s: Suggestion, status: SuggestionStatus) => {
    const updated = await suggestionService.updateStatus(s.id, status);
    setData((d) => d?.map((x) => (x.id === s.id ? updated : x)) ?? d);
    toast.success("Status updated", `“${s.title}” is now ${SUGGESTION_STATUS_META[status].label}.`);
  };

  return (
    <div>
      <PageHeader eyebrow="Community" title="Staff Suggestions" description="Ideas to make the staff team work better. Upvote what resonates; leadership reviews the top suggestions every month." actions={<Can permission="create:suggestions"><Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setComposeOpen(true)}>New suggestion</Button></Can>} />

      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <FilterChips<Filter> ariaLabel="Filter suggestions" value={filter} onChange={(v) => setFilter(v)} options={[{ value: "all", label: "All", count: data?.length }, { value: "open", label: "Open" }, ...STATUSES.map((s) => ({ value: s as Filter, label: SUGGESTION_STATUS_META[s].label, icon: SUGGESTION_STATUS_META[s].icon, color: SUGGESTION_STATUS_META[s].hex }))]} />
        <SelectMenu<Sort> ariaLabel="Sort suggestions" value={sort} onChange={(v) => setSort(v)} className="w-full sm:w-44" options={[{ value: "votes", label: "Most upvoted" }, { value: "newest", label: "Newest" }]} />
      </div>

      {loading ? (
        <SkeletonList rows={6} />
      ) : error ? (
        <ErrorState onRetry={reload} />
      ) : list.length === 0 ? (
        <EmptyState icon={Lightbulb} emoji="" title="No suggestions here yet" description="Have an idea? Be the first to share it." action={can("create:suggestions") ? <Button onClick={() => setComposeOpen(true)}>New suggestion</Button> : undefined} />
      ) : (
        <ul className="stagger mx-auto max-w-4xl space-y-3">
          {list.map((s) => {
            const author = get(s.authorId);
            const voted = s.votes.includes(user.id);
            return (
              <li key={s.id} className="card-hover flex gap-4 rounded-2xl border border-border bg-surface p-4 shadow-card sm:p-5">
                <button type="button" onClick={() => void vote(s)} aria-pressed={voted} aria-label={`${voted ? "Remove upvote" : "Upvote"} (${s.votes.length} votes)`} className={cn("flex h-16 w-14 shrink-0 flex-col items-center justify-center gap-0.5 rounded-xl border text-sm font-semibold transition", voted ? "border-transparent bg-brand text-white shadow-glow" : "border-border bg-surface-2 text-muted hover:border-border-strong hover:text-fg")}>
                  <ChevronUp className="h-4 w-4" />
                  <span className="tabular-nums">{s.votes.length}</span>
                </button>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <SuggestionStatusBadge status={s.status} />
                    <span className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[11px] font-medium text-muted">{s.category}</span>
                    <span className="ml-auto text-xs text-subtle">{formatRelative(s.createdAt)}</span>
                  </div>
                  <h3 className="mt-2 text-base font-semibold text-fg">{s.title}</h3>
                  <p className="mt-1 text-sm leading-6 text-muted">{s.description}</p>
                  <div className="mt-3 flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-xs text-muted">{author && <Avatar name={author.displayName} src={author.avatar} size="xs" />}{author?.displayName ?? "Staff"}{s.authorId === user.id && <span className="text-accent">(you)</span>}</span>
                    {can("manage:suggestions") && (
                      <Dropdown trigger={() => <Button size="icon-sm" variant="ghost" aria-label="Change status"><MoreHorizontal className="h-4 w-4" /></Button>}>
                        <DropdownLabel>Set status</DropdownLabel>
                        {STATUSES.map((st) => (
                          <DropdownItem key={st} active={s.status === st} onSelect={() => void setStatus(s, st)}>
                            <IconText icon={SUGGESTION_STATUS_META[st].icon}>{SUGGESTION_STATUS_META[st].label}</IconText>
                          </DropdownItem>
                        ))}
                      </Dropdown>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ComposeSuggestion open={composeOpen} onClose={() => setComposeOpen(false)} onCreated={(s) => { setData((d) => [s, ...(d ?? [])]); setComposeOpen(false); }} />
    </div>
  );
}

function ComposeSuggestion({ open, onClose, onCreated }: { open: boolean; onClose(): void; onCreated(s: Suggestion): void }) {
  const user = useCurrentUser();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState(CATEGORIES[0]!);
  const [errors, setErrors] = useState<{ title?: string; description?: string }>({});
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (title.trim().length < 8) errs.title = "Make the title a bit more descriptive (8+ characters).";
    if (description.trim().length < 30) errs.description = "Explain the idea and why it helps (30+ characters).";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    try {
      const created = await suggestionService.create({ title: title.trim(), description: description.trim(), category, authorId: user.id });
      toast.success("Suggestion posted", "Thanks for helping the team improve.");
      setTitle(""); setDescription(""); setCategory(CATEGORIES[0]!);
      onCreated(created);
    } catch (err) {
      toast.error("Unable to post suggestion", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="New suggestion" description="Visible to the whole staff team." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button type="submit" form="compose-suggestion" loading={busy}>Post suggestion</Button></>}>
      <form id="compose-suggestion" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Title" htmlFor="sg-title" required error={errors.title}><Input id="sg-title" value={title} onChange={(e) => setTitle(e.target.value)} invalid={!!errors.title} placeholder="e.g. Weekly mod-log digest in #staff-announcements" /></Field>
        <Field label="Category" htmlFor="sg-cat"><SelectMenu ariaLabel="Category" value={category} onChange={setCategory} options={CATEGORIES.map((c) => ({ value: c, label: c }))} /></Field>
        <Field label="Description" htmlFor="sg-desc" required error={errors.description}><Textarea id="sg-desc" rows={5} value={description} onChange={(e) => setDescription(e.target.value)} invalid={!!errors.description} placeholder="What's the idea, who does it help, and what would it take?" /></Field>
      </form>
    </Modal>
  );
}
