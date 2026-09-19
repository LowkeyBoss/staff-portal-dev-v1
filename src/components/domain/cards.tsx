"use client";

import Link from "next/link";
import { useState } from "react";
import { Bookmark, BookmarkCheck, Clock, Pin } from "lucide-react";
import type { Announcement, Resource, StaffMember } from "@/lib/types";
import { RESOURCE_CATEGORY_META } from "@/data/knowledge";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Markdown } from "@/components/ui/markdown";
import { PriorityBadge, ToneChip } from "./badges";
import { MetaIcon } from "@/components/ui/icon";

export function ResourceCard({ resource, author, favorite, onToggleFavorite }: { resource: Resource; author?: StaffMember | null; favorite: boolean; onToggleFavorite(): void }) {
  const cat = RESOURCE_CATEGORY_META[resource.category];
  return (
    <article className="card-hover group relative flex h-full flex-col rounded-2xl border border-border bg-surface p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <ToneChip color={cat.hex} icon={cat.icon} size="sm">{cat.label}</ToneChip>
        <button
          type="button"
          onClick={(e) => {
            e.preventDefault();
            onToggleFavorite();
          }}
          aria-pressed={favorite}
          aria-label={favorite ? "Remove bookmark" : "Bookmark resource"}
          className={cn("-mr-1.5 -mt-1.5 rounded-lg p-1.5 transition hover:bg-surface-2", favorite ? "text-accent" : "text-subtle hover:text-fg")}
        >
          {favorite ? <BookmarkCheck className="h-4.5 w-4.5" /> : <Bookmark className="h-4.5 w-4.5" />}
        </button>
      </div>
      <Link href={`/dashboard/resources/${resource.slug}`} className="mt-3 flex-1 focus-visible:outline-none">
        <h3 className="text-base font-semibold text-fg transition-colors group-hover:text-accent">{resource.title}</h3>
        <p className="mt-1 line-clamp-2 text-sm leading-6 text-muted">{resource.description}</p>
      </Link>
      <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-subtle">
        <span className="flex min-w-0 items-center gap-1.5">
          {author && <Avatar name={author.displayName} src={author.avatar} size="xs" rank={author.role} />}
          <span className="truncate">{author?.displayName ?? "Staff"}</span>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" />{resource.readTime} min</span>
          <span>v{resource.version}</span>
          <span>{formatDate(resource.updatedAt, "short")}</span>
        </span>
      </div>
    </article>
  );
}

export function AnnouncementCard({ announcement, author, read, onMarkRead, compact, defaultExpanded }: { announcement: Announcement; author?: StaffMember | null; read: boolean; onMarkRead?(): void; compact?: boolean; defaultExpanded?: boolean }) {
  const [expanded, setExpanded] = useState(defaultExpanded ?? false);
  const urgent = announcement.priority === "urgent";
  return (
    <article className={cn("card-hover relative overflow-hidden rounded-2xl border bg-surface shadow-card", read ? "border-border" : "border-accent/35 ring-1 ring-accent/15", urgent && !read && "border-red-500/45 ring-red-500/20")}>
      {!read && <span className={cn("absolute inset-y-0 left-0 w-1", urgent ? "bg-red-500" : "bg-brand")} aria-hidden />}
      <div className={cn("p-5", compact && "p-4")}>
        <div className="flex flex-wrap items-center gap-2">
          <PriorityBadge priority={announcement.priority} />
          {announcement.pinned && <Badge tone="neutral" size="sm"><Pin className="h-3 w-3" />Pinned</Badge>}
          {!read && <Badge tone="accent" size="sm">New</Badge>}
          <span className="ml-auto text-xs text-subtle" title={formatDate(announcement.createdAt, "long")}>{formatRelative(announcement.createdAt)}</span>
        </div>
        <h3 className={cn("mt-2.5 font-semibold text-fg", compact ? "text-[15px]" : "text-lg")}>{announcement.title}</h3>
        <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
          {author && <Avatar name={author.displayName} src={author.avatar} size="xs" rank={author.role} />}
          <span>{author?.displayName ?? "Staff"}</span>
          <span aria-hidden>·</span>
          <span>{formatDate(announcement.createdAt, "long")}</span>
        </div>
        {expanded ? (
          <Markdown content={announcement.content} className="mt-3 [&_p]:my-2 [&_p]:text-sm [&_li]:text-sm [&_ul]:my-2" />
        ) : (
          <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted">{announcement.content.replace(/[#*`>\-]/g, "").replace(/\n+/g, " ")}</p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button size="xs" variant="ghost" onClick={() => setExpanded((e) => !e)} aria-expanded={expanded}>
            {expanded ? "Show less" : "Read more"}
          </Button>
          {!read && onMarkRead && (
            <Button size="xs" variant="subtle" onClick={onMarkRead}>Mark as read</Button>
          )}
        </div>
      </div>
    </article>
  );
}
