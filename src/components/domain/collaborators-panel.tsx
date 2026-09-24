"use client";

import { useState } from "react";
import { AlertTriangle, Check, UserPlus, Users, X } from "lucide-react";
import { documentsAdminService } from "@/services";
import type { PortalDocument } from "@/lib/documents";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useToast } from "@/components/ui/toast";
import { useCurrentUser } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { ConfirmDialog } from "@/components/ui/modal";
import { StaffSelect } from "./staff-select";

/** Authoritative review surface for invitation acknowledgement and isolated contributor drafts. */
export function CollaboratorsPanel({
  document: doc,
  canManage,
  onChanged,
}: {
  document: PortalDocument;
  canManage: boolean;
  onChanged: (doc: PortalDocument) => void;
}) {
  const { get } = useStaffDirectory();
  const user = useCurrentUser();
  const toast = useToast();
  const [adding, setAdding] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const author = get(doc.authorId);
  const ownInvitation = doc.collaborators.find((collaborator) => collaborator.staffId === user.id);
  const ownDraft = doc.collaboratorDrafts.find((draft) => draft.staffId === user.id);

  const run = async (fn: () => Promise<PortalDocument>, success: string) => {
    setBusy(true);
    try {
      onChanged(await fn());
      toast.success(success);
    } catch (e) {
      toast.error("Couldn't update collaborators", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {ownInvitation ? (
        <section className="rounded-xl border border-accent/30 bg-accent/5 p-4" aria-labelledby="collaboration-invitation-title">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <h3 id="collaboration-invitation-title" className="text-sm font-semibold text-fg">You are invited to contribute</h3>
              {ownInvitation.acknowledgedAt ? (
                <p className="mt-1 text-xs text-muted">Your edits are saved separately. The author reviews contributions and controls publication.</p>
              ) : (
                <p className="mt-1 text-xs text-muted">Acknowledge this invitation before editing. Your contribution will remain separate from the author copy.</p>
              )}
            </div>
            {ownInvitation.acknowledgedAt ? (
              <Badge tone="success" size="sm">Accepted</Badge>
            ) : (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Check className="h-4 w-4" />}
                disabled={busy}
                onClick={() => void run(() => documentsAdminService.acknowledgeCollaborator(doc.id), "Invitation acknowledged")}
              >
                Acknowledge invitation
              </Button>
            )}
          </div>
          {ownDraft ? <p className="mt-3 text-xs text-subtle">Your separate draft was last saved {new Date(ownDraft.updatedAt).toLocaleString()}.</p> : null}
        </section>
      ) : null}

      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={author?.displayName ?? "Staff"} src={author?.avatar} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-fg">{author?.displayName ?? doc.authorId}</p>
            <p className="text-xs text-muted">Author · controls publication</p>
          </div>
        </div>
        <Badge tone="accent" size="sm">Author</Badge>
      </div>

      <section aria-labelledby="collaborators-heading">
        <h3 id="collaborators-heading" className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-subtle">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Collaborators ({doc.collaborators.length})
        </h3>
        {doc.collaborators.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
            No collaborators yet. Invited contributors must acknowledge before editing; their drafts remain separate until review.
          </p>
        ) : (
          <ul className="space-y-2">
            {doc.collaborators.map((collaborator) => {
              const member = get(collaborator.staffId);
              const pendingDraft = doc.collaboratorDrafts.find((draft) => draft.staffId === collaborator.staffId);
              return (
                <li key={collaborator.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={member?.displayName ?? collaborator.staffId} src={member?.avatar} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-fg">{member?.displayName ?? collaborator.staffId}</p>
                      <p className="text-xs text-muted">Contributor · invited by {get(collaborator.addedBy)?.displayName ?? "a manager"}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={pendingDraft ? "info" : collaborator.acknowledgedAt ? "success" : "warning"} size="sm">
                      {pendingDraft ? "Draft ready" : collaborator.acknowledgedAt ? "Accepted" : "Awaiting acknowledgement"}
                    </Badge>
                    {canManage ? (
                      <Button variant="ghost" size="icon-sm" aria-label={`Remove ${member?.displayName ?? collaborator.staffId}`} onClick={() => setRemoving(collaborator.staffId)} disabled={busy}>
                        <X className="h-4 w-4" />
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {canManage ? (
        <section aria-labelledby="contributions-heading">
          <h3 id="contributions-heading" className="mb-2 text-xs font-semibold uppercase tracking-wide text-subtle">Contributions for review ({doc.collaboratorDrafts.length})</h3>
          {doc.collaboratorDrafts.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">Contributors’ work appears here when they save a separate draft.</p>
          ) : (
            <ul className="space-y-3">
              {doc.collaboratorDrafts.map((draft) => {
                const contributor = get(draft.staffId);
                return (
                  <li key={draft.id} className="rounded-xl border border-border bg-surface-2/40 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        <Avatar name={contributor?.displayName ?? draft.staffId} src={contributor?.avatar} size="xs" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-fg">{contributor?.displayName ?? draft.staffId} · {draft.payload.title}</p>
                          <p className="text-xs text-muted">Saved {new Date(draft.updatedAt).toLocaleString()}</p>
                        </div>
                      </div>
                      <Badge tone={draft.conflicted ? "danger" : "info"} size="sm">
                        {draft.conflicted ? "Conflict · author copy changed" : "Ready for review"}
                      </Badge>
                    </div>
                    {draft.conflicted ? (
                      <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-warning/30 bg-warning/5 px-3 py-2 text-xs text-muted">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden="true" />
                        This contribution is preserved, but cannot be accepted over newer author work. Review and reconcile it manually before dismissing it.
                      </p>
                    ) : null}
                    <details className="group mt-3 rounded-lg border border-border bg-surface">
                      <summary className="cursor-pointer list-none px-3 py-2 text-xs font-medium text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent">
                        Review proposed copy
                      </summary>
                      <div className="space-y-3 border-t border-border p-3 text-sm">
                        <p className="text-xs text-muted">{draft.payload.description || "No description"} · /{draft.payload.slug}</p>
                        {doc.type === "resource" ? (
                          <pre className="max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-2 p-3 font-mono text-xs text-fg">{draft.payload.content}</pre>
                        ) : (
                          <div className="max-h-96 space-y-3 overflow-auto">
                            {draft.payload.sections.map((section) => (
                              <section key={section.id} className="rounded-lg bg-surface-2 p-3">
                                <h4 className="font-semibold text-fg">{section.heading}</h4>
                                <pre className="mt-2 whitespace-pre-wrap break-words text-xs text-muted">{section.body}</pre>
                              </section>
                            ))}
                          </div>
                        )}
                      </div>
                    </details>
                    <div className="mt-3 flex flex-wrap justify-end gap-2">
                      <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDismissing(draft.staffId)}>Dismiss draft</Button>
                      <Button variant="primary" size="sm" disabled={busy || draft.conflicted} onClick={() => void run(() => documentsAdminService.acceptCollaboratorDraft(doc.id, draft.staffId), "Contribution accepted into the author draft")}>
                        Accept into author draft
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      ) : null}

      {canManage ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4 sm:flex-row sm:items-center">
          <StaffSelect
            value={adding}
            onChange={setAdding}
            exclude={[doc.authorId, ...doc.collaborators.map((collaborator) => collaborator.staffId)]}
            includeNone
            noneLabel="Choose a staff member…"
            ariaLabel="Choose a collaborator to add"
            className="flex-1"
          />
          <Button
            variant="secondary"
            size="sm"
            leftIcon={<UserPlus className="h-4 w-4" />}
            disabled={!adding || busy}
            onClick={() => void run(() => documentsAdminService.addCollaborator(doc.id, adding), "Collaboration invitation sent").then(() => setAdding(""))}
          >
            Invite contributor
          </Button>
        </div>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        tone="danger"
        confirmLabel="Remove contributor"
        title="Remove this contributor?"
        description="They will lose access and any unreviewed separate draft will be discarded. Published versions and audit history remain."
        onConfirm={async () => {
          const id = removing;
          setRemoving(null);
          if (id) await run(() => documentsAdminService.removeCollaborator(doc.id, id), "Contributor removed");
        }}
      />
      <ConfirmDialog
        open={dismissing !== null}
        onClose={() => setDismissing(null)}
        tone="warning"
        confirmLabel="Dismiss contribution"
        title="Dismiss this contribution?"
        description="The separate contributor draft will be removed. The published version and author copy will not change."
        onConfirm={async () => {
          const id = dismissing;
          setDismissing(null);
          if (id) await run(() => documentsAdminService.dismissCollaboratorDraft(doc.id, id), "Contribution dismissed");
        }}
      />
    </div>
  );
}
