"use client";

import { useEffect, useMemo, useState } from "react";
import { Archive, BookOpen, ChevronDown, History, Pencil, Plus, Trash2 } from "lucide-react";
import type { ChangelogCategory, ChangelogEntry } from "@/lib/types";
import { formatDate } from "@/lib/utils";
import { DASHBOARD_VERSION } from "@/config/app.config";
import { changelogService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonCard } from "@/components/ui/feedback";

/**
 * The one historical fact set that is actually known. Recorded verbatim here
 * instead of reconstructed: exact V1 release details were not carried over,
 * so nothing is invented for them.
 */
const V2_INITIAL: ChangelogEntry = {
  id: "builtin-v2-0-0",
  version: "2.0.0",
  title: "V2 dashboard launches",
  summary: "The Pride Haven staff portal moves to its new V2 dashboard. Exact V1 release details were not carried over and are left blank rather than reconstructed.",
  sections: [
    { category: "added", items: [
      "New V2 dashboard for the Pride Haven staff team, built on the same design language with a refreshed, persistent shell.",
      "Built-in versioning guide on this page (see below).",
    ] },
    { category: "changed", items: [
      "V2 context: the original dashboard was created in February 2026 and remained active until June 2026. Precise per-release changes from that period are unknown and are intentionally not listed.",
    ] },
  ],
  status: "published",
  releasedAt: null,
  createdBy: null,
  createdAt: "",
  updatedAt: "",
};

/**
 * Portal changelogs (Phase 4I). Readable by every authenticated member.
 * Versions expand and collapse; management (drafts, publishing, removal) is
 * limited to manage:changelog holders via the server.
 *
 * History policy: entries exist only when someone actually writes one. Gaps in
 * the record are visible as gaps; nothing is back-filled or invented.
 */

const CATEGORY_META: Record<ChangelogCategory, { label: string; tone: "success" | "info" | "warning" | "danger" | "neutral" | "accent" }> = {
  added: { label: "Added", tone: "success" },
  changed: { label: "Changed", tone: "info" },
  fixed: { label: "Fixed", tone: "accent" },
  removed: { label: "Removed", tone: "warning" },
  security: { label: "Security", tone: "danger" },
  deprecated: { label: "Deprecated", tone: "neutral" },
};

const CATEGORIES = Object.keys(CATEGORY_META) as ChangelogCategory[];

