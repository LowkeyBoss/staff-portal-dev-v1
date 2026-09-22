"use client";

import { GripVertical, Users } from "lucide-react";
import type { PortalDocument } from "@/lib/documents";
import { cn, formatDate } from "@/lib/utils";
import { useStaffDirectory } from "@/hooks/use-staff";
import { Avatar } from "@/components/ui/avatar";
import { StatusBadges } from "./document-workbench";

/**
 * One row in a manager's document list: identity, lifecycle status and the
 * metadata the audit asked managers to see at a glance.
 */
export function DocumentListRow({
  doc,
  number,
  active,
  onClick,
  dragHandle,
}: {
  doc: PortalDocument;
  /** Chapter number shown in the handbook organizer. */
  number?: number;
  active?: boolean;
  onClick?: () => void;
  /** When provided, a drag handle is rendered instead of the row being draggable. */
  dragHandle?: React.ReactNode;
}) {
  const { get } = useStaffDirectory();
  const author = get(doc.authorId);

  return (
    <div
      className={cn(
        "flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors motion-reduce:transition-none",
        active ? "border-accent/50 bg-accent/8" : "border-border bg-surface hover:border-border-strong hover:bg-surface-2",
      )}
    >
      {dragHandle ?? null}
      {number !== undefined ? (
        <span className="w-6 shrink-0 text-center font-mono text-[11px] tabular-nums text-subtle">{String(number).padStart(2, "0")}</span>
      ) : null}
      <button type="button" onClick={onClick} className="min-w-0 flex-1 text-left focus-visible:outline-none" aria-label={`Manage ${doc.title}`}>
        <span className="flex flex-wrap items-center gap-2">
          <span className="truncate text-sm font-semibold text-fg">{doc.title}</span>
          <StatusBadges doc={doc} />
        </span>
        <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted">
          <span className="font-mono">v{doc.version}</span>
          <span className="flex items-center gap-1">
            <Avatar name={author?.displayName ?? "Staff"} src={author?.avatar} size="xs" />
            {author?.displayName ?? doc.authorId}
          </span>
          <span>updated {formatDate(doc.updatedAt, "short")}</span>
          <span className="flex items-center gap-1">
            <Users className="h-3 w-3" aria-hidden="true" />
            {doc.collaborators.length}
          </span>
          <span className="text-subtle">/{doc.slug}</span>
        </span>
      </button>
    </div>
  );
}

export { GripVertical };
