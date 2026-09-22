"use client";

import type { ReactNode } from "react";
import { CalendarDays, Clock, GitBranch } from "lucide-react";
import { Avatar } from "@/components/ui/avatar";
import { cn, formatDate } from "@/lib/utils";

/**
 * One metadata row for both documentation systems.
 *
 * The audit found the handbook and the resource reader had drifted: the same
 * clock icon meant "updated" in one and "read time" in the other, and the
 * version rendered as "Version 3.2" beside "v3.2". Sharing this component is
 * what stops that from happening again.
 *
 *  - person icon  -> author
 *  - calendar     -> last updated
 *  - clock        -> reading time (only ever this)
 *  - branch       -> version
 */
export function DocumentMeta({
  authorName,
  authorAvatar,
  version,
  updatedAt,
  readMinutes,
  extra,
  className,
}: {
  authorName: string;
  authorAvatar?: string | null;
  version: string;
  updatedAt: string;
  readMinutes?: number;
  extra?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-wrap items-center gap-x-5 gap-y-2.5 text-xs text-muted", className)}>
      <span className="flex items-center gap-2">
        <Avatar src={authorAvatar ?? undefined} name={authorName} size="xs" />
        <span>
          By <span className="font-medium text-fg">{authorName}</span>
        </span>
      </span>

      <span className="flex items-center gap-1.5">
        <CalendarDays className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
        Updated {formatDate(updatedAt)}
      </span>

      {readMinutes ? (
        <span className="flex items-center gap-1.5">
          <Clock className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
          {readMinutes} min read
        </span>
      ) : null}

      <span className="flex items-center gap-1.5">
        <GitBranch className="h-3.5 w-3.5 text-subtle" aria-hidden="true" />
        <span className="font-mono tabular-nums">v{version}</span>
      </span>

      {extra}
    </div>
  );
}