export default function ChangelogPage() {
  const { user, can } = useAuth();
  const manage = can("manage:changelog");
  const [entries, setEntries] = useState<ChangelogEntry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const [editor, setEditor] = useState<ChangelogEntry | "new" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<ChangelogEntry | null>(null);
  const toast = useToast();

  const reload = () => {
    changelogService.list()
      .then((rows) => { setEntries(rows); setOpen(new Set(rows.slice(0, 1).filter((r) => r.status === "published").map((r) => r.id))); })
      .catch((err) => { setError(err instanceof Error ? err.message : "Unable to load the changelog."); setEntries([]); });
  };
  useEffect(() => {
    reload();
  }, []);

  const published = useMemo(() => (entries ?? []).filter((e) => e.status === "published"), [entries]);
  const drafts = useMemo(() => (entries ?? []).filter((e) => e.status !== "published"), [entries]);

  return (
    <div>
      <PageHeader
        eyebrow="Portal"
        title={`Changelog · v${DASHBOARD_VERSION}`}
        description={`Current version ${DASHBOARD_VERSION}. What changed in the staff portal, release by release. The record starts when tracking started; periods before it have no entries.`}
        actions={manage ? <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />} onClick={() => setEditor("new")}>New entry</Button> : undefined}
      />

      {error && <ErrorState onRetry={reload} />}
      {!entries && !error && <div className="grid gap-4 md:grid-cols-2">{[0, 1, 2, 3].map((i) => <SkeletonCard key={i} />)}</div>}

      {entries && published.length === 0 && (
        <div className="mb-4 space-y-4">
          <V2InitialEntry />
          <VersioningGuide />
        </div>
      )}

      {entries && entries.length === 0 && (
        <EmptyState
          icon={History}
          title="No releases recorded yet"
          description={manage
            ? "Create the first entry. Record only what is known; leave gaps out rather than filling them in."
            : "When a release is published it will appear here for the whole team."}
        />
      )}

      {entries && published.length > 0 && <VersioningGuide />}

      {entries && (
        <div className="space-y-4">
          {manage && drafts.length > 0 && (
            <section aria-label="Drafts and archived entries" className="space-y-3">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-subtle">Drafts &amp; archived ({drafts.length})</h2>
              {drafts.map((entry) => (
                <EntryCard key={entry.id} entry={entry} expanded={open.has(entry.id)} onToggle={() => toggle(open, setOpen, entry.id)} manage={manage}
                  onEdit={() => setEditor(entry)} onDelete={() => setConfirmDelete(entry)} onChanged={reload} />
              ))}
            </section>
          )}
          {published.length === 0 && drafts.length === 0 && (
            <EmptyState icon={History} title="Nothing published yet" description="Published releases will appear here." />
          )}
          <ol className="relative space-y-4 border-l border-border pl-5">
            <li><EntryCard entry={V2_INITIAL} expanded={open.has(V2_INITIAL.id)} onToggle={() => toggle(open, setOpen, V2_INITIAL.id)} manage={false} onEdit={() => undefined} onDelete={() => undefined} onChanged={reload} /></li>
            {published.map((entry) => (
              <li key={entry.id}>
                <EntryCard entry={entry} expanded={open.has(entry.id)} onToggle={() => toggle(open, setOpen, entry.id)} manage={manage}
                  onEdit={() => setEditor(entry)} onDelete={() => setConfirmDelete(entry)} onChanged={reload} />
              </li>
            ))}
          </ol>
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
        title={`Remove ${confirmDelete?.version ?? ""}?`}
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

function V2InitialEntry() {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-start gap-3 p-4">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><History className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-fg">v2.0.0</span>
            <span className="text-sm font-semibold text-fg">V2 dashboard launches</span>
          </div>
          <p className="mt-1 text-sm leading-6 text-muted">
            The Pride Haven staff portal moves to its new V2 dashboard. Known context: the original dashboard was created
            in February 2026 and remained active until June 2026. Exact per-release details from V1 were not carried over,
            so they are left out rather than reconstructed. This entry is built in and cannot be edited.
          </p>
        </div>
      </div>
    </Card>
  );
}

function VersioningGuide() {
  return (
    <Card padding="sm" className="p-4">
      <div className="flex items-start gap-3">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><BookOpen className="h-5 w-5" /></span>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-fg">How versions are numbered</h2>
          <p className="mt-1 text-xs leading-6 text-muted">
            Releases use three-part version numbers: <code className="rounded bg-surface-3 px-1 font-mono">MAJOR.MINOR.PATCH</code>.
            A <strong>major</strong> bump (2.0.0) marks a new dashboard generation or breaking changes.
            A <strong>minor</strong> bump (2.1.0) adds features you can see and use.
            A <strong>patch</strong> bump (2.1.1) fixes problems without changing how things work.
          </p>
        </div>
      </div>
    </Card>
  );
}

function EntryCard({ entry, expanded, onToggle, manage, onEdit, onDelete, onChanged }: { entry: ChangelogEntry; expanded: boolean; onToggle(): void; manage: boolean; onEdit(): void; onDelete(): void; onChanged(): void }) {
  const toast = useToast();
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
    <Card className="overflow-hidden">
      <button type="button" onClick={onToggle} aria-expanded={expanded} className="flex w-full items-start gap-3 p-4 text-left">
        <span className="mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><History className="h-5 w-5" /></span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-bold text-fg">v{entry.version}</span>
            <span className="text-sm font-semibold text-fg">{entry.title}</span>
            {entry.status === "draft" && <Badge tone="warning" size="sm">Draft</Badge>}
            {entry.status === "archived" && <Badge tone="neutral" size="sm">Archived</Badge>}
          </span>
          <span className="mt-0.5 block text-xs text-subtle">
            {entry.releasedAt ? formatDate(entry.releasedAt, "medium") : "Unreleased"}
            {entry.sections.length > 0 && <> · {entry.sections.reduce((n, s) => n + s.items.length, 0)} change{entry.sections.reduce((n, s) => n + s.items.length, 0) === 1 ? "" : "s"}</>}
          </span>
          {entry.summary && !expanded && <span className="mt-1 block truncate text-sm text-muted">{entry.summary}</span>}
        </span>
        <ChevronDown className={`mt-1 h-4 w-4 shrink-0 text-subtle transition-transform duration-200 ${expanded ? "rotate-180" : ""}`} />
      </button>
      {expanded && (
        <div className="border-t border-border px-4 pb-4 pt-3">
          {entry.summary && <p className="mb-3 text-sm leading-6 text-muted">{entry.summary}</p>}
          <div className="grid gap-3 sm:grid-cols-2">
            {entry.sections.map((section, i) => (
              <div key={i} className="rounded-xl border border-border bg-surface-2/50 p-3">
                <Badge tone={CATEGORY_META[section.category]?.tone ?? "neutral"} size="sm">{CATEGORY_META[section.category]?.label ?? section.category}</Badge>
                <ul className="mt-2 list-disc space-y-1 pl-4 text-sm leading-6 text-muted">
                  {section.items.map((item, j) => <li key={j}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
          {manage && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Button size="xs" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={onEdit}>Edit</Button>
              {entry.status !== "published" && <Button size="xs" variant="primary" onClick={() => void publish("published")}>Publish</Button>}
              {entry.status === "published" && <Button size="xs" variant="secondary" onClick={() => void publish("archived")}>Archive</Button>}
              {entry.status === "archived" && <Button size="xs" variant="secondary" leftIcon={<Archive className="h-3.5 w-3.5" />} onClick={() => void publish("draft")}>Back to draft</Button>}
              <Button size="xs" variant="danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={onDelete}>Remove</Button>
            </div>
          )}
        </div>
      )}
    </Card>
  );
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
  const toast = useToast();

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
