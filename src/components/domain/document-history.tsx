"use client";

import { useCallback, useState } from "react";
import { History, RotateCcw, GitCompare, FileClock, CornerUpLeft } from "lucide-react";
import type { DocumentRevision, PortalDocument } from "@/lib/documents";
import { documentsAdminService } from "@/services/api/documents";
import { useAsync, invalidateAsyncCache } from "@/hooks/use-async";
import { cn, formatDate } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { EmptyState, ErrorState, Spinner } from "@/components/ui/feedback";
import { Markdown } from "@/components/ui/markdown";
import { useToast } from "@/components/ui/toast";

/**
 * Version history for a document.
 *
 * Restoring never rewrites history: the server republishes the old content as
 * a brand new version, so the timeline only ever grows.
 */
export function DocumentHistory({
  document: doc,
  canRestore,
  onRestored,
}: {
  document: PortalDocument;
  canRestore: boolean;
  onRestored?: (next: PortalDocument) => void;
}) {
  const toast = useToast();
  const [viewing, setViewing] = useState<DocumentRevision | null>(null);
  const [comparing, setComparing] = useState<DocumentRevision | null>(null);
  const [diff, setDiff] = useState<{ kind: "add" | "remove" | "same"; text: string }[] | null>(null);
  const [confirm, setConfirm] = useState<DocumentRevision | null>(null);
  const [busy, setBusy] = useState(false);

  // Shares the portal's existing fetch hook, including its cache invalidation.
  const historyKey = `docs:history:${doc.id}`;
  const { data: revisions, error, reload } = useAsync(
    () => documentsAdminService.revisions(doc.id),
    [doc.id],
    { key: historyKey },
  );

  const load = useCallback(() => { invalidateAsyncCache(historyKey); reload(); }, [historyKey, reload]);

  const openCompare = useCallback(
    async (revision: DocumentRevision) => {
      setComparing(revision);
      setDiff(null);
      try {
        const result = await documentsAdminService.compare(doc.id, revision.version);
        setDiff(result.diff);
      } catch (e) {
        setDiff(null);
        toast.error((e as Error).message);
      }
    },
    [doc.id, toast],
  );

  const restore = useCallback(async () => {
    if (!confirm) return;
    setBusy(true);
    try {
      const next = await documentsAdminService.restoreRevision(doc.id, confirm.version);
      toast.success(`Restored ${confirm.version} as a new version.`);
      setConfirm(null);
      onRestored?.(next);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }, [confirm, doc.id, load, onRestored, toast]);

  if (error) return <ErrorState description={error} onRetry={load} compact />;
  if (!revisions) return <div className="flex justify-center py-10"><Spinner /></div>;
  if (revisions.length === 0) {
    return <EmptyState icon={FileClock} title="No published versions yet" description="Version history starts once this document is published for the first time." compact />;
  }

  return (
    <div className="space-y-2">
      {revisions.map((revision, index) => {
        const isCurrent = index === 0 && revision.version === doc.version;
        return (
          <div
            key={revision.id}
            className={cn(
              "flex flex-wrap items-center gap-3 rounded-xl border p-3 transition-colors motion-reduce:transition-none",
              isCurrent ? "border-accent/40 bg-accent/5" : "border-border bg-surface-1/40 hover:bg-surface-2/40",
            )}
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-surface-2 text-muted">
              {revision.kind === "restored" ? <CornerUpLeft className="h-4 w-4" /> : <History className="h-4 w-4" />}
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-sm font-semibold text-fg">v{revision.version}</span>
                {isCurrent ? <Badge tone="success" size="sm">Current</Badge> : <Badge tone="neutral" size="sm">Historical</Badge>}
                {revision.kind === "restored" && revision.restoredFromVersion ? (
                  <Badge tone="info" size="sm">Restored from v{revision.restoredFromVersion}</Badge>
                ) : null}
              </div>
              <p className="mt-0.5 truncate text-[13px] text-muted">{revision.changeSummary || "No change summary was given."}</p>
              <p className="mt-0.5 text-[11px] text-subtle">
                {revision.changedByName ?? "Unknown"} on {formatDate(revision.createdAt, "long")}
              </p>
            </div>

            <div className="flex shrink-0 items-center gap-1">
              <Button variant="ghost" size="xs" onClick={() => setViewing(revision)}>View</Button>
              {!isCurrent ? (
                <Button variant="ghost" size="xs" onClick={() => openCompare(revision)} title="Compare with the current version">
                  <GitCompare className="h-3.5 w-3.5" />
                  <span className="ml-1 hidden sm:inline">Compare</span>
                </Button>
              ) : null}
              {canRestore && !isCurrent ? (
                <Button variant="secondary" size="xs" onClick={() => setConfirm(revision)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span className="ml-1 hidden sm:inline">Restore</span>
                </Button>
              ) : null}
            </div>
          </div>
        );
      })}

      {/* Historical content, clearly marked as not the live copy. */}
      <Modal open={!!viewing} onClose={() => setViewing(null)} title={viewing ? `Version ${viewing.version}` : ""} size="lg">
        {viewing ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-warning/30 bg-warning/10 px-3 py-2 text-xs text-warning">
              You are reading a historical version from {formatDate(viewing.createdAt, "long")}. It is not what staff currently see.
            </div>
            <Markdown content={viewing.sections.length ? viewing.sections.map((s) => `## ${s.heading}\n\n${s.body}`).join("\n\n") : viewing.content} />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!comparing}
        onClose={() => { setComparing(null); setDiff(null); }}
        title={comparing ? `Changes since v${comparing.version}` : ""}
        size="lg"
      >
        {!diff ? (
          <div className="flex justify-center py-8"><Spinner /></div>
        ) : diff.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">These versions are identical.</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface font-mono text-xs leading-5">
            {diff.map((line, i) => (
              <div
                key={i}
                className={cn(
                  "flex gap-2 px-3 py-0.5 whitespace-pre-wrap break-words",
                  line.kind === "add" && "bg-success/10 text-success",
                  line.kind === "remove" && "bg-danger/10 text-danger",
                  line.kind === "same" && "text-muted",
                )}
              >
                <span aria-hidden="true" className="select-none opacity-60">
                  {line.kind === "add" ? "+" : line.kind === "remove" ? "-" : " "}
                </span>
                <span>{line.text || " "}</span>
              </div>
            ))}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!confirm}
        onClose={() => setConfirm(null)}
        onConfirm={restore}
        loading={busy}
        title={`Restore version ${confirm?.version ?? ""}?`}
        description="This publishes the old content again as a brand new version. Nothing is erased, and the current version stays in the history."
        confirmLabel="Restore version"
      />
    </div>
  );
}
