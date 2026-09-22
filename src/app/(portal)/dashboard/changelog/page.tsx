"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Archive, BookOpen, ChevronDown, History, MinusCircle, Pencil, Plus, PlusCircle, RefreshCw, ShieldCheck, Sparkles, Trash2, Wrench } from "lucide-react";
import type { ChangelogCategory, ChangelogEntry } from "@/lib/types";
import { DASHBOARD_VERSION } from "@/config/app.config";
import { changelogService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { cn } from "@/lib/utils";
import { RequirePermission } from "@/components/domain/require-permission";

/**
 * The one historical fact set that is actually known. Recorded verbatim here
 * instead of reconstructed: exact V1 release details were not carried over,
 * so nothing is invented for them.
 */
const V2_INITIAL: ChangelogEntry = {
  id: "builtin-v2-0-0",
  version: "2.0.0",
  title: "Dashboard Launched",
  summary: "The Pride Haven staff portal moves to its new V2 dashboard, built around a persistent shell, the centralized permissions manager and a refreshed design system.",
  sections: [
    { category: "added", items: [
      "New V2 dashboard for the Pride Haven staff team, with a refreshed, persistent shell.",
      "Built-in versioning guide on this page.",
    ] },
    { category: "changed", items: [
      "V2 replaces the original dashboard, which was created in February 2026 and remained active until June 2026. Precise per-release changes from that period are unknown and are intentionally not listed.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/**
 * Improvement pass shipped on top of the V2 launch. Only user-facing changes
 * that are actually complete are listed; implementation and security internals
 * deliberately stay out of the public changelog.
 */
const V2_1: ChangelogEntry = {
  id: "builtin-v2-1-0",
  version: "2.1.0",
  title: "Profile Media, Time Zones & Session Administration",
  summary: "An improvement pass across account media, the time zone picker, image rendering, the sidebar and the Tools area.",
  sections: [
    { category: "added", items: [
      "Profile picture and banner can now be edited by clicking the image itself — hover or focus either one to open a single editor that handles uploads, image URLs, live preview and removal.",
      "Images can be dragged straight onto your profile picture or banner to start editing.",
      "Tools › Sessions & Tokens is now an administrative session manager: review the active sessions of every account you're permitted to administer, see device, sign-in time, last activity, expiry and token status, revoke an individual session or every session on an account, and rotate an account's token version.",
    ] },
    { category: "changed", items: [
      "The time zone selector now lists friendly place names with the current local time in each zone, following your 12 or 24-hour preference, and disambiguates places that share a name.",
      "The time zone list's Filter box is now a Search box that actually searches place names, regions and countries.",
      "Images across the portal — avatars, banners, team art, content images and dashboard backgrounds — now render through a shared system that keeps each image's proportions correct for the shape it's displayed in, with no stretching or unexpected cropping.",
      "The sidebar header and every sidebar icon now share one alignment grid, so the logo, navigation, collapse control and footer controls line up in both the expanded and collapsed states.",
    ] },
    { category: "removed", items: [
      "The separate Change, Use URL and Remove buttons under Account › Profile — every one of those actions now lives in the image editor you get by clicking the picture or banner.",
    ] },
    { category: "fixed", items: [
      "Actions that were visible without the matching permission — creating suggestions and requests, and data exports — are now shown only to members who hold the relevant permission.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/** Built-in entries, newest first. The first is the current release. */
const BUILT_IN: ChangelogEntry[] = [V2_1, V2_INITIAL];

const CATEGORY_META: Record<ChangelogCategory, { label: string; tone: BadgeTone; icon: typeof PlusCircle }> = {
  added: { label: "Added", tone: "success", icon: PlusCircle },
  changed: { label: "Changed", tone: "info", icon: RefreshCw },
  fixed: { label: "Fixed", tone: "accent", icon: Wrench },
  removed: { label: "Removed", tone: "warning", icon: MinusCircle },
  security: { label: "Security", tone: "danger", icon: ShieldCheck },
  deprecated: { label: "Deprecated", tone: "neutral", icon: Archive },
};

const CATEGORIES = Object.keys(CATEGORY_META) as ChangelogCategory[];

function changeCount(entry: ChangelogEntry): number {
  return entry.sections.reduce((n, s) => n + s.items.length, 0);
}

/**
 * Portal changelogs (Phase 4I). Readable by every authenticated member.
 * Versions expand and collapse; management (drafts, publishing, removal) is
 * limited to manage:changelog holders via the server.
 *
 * History policy: entries exist only when someone actually writes one. Gaps in
 * the record are visible as gaps; nothing is back-filled or invented.
 */
export default function ChangelogPage() {
  // Matches the permission the navigation entry is registered under, so a
  // direct URL cannot reach a page the sidebar would hide.
  return (
    <RequirePermission permission="view:dashboard">
      <ChangelogView />
    </RequirePermission>
  );
}

function ChangelogView() {
  const { can } = useAuth();
  const manage = can("manage:changelog");
  const [entries, setEntries] = useState<ChangelogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set([BUILT_IN[0]!.id]));
  const [editor, setEditor] = useState<ChangelogEntry | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChangelogEntry | null>(null);
  const toast = useToast();

  const reload = useCallback(() => {
    changelogService.list()
      .then((rows) => {
        setEntries(rows);
        setError(null);
        setOpen((prev) => {
          const next = new Set(prev);
          next.add(BUILT_IN[0]!.id);
          return next;
        });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : "Unable to load the changelog.");
        setEntries((prev) => prev ?? []);
      });
  }, []);

  useEffect(() => {
    reload();
  }, [reload]);

  const published = useMemo(() => (entries ?? []).filter((e) => e.status === "published"), [entries]);
  const drafts = useMemo(() => (entries ?? []).filter((e) => e.status !== "published"), [entries]);
  const loading = !entries;

  return (
    <div>
      <PageHeader
        eyebrow="Portal"
        title="Changelog"
        description="What changed in the staff portal, release by release. The record starts when tracking started — periods before it have no entries, and gaps are left rather than filled in."
        actions={
          <>
            <Badge tone="accent" dot="bg-accent" className="px-3 py-1 text-[13px]">Current version {DASHBOARD_VERSION}</Badge>
            {manage && <Button leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditor("new")}>New entry</Button>}
          </>
        }
      />

      {error && (
        <div className="mb-6">
          <ErrorState compact title="Couldn't load the changelog" description={error} onRetry={reload} />
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[0, 1, 2].map((i) => (
            <Card key={i} className="overflow-hidden" aria-busy>
              <div className="flex items-center gap-3 p-4 sm:p-5">
                <Skeleton className="h-10 w-20 rounded-lg" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-2/3" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-5 w-5 rounded-full" />
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <div className="space-y-6">
          {/* Known context: what is and isn't recorded before tracking started. */}
          <Card padding="sm" className="overflow-hidden">
            <div className="flex items-start gap-3 p-4">
              <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><BookOpen className="h-5 w-5" /></span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-semibold text-fg">About this record</span>
                  <Badge tone="neutral" size="sm">February 2026 – June 2026</Badge>
                </div>
                <p className="mt-1 text-[13px] leading-6 text-muted">
                  The original dashboard was created around February 2026 and remained active until around June 2026, when
                  V2 launched. Its release-by-release history was not carried over, so there are no entries for that period —
                  and none are reconstructed. Releases use three-part version numbers (MAJOR.MINOR.PATCH): a major bump
                  marks a new dashboard generation, minor adds visible features, patch fixes problems.
                </p>
              </div>
            </div>
          </Card>

          {/* Version timeline */}
          <ol className="relative space-y-5 before:absolute before:bottom-6 before:left-[15px] before:top-6 before:w-px before:bg-border" aria-label="Release timeline">
            {BUILT_IN.map((entry, i) => (
              <TimelineNode key={entry.id} current={i === 0}>
                <EntryCard
                  entry={entry}
                  expanded={open.has(entry.id)}
                  onToggle={() => toggle(open, setOpen, entry.id)}
                  manage={false}
                  builtIn
                  onEdit={() => undefined}
                  onDelete={() => undefined}
                  onChanged={reload}
                />
              </TimelineNode>
            ))}
            {published.map((entry) => (
              <TimelineNode key={entry.id}>
                <EntryCard
                  entry={entry}
                  expanded={open.has(entry.id)}
                  onToggle={() => toggle(open, setOpen, entry.id)}
                  manage={manage}
                  onEdit={() => setEditor(entry)}
                  onDelete={() => setConfirmDelete(entry)}
                  onChanged={reload}
                />
              </TimelineNode>
            ))}
          </ol>

          {published.length === 0 && (
            <div className="rounded-2xl border border-dashed border-border-strong px-6 py-10 text-center">
              <p className="text-sm font-medium text-fg">No other releases recorded yet</p>
              <p className="mx-auto mt-1 max-w-sm text-[13px] text-muted">
                {manage ? "Create an entry for the next release — record only what actually changed." : "When a release is published it will appear here for the whole team."}
              </p>
            </div>
          )}

          {manage && drafts.length > 0 && (
            <section aria-label="Drafts and archived entries">
              <h2 className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-subtle">Drafts &amp; archived ({drafts.length})</h2>
              <div className="space-y-3">
                {drafts.map((entry) => (
                  <EntryCard key={entry.id} entry={entry} expanded={open.has(entry.id)} onToggle={() => toggle(open, setOpen, entry.id)} manage={manage} onEdit={() => setEditor(entry)} onDelete={() => setConfirmDelete(entry)} onChanged={reload} />
                ))}
              </div>
            </section>
          )}

          {entries.length === 0 && !manage && published.length === 0 && (
            <EmptyState icon={History} title="No releases recorded yet" description="When a release is published it will appear here for the whole team." />
          )}
        </div>
      )}

      {editor && <EntryEditor entry={editor === "new" ? null : editor} onClose={() => setEditor(null)} onSaved={() => { setEditor(null); reload(); toast.success("Changelog saved"); }} />}
      <ConfirmDialog
        open={!!confirmDelete}
        onClose={() => setConfirmDelete(null)}
        onConfirm={async () => {
          if (!confirmDelete) return;
          await changelogService.remove(confirmDelete.id);
          setConfirmDelete(null);
          reload();
          toast.success("Entry removed");
        }}
        title={`Remove v${confirmDelete?.version ?? ""}?`}
        description="This permanently removes the entry. The removal is recorded in the audit log."
        confirmLabel="Remove entry"
        tone="danger"
      />
    </div>
  );
}

function toggle(open: Set<string>, setOpen: (next: Set<string>) => void, id: string) {
  const next = new Set(open);
  if (next.has(id)) next.delete(id); else next.add(id);
  setOpen(next);
}

function TimelineNode({ current, children }: { current?: boolean; children: React.ReactNode }) {
  return (
    <li className="relative pl-10">
      <span
        className={cn(
          "absolute left-0 top-5 grid h-8 w-8 place-items-center rounded-full border bg-surface",
          current ? "border-accent/40 text-accent shadow-glow" : "border-border text-subtle",
        )}
        aria-hidden
      >
        {current ? <Sparkles className="h-4 w-4" /> : <span className="h-2 w-2 rounded-full bg-border-strong" />}
      </span>
      {children}
    </li>
  );
}

function EntryCard({ entry, expanded, onToggle, manage, onEdit, onDelete, onChanged, builtIn }: {
  entry: ChangelogEntry;
  expanded: boolean;
  onToggle(): void;
  manage: boolean;
  builtIn?: boolean;
  onEdit(): void;
  onDelete(): void;
  onChanged(): void;
}) {
  const toast = useToast();
  const changes = changeCount(entry);
  const publish = async (status: "published" | "archived" | "draft") => {
    try {
      await changelogService.update(entry.id, { status });
      onChanged();
      toast.success(status === "published" ? "Entry published" : status === "archived" ? "Entry archived" : "Entry moved to drafts");
    } catch (err) {
      toast.error("Update failed", err instanceof Error ? err.message : undefined);
    }
  };

  return (
    <Card className={cn("overflow-hidden", entry.id === BUILT_IN[0]!.id && "border-accent/30")}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={`cl-body-${entry.id}`}
        className="flex w-full items-start gap-3 p-4 text-left transition hover:bg-surface-2/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent/60 sm:p-5"
      >
        <span className={cn(
          "shrink-0 rounded-lg border px-2 py-1 font-mono text-xs font-bold",
          entry.id === BUILT_IN[0]!.id ? "border-accent/30 bg-accent/10 text-accent" : "border-border bg-surface-2 text-fg",
        )}>
          v{entry.version}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="text-[15px] font-semibold text-fg">{entry.title}</span>
            {entry.id === BUILT_IN[0]!.id && <Badge tone="accent" size="sm" dot="bg-accent">Current</Badge>}
            {builtIn && <Badge tone="neutral" size="sm">Built-in</Badge>}
            {entry.status === "draft" && <Badge tone="warning" size="sm">Draft</Badge>}
            {entry.status === "archived" && <Badge tone="neutral" size="sm">Archived</Badge>}
          </span>
          <span className="mt-0.5 block text-xs text-subtle">
            {entry.releasedAt ? `Released ${formatChangelogDate(entry.releasedAt)}` : entry.id === BUILT_IN[0]!.id ? "Current release" : "Unreleased"}
            {changes > 0 && <> · {changes} change{changes === 1 ? "" : "s"}</>}
          </span>
          {entry.summary && !expanded && <span className="mt-1.5 block truncate text-[13px] text-muted">{entry.summary}</span>}
        </span>
        <ChevronDown className={cn("mt-1 h-4 w-4 shrink-0 text-subtle transition-transform duration-200 motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
      </button>

      {/* Smooth expand: animates the row track, not the content height. */}
      <div id={`cl-body-${entry.id}`} className={cn("grid transition-[grid-template-rows] duration-300 ease-out motion-reduce:transition-none", expanded ? "grid-rows-[1fr]" : "grid-rows-[0fr]")}>
        <div className="overflow-hidden">
          <div className="border-t border-border px-4 pb-4 pt-4 sm:px-5 sm:pb-5">
            {entry.summary && <p className="mb-4 max-w-3xl text-sm leading-6 text-muted">{entry.summary}</p>}
            <div className="grid gap-3 sm:grid-cols-2">
              {entry.sections.map((section, i) => {
                const meta = CATEGORY_META[section.category] ?? CATEGORY_META.changed;
                const Icon = meta.icon;
                return (
                  <section key={i} className="rounded-xl border border-border bg-surface-2/50 p-3" aria-label={meta.label}>
                    <div className="flex items-center gap-2">
                      <Badge tone={meta.tone} size="sm">
                        <Icon className="h-3 w-3" aria-hidden />
                        {meta.label}
                      </Badge>
                      <span className="text-[11px] text-subtle">{section.items.length} item{section.items.length === 1 ? "" : "s"}</span>
                    </div>
                    <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-sm leading-6 text-muted marker:text-subtle">
                      {section.items.map((item, j) => <li key={j}>{item}</li>)}
                    </ul>
                  </section>
                );
              })}
            </div>
            {manage && (
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-border pt-3">
                <Button size="xs" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>Edit</Button>
                {entry.status !== "published" && <Button size="xs" variant="primary" onClick={() => void publish("published")}>Publish</Button>}
                {entry.status === "published" && <Button size="xs" variant="secondary" onClick={() => void publish("archived")}>Archive</Button>}
                {entry.status === "archived" && <Button size="xs" variant="secondary" leftIcon={<Archive className="h-3.5 w-3.5" />} onClick={() => void publish("draft")}>Back to draft</Button>}
                <Button size="xs" variant="danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete}>Remove</Button>
              </div>
            )}
          </div>
        </div>
      </div>
    </Card>
  );
}

function formatChangelogDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

function EntryEditor({ entry, onClose, onSaved }: { entry: ChangelogEntry | null; onClose(): void; onSaved(): void }) {
  const [version, setVersion] = useState(entry?.version ?? "");
  const [title, setTitle] = useState(entry?.title ?? "");
  const [summary, setSummary] = useState(entry?.summary ?? "");
  const [releasedAt, setReleasedAt] = useState(entry?.releasedAt?.slice(0, 10) ?? "");
  const [status, setStatus] = useState<"draft" | "published">(entry?.status === "published" ? "published" : "draft");
  const [sections, setSections] = useState<Array<{ category: ChangelogCategory; items: string }>>(
    entry?.sections.map((s) => ({ category: s.category, items: s.items.join("\n") })) ?? [{ category: "added", items: "" }],
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^\d+\.\d+\.\d+$/.test(version.trim())) return setError("Version must be semantic, for example 2.1.0.");
    if (title.trim().length < 3) return setError("Give the release a short title.");
    const cleaned = sections
      .map((s) => ({ category: s.category, items: s.items.split("\n").map((i) => i.trim()).filter(Boolean).slice(0, 20) }))
      .filter((s) => s.items.length > 0);
    if (!cleaned.length) return setError("Add at least one section with at least one change.");
    setBusy(true);
    try {
      const payload = { version: version.trim(), title: title.trim(), summary: summary.trim(), sections: cleaned, status, releasedAt: releasedAt || null };
      if (entry) await changelogService.update(entry.id, payload);
      else await changelogService.create(payload);
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the entry.");
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={entry ? `Edit v${entry.version}` : "New changelog entry"} description="Record only what actually changed. Unknown history stays unknown." size="lg"
      footer={<>
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button type="submit" form="changelog-form" loading={busy}>{entry ? "Save entry" : status === "published" ? "Publish entry" : "Save draft"}</Button>
      </>}>
      <form id="changelog-form" onSubmit={submit} noValidate className="space-y-4">
        {error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3 py-2 text-sm text-danger">{error}</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Version" htmlFor="cl-v" required hint="e.g. 2.1.0"><Input id="cl-v" value={version} onChange={(e) => setVersion(e.target.value)} placeholder="2.1.0" /></Field>
          <Field label="Title" htmlFor="cl-t" required className="sm:col-span-2"><Input id="cl-t" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Short release title" /></Field>
        </div>
        <Field label="Summary" htmlFor="cl-s" hint="One or two sentences shown when the entry is collapsed."><Textarea id="cl-s" rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} /></Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Release date" htmlFor="cl-d" hint="Leave empty for an unreleased draft."><Input id="cl-d" type="date" value={releasedAt} onChange={(e) => setReleasedAt(e.target.value)} /></Field>
          <Field label="Visibility" htmlFor="cl-st" hint={entry?.status === "published" ? "Published entries are visible to everyone." : "Drafts are only visible to changelog managers."}>
            {entry?.status === "published"
              ? <Input id="cl-st" value="Published" disabled />
              : <SelectMenu ariaLabel="Visibility" id="cl-st" value={status} onChange={(v: string) => setStatus(v as "draft" | "published")} options={[{ value: "draft", label: "Draft (managers only)" }, { value: "published", label: "Published (everyone)" }]} />}
          </Field>
        </div>
        <div className="space-y-3">
          {sections.map((section, i) => (
            <div key={i} className="rounded-xl border border-border bg-surface-2/40 p-3">
              <div className="flex items-end gap-2">
                <Field label={`Section ${i + 1}`} htmlFor={`cl-cat-${i}`}>
                  <SelectMenu ariaLabel={`Category for section ${i + 1}`} id={`cl-cat-${i}`} value={section.category} onChange={(v: string) => setSections((prev) => prev.map((s, j) => (j === i ? { ...s, category: v as ChangelogCategory } : s)))}
                    options={CATEGORIES.map((c) => ({ value: c, label: CATEGORY_META[c].label }))} />
                </Field>
                {sections.length > 1 && <Button type="button" variant="ghost" size="sm" className="mb-0.5" onClick={() => setSections((prev) => prev.filter((_, j) => j !== i))}>Remove</Button>}
              </div>
              <Field label="Changes (one per line)" htmlFor={`cl-items-${i}`} className="mt-2">
                <Textarea id={`cl-items-${i}`} rows={3} value={section.items} onChange={(e) => setSections((prev) => prev.map((s, j) => (j === i ? { ...s, items: e.target.value } : s)))} placeholder={"New: staff records\nFixed: sidebar overlap on tablets"} />
              </Field>
            </div>
          ))}
          <Button type="button" variant="secondary" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={() => setSections((prev) => [...prev, { category: "changed", items: "" }])}>Add section</Button>
        </div>
      </form>
    </Modal>
  );
}
