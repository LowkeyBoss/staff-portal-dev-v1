"use client";

import { useState } from "react";
import { UserPlus, Users, X } from "lucide-react";
import { documentsAdminService } from "@/services";
import type { PortalDocument } from "@/lib/documents";
import { useStaffDirectory } from "@/hooks/use-staff";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { ConfirmDialog } from "@/components/ui/modal";
import { StaffSelect } from "./staff-select";

/**
 * Collaborator management for one document.
 *
 * Collaborators may edit the working draft. Publishing always stays with the
 * author, which is why the role column is read-only: the server fixes every
 * collaborator as an editor and rejects attempts to escalate.
 */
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
  const toast = useToast();
  const [adding, setAdding] = useState("");
  const [removing, setRemoving] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const author = get(doc.authorId);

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
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-surface-2/50 p-3.5">
        <div className="flex min-w-0 items-center gap-3">
          <Avatar name={author?.displayName ?? "Staff"} src={author?.avatar} size="sm" />
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold text-fg">{author?.displayName ?? doc.authorId}</p>
            <p className="text-xs text-muted">Author · only they can publish</p>
          </div>
        </div>
        <Badge tone="accent" size="sm">Owner</Badge>
      </div>

      <div>
        <p className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-subtle">
          <Users className="h-3.5 w-3.5" aria-hidden="true" />
          Collaborators ({doc.collaborators.length})
        </p>
        {doc.collaborators.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-sm text-muted">
            No collaborators yet. Collaborators can edit the draft but cannot publish it.
          </p>
        ) : (
          <ul className="space-y-2">
            {doc.collaborators.map((c) => {
              const member = get(c.staffId);
              return (
                <li key={c.id} className="flex items-center justify-between gap-3 rounded-xl border border-border p-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <Avatar name={member?.displayName ?? c.staffId} src={member?.avatar} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-fg">{member?.displayName ?? c.staffId}</p>
                      <p className="text-xs text-muted">Editor · added by {get(c.addedBy)?.displayName ?? "a manager"}</p>
                    </div>
                  </div>
                  {canManage ? (
                    <Button variant="ghost" size="icon-sm" aria-label={`Remove ${member?.displayName ?? c.staffId}`} onClick={() => setRemoving(c.staffId)} disabled={busy}>
                      <X className="h-4 w-4" />
                    </Button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canManage ? (
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <StaffSelect
            value={adding}
            onChange={setAdding}
            exclude={[doc.authorId, ...doc.collaborators.map((c) => c.staffId)]}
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
            onClick={() => void run(() => documentsAdminService.addCollaborator(doc.id, adding), "Collaborator added").then(() => setAdding(""))}
          >
            Add collaborator
          </Button>
        </div>
      ) : (
        <p className="text-xs text-muted">Only the author can add or remove collaborators on this document.</p>
      )}

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        tone="danger"
        confirmLabel="Remove collaborator"
        title="Remove this collaborator?"
        description="They will no longer be able to edit this draft. Their past edits stay in the version history."
        onConfirm={async () => {
          const id = removing;
          setRemoving(null);
          if (id) await run(() => documentsAdminService.removeCollaborator(doc.id, id), "Collaborator removed");
        }}
      />
    </div>
  );
}
