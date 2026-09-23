"use client";

import { useMemo, useState } from "react";
import { ArrowLeft, Columns2, GitCompareArrows, History, RotateCcw } from "lucide-react";
import { documentsAdminService } from "@/services";
import type { DiffLine, DocumentRevision, PortalDocument } from "@/lib/documents";
import { useAsync } from "@/hooks/use-async";
import { useToast } from "@/components/ui/toast";
import { cn, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { ConfirmDialog } from "@/components/ui/modal";
import { ErrorState, SkeletonText } from "@/components/ui/feedback";

/**
 * Version history for one document: every published revision, what changed,
 * the full historical content and restores.
 *
 * Restoring never rewrites history or creates a new version — the current
 * reader-visible copy points back to the selected immutable revision, and the
 * actor/time are preserved in the audit log.
 */
export function VersionHistory({
  document: doc,
  canRestore,
  onRestored,
}: {
  document: PortalDocument;
  canRestore: boolean;
  onRestored: (doc: PortalDocument) => void;
}) {
  const toast = useToast();
  const { data: revisions, loading, error, reload } = useAsync<DocumentRevision[]>(
    () => documentsAdminService.revisions(doc.id),
    [doc.id, doc.version],
  );
  const [viewing, setViewing] = useState<DocumentRevision | null>(null);
  const [comparing, setComparing] = useState<DocumentRevision | null>(null);
  const [restoring, setRestoring] = useState<DocumentRevision | null>(null);
  const [busy, setBusy] = useState(false);

  const currentVersion = doc.version;

  const doRestore = async (revision: DocumentRevision) => {
    setBusy(true);
    try {
      const updated = await documentsAdminService.restoreRevision(doc.id, revision.id);
      toast.success(`Restored v${updated.version}`, "The existing historical version is current again; history was not changed.");
      setViewing(null);
      setComparing(null);
      onRestored(updated);
      reload();
    } catch (e) {
      toast.error("Restore failed", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  if (loading) return <SkeletonText lines={6} />;
  if (error || !revisions) return <ErrorState description={error ?? undefined} onRetry={reload} compact />;

  if (viewing) {
    return (
      <HistoricalView
        revision={viewing}
        doc={doc}
        isCurrent={viewing.version === currentVersion}
        canRestore={canRestore && viewing.version !== currentVersion}
        busy={busy}
        onBack={() => setViewing(null)}
        onCompare={() => { setComparing(viewing); setViewing(null); }}
        onRestore={() => setRestoring(viewing)}
      />
    );
  }

  if (comparing) {
    return (
      <CompareView
        doc={doc}
        from={comparing}
        revisions={revisions}
        onBack={() => setComparing(null)}
      />
    );
  }

  return (
    <div>
      <p className="mb-3 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-subtle">
        <History className="h-3.5 w-3.5" aria-hidden="true" />
        {revisions.length} published {revisions.length === 1 ? "version" : "versions"}
      </p>
      {revisions.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
          Nothing has been published yet. The first publish creates version 1.0.0.
        </p>
      ) : (
        <ol className="space-y-2">
          {revisions.map((rev) => {
            const isCurrent = rev.version === currentVersion;
            return (
              <li key={rev.id} className={cn("rounded-xl border p-3.5", isCurrent ? "border-accent/40 bg-accent/5" : "border-border")}>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-sm font-semibold text-fg">v{rev.version}</span>
                  {isCurrent ? <Badge tone="accent" size="sm">Current</Badge> : null}
                  <Badge tone={rev.kind === "restored" ? "warning" : "success"} size="sm">
                    {rev.kind === "restored" ? `Restored from v${rev.restoredFromVersion}` : "Published"}
                  </Badge>
                  <span className="ml-auto text-xs text-muted">{formatDate(rev.createdAt, "datetime")}</span>
                </div>
                <p className="mt-1.5 text-sm text-muted">{rev.changeSummary || "No summary provided."}</p>
                <p className="mt-1 text-xs text-subtle">by {rev.changedByName ?? rev.changedBy ?? "Unknown"}</p>
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  <Button variant="ghost" size="xs" onClick={() => setViewing(rev)}>View content</Button>
                  <Button variant="ghost" size="xs" leftIcon={<GitCompareArrows className="h-3.5 w-3.5" />} onClick={() => setComparing(rev)}>
                    Compare
                  </Button>
                  {canRestore && !isCurrent ? (
                    <Button
                      variant="ghost"
                      size="xs"
                      leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                      onClick={() => setRestoring(rev)}
                      disabled={busy}
                    >
                      Restore
                    </Button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>
      )}

      <ConfirmDialog
        open={restoring !== null}
        onClose={() => setRestoring(null)}
        confirmLabel="Restore this version"
        title={`Restore v${restoring?.version}?`}
        description="The current live and working content will point to this existing revision, and the displayed current version will return to its historical number. No revision or version will be created; the restore remains in the audit log."
        onConfirm={async () => {
          const rev = restoring;
          setRestoring(null);
          if (rev) await doRestore(rev);
        }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Full historical content                                            */
/* ------------------------------------------------------------------ */

function HistoricalView({
  revision,
  doc,
  isCurrent,
  canRestore,
  busy,
  onBack,
  onCompare,
  onRestore,
}: {
  revision: DocumentRevision;
  doc: PortalDocument;
  isCurrent: boolean;
  canRestore: boolean;
  busy: boolean;
  onBack: () => void;
  onCompare: () => void;
  onRestore: () => void;
}) {
  const isHandbook = doc.type === "handbook";
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>
          All versions
        </Button>
        <span className="ml-auto flex items-center gap-1.5">
          <Button variant="secondary" size="sm" leftIcon={<Columns2 className="h-4 w-4" />} onClick={onCompare}>
            Compare
          </Button>
          {canRestore ? (
            <Button variant="primary" size="sm" leftIcon={<RotateCcw className="h-4 w-4" />} onClick={onRestore} disabled={busy}>
              Restore this version
            </Button>
          ) : null}
        </span>
      </div>

      <div className="mb-4 rounded-xl border border-warning/40 bg-warning/10 p-3 text-sm text-fg" role="note">
        You are viewing a historical version{isCurrent ? " (the version currently live)" : ""}:{" "}
        <span className="font-mono font-semibold">v{revision.version}</span> · {revision.changeSummary || "No summary"} ·{" "}
        {formatDate(revision.createdAt, "datetime")}
      </div>

      <article className="rounded-xl border border-border p-4 sm:p-6">
        <h3 className="text-xl font-semibold text-fg">{revision.title}</h3>
        {revision.description ? <p className="mt-1 text-sm text-muted">{revision.description}</p> : null}
        {isHandbook ? (
          revision.sections.map((section) => (
            <section key={section.id} className="mt-6">
              <h4 className="mb-2 text-lg font-semibold text-fg">{section.heading}</h4>
              <Markdown content={section.body} />
            </section>
          ))
        ) : (
          <Markdown content={revision.content} className="mt-4" />
        )}
      </article>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/*  Line-by-line comparison                                            */
/* ------------------------------------------------------------------ */

function CompareView({
  doc,
  from,
  revisions,
  onBack,
}: {
  doc: PortalDocument;
  from: DocumentRevision;
  revisions: DocumentRevision[];
  onBack: () => void;
}) {
  // Compare against the current published copy, or any other revision.
  const [toId, setToId] = useState<string>("current");
  const { data, loading, error, reload } = useAsync(
    () => documentsAdminService.compare(doc.id, from.id, toId),
    [doc.id, from.id, toId],
  );

  const targets = useMemo(
    () => [
      { id: "current", label: `Current · v${doc.version}` },
      ...revisions.filter((r) => r.id !== from.id).map((r) => ({ id: r.id, label: `v${r.version}` })),
    ],
    [revisions, doc.version, from.id],
  );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="ghost" size="sm" leftIcon={<ArrowLeft className="h-4 w-4" />} onClick={onBack}>
          All versions
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
        <Badge tone="danger" size="sm">from v{from.version}</Badge>
        <span className="text-subtle">→</span>
        <Badge tone="success" size="sm">to {toId === "current" ? `current · v${doc.version}` : targets.find((t) => t.id === toId)?.label}</Badge>
        <select
          value={toId}
          onChange={(e) => setToId(e.target.value)}
          aria-label="Compare against"
          className="ml-auto h-8 rounded-lg border border-border bg-surface px-2 text-xs text-fg focus:border-accent/60 focus:outline-none"
        >
          {targets.map((t) => (
            <option key={t.id} value={t.id}>{t.label}</option>
          ))}
        </select>
      </div>

      {loading ? (
        <SkeletonText lines={8} />
      ) : error || !data ? (
        <ErrorState description={error ?? undefined} onRetry={reload} compact />
      ) : (
        <>
          <p className="mb-2 text-xs font-medium text-muted">
            <span className="text-success">+{data.diff.stats.added} added</span>
            {" · "}
            <span className="text-danger">-{data.diff.stats.removed} removed</span>
          </p>
          <DiffLines lines={data.diff.lines} />
        </>
      )}
    </div>
  );
}

function DiffLines({ lines }: { lines: DiffLine[] }) {
  const visible = useMemo(() => {
    // Fold long runs of unchanged lines to keep the diff readable: keep two
    // lines of context on either side of a change, collapse the middle.
    const out: Array<DiffLine | { kind: "fold"; count: number }> = [];
    let run: DiffLine[] = [];
    const flush = () => {
      if (run.length <= 5) {
        out.push(...run);
      } else {
        out.push(run[0]!, run[1]!, { kind: "fold", count: run.length - 4 }, run[run.length - 2]!, run[run.length - 1]!);
      }
      run = [];
    };
    for (const line of lines) {
      if (line.kind === "same") run.push(line);
      else {
        flush();
        out.push(line);
      }
    }
    flush();
    return out;
  }, [lines]);

  return (
    <div
      tabIndex={0}
      role="region"
      aria-label="Differences between versions"
      className="max-h-[60vh] overflow-auto rounded-xl border border-border bg-surface-2/60 p-3 font-mono text-xs leading-5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent"
    >
      {visible.map((line, i) =>
        "count" in line ? (
          <p key={i} className="px-2 py-0.5 text-subtle">… {line.count} unchanged lines …</p>
        ) : (
          <p
            key={i}
            className={cn(
              "whitespace-pre-wrap break-words rounded px-2 py-0.5",
              line.kind === "added" && "bg-success/15 text-success",
              line.kind === "removed" && "bg-danger/15 text-danger line-through decoration-danger/40",
              line.kind === "same" && "text-muted",
            )}
          >
            <span aria-hidden="true" className="mr-2 inline-block w-3 select-none text-subtle">
              {line.kind === "added" ? "+" : line.kind === "removed" ? "-" : " "}
            </span>
            {line.text || " "}
          </p>
        ),
      )}
    </div>
  );
}
