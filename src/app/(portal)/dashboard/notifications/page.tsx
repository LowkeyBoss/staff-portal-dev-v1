"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Bell, CheckCheck } from "lucide-react";
import { cn, formatRelative } from "@/lib/utils";
import { useNotifications } from "@/providers/notifications-provider";
import { PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { FilterChips } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { NOTIFICATION_ICONS } from "@/components/layout/notification-panel";
import { RequirePermission } from "@/components/domain/require-permission";

type Filter = "all" | "unread";

export default function NotificationsPage() {
  return (
    <RequirePermission permission="view:notifications">
      <Notifications />
    </RequirePermission>
  );
}

function Notifications() {
  const { notifications, unreadCount, loading, error, reload, markRead, markAllRead } = useNotifications();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>("all");
  const list = notifications.filter((n) => filter === "all" || !n.read);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="You" title="Notifications" description="Evaluations, announcements, training, birthdays, promotions and request updates." actions={unreadCount > 0 ? <Button variant="secondary" leftIcon={<CheckCheck className="h-4 w-4" />} onClick={() => void markAllRead()}>Mark all read</Button> : undefined} />
      <FilterChips<Filter> className="mb-5" ariaLabel="Filter notifications" value={filter} onChange={(v) => setFilter(v)} options={[{ value: "all", label: "All", count: notifications.length }, { value: "unread", label: "Unread", count: unreadCount }]} />
      {error && <ErrorState title="Notifications unavailable" description={error} onRetry={() => void reload()} className="mb-5" />}
      {!error && loading && notifications.length === 0 && <SkeletonList rows={6} />}
      {!error && !loading && list.length === 0 && (
        <EmptyState icon={Bell} title={filter === "unread" ? "You're all caught up" : "No notifications yet"} description="New notifications will appear here as things happen across the team." />
      )}
      {list.length > 0 && (
        <ul className="stagger space-y-2">
          {list.map((n) => {
            const meta = NOTIFICATION_ICONS[n.type];
            const Icon = meta.icon;
            const inner = (
              <>
                <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", meta.cls)}><Icon className="h-4.5 w-4.5" /></span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2"><span className={cn("text-sm text-fg", n.read ? "font-medium" : "font-semibold")}>{n.title}</span>{!n.read && <span className="h-1.5 w-1.5 rounded-full bg-accent" aria-label="Unread" />}</span>
                  <span className="mt-0.5 block text-sm leading-5 text-muted">{n.body}</span>
                  <span className="mt-1 block text-xs text-subtle">{formatRelative(n.createdAt)}</span>
                </span>
              </>
            );
            const cls = cn("flex w-full items-start gap-3 rounded-2xl border bg-surface p-4 text-left shadow-card transition hover:bg-surface-2", n.read ? "border-border" : "border-accent/30");
            const href = n.href;
            return (
              <li key={n.id}>
                {href ? (
                  <Link href={href} onClick={(event) => {
                    if (!n.read) {
                      event.preventDefault();
                      void markRead(n.id).then((confirmed) => { if (confirmed) router.push(href); });
                    }
                  }} className={cls}>{inner}</Link>
                ) : (
                  <button type="button" onClick={() => void markRead(n.id)} className={cls}>{inner}</button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
