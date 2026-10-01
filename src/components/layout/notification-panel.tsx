"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Cake, CheckCheck, ClipboardList, FileText, GraduationCap, Inbox, KeyRound, Megaphone, Sparkles, TriangleAlert, TrendingUp } from "lucide-react";
import type { NotificationType } from "@/lib/types";
import { cn, formatRelative } from "@/lib/utils";
import { useNotifications } from "@/providers/notifications-provider";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/feedback";

export const NOTIFICATION_ICONS: Record<NotificationType, { icon: typeof Bell; cls: string }> = {
  evaluation: { icon: ClipboardList, cls: "bg-violet-500/15 text-violet-500" },
  evaluation_reminder: { icon: ClipboardList, cls: "bg-amber-500/15 text-amber-500" },
  announcement: { icon: Megaphone, cls: "bg-sky-500/15 text-sky-500" },
  training: { icon: GraduationCap, cls: "bg-emerald-500/15 text-emerald-500" },
  birthday: { icon: Cake, cls: "bg-pink-500/15 text-pink-500" },
  promotion: { icon: TrendingUp, cls: "bg-fuchsia-500/15 text-fuchsia-500" },
  request: { icon: Inbox, cls: "bg-cyan-500/15 text-cyan-500" },
  warning: { icon: TriangleAlert, cls: "bg-orange-500/15 text-orange-500" },
  security: { icon: KeyRound, cls: "bg-red-500/15 text-red-500" },
  document: { icon: FileText, cls: "bg-emerald-500/15 text-emerald-500" },
  application: { icon: ClipboardList, cls: "bg-violet-500/15 text-violet-500" },
  system: { icon: Sparkles, cls: "bg-zinc-500/15 text-zinc-500" },
};

export function NotificationPanel() {
  const { notifications, unreadCount, loading, error, reload, markAllRead, markRead } = useNotifications();
  const router = useRouter();
  const shown = notifications.slice(0, 6);

  return (
    <div>
      <div className="flex items-center justify-between px-3 pb-2 pt-2">
        <p className="text-sm font-semibold text-fg">
          Notifications {unreadCount > 0 && <span className="ml-1 rounded-md bg-accent/15 px-1.5 py-0.5 text-[11px] font-semibold text-accent">{unreadCount} new</span>}
        </p>
        {unreadCount > 0 && (
          <Button size="xs" variant="ghost" leftIcon={<CheckCheck className="h-3.5 w-3.5" />} onClick={() => void markAllRead()}>Mark all read</Button>
        )}
      </div>
      {error && (
        <ErrorState compact title="Notifications unavailable" description={error} onRetry={() => void reload()} className="mx-2 my-3" />
      )}
      {!error && loading && shown.length === 0 && (
        <div role="status" className="px-3 py-10 text-center text-sm text-muted">Loading notifications…</div>
      )}
      {!error && !loading && shown.length === 0 && (
        <div className="px-3 py-10 text-center">
          <Bell className="mx-auto h-6 w-6 text-subtle" />
          <p className="mt-2 text-sm font-medium text-fg">You’re all caught up</p>
          <p className="text-xs text-muted">New notifications will appear here.</p>
        </div>
      )}
      {shown.length > 0 && (
        <ul className="space-y-0.5">
          {shown.map((n) => {
            const meta = NOTIFICATION_ICONS[n.type];
            const Icon = meta.icon;
            return (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (n.read) {
                      if (n.href) router.push(n.href);
                      return;
                    }
                    void markRead(n.id).then((confirmed) => {
                      if (confirmed && n.href) router.push(n.href);
                    });
                  }}
                  className={cn("flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition hover:bg-surface-2", !n.read && "bg-accent/5")}
                >
                  <span className={cn("mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-lg", meta.cls)}>
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className={cn("truncate text-sm", n.read ? "font-medium text-fg" : "font-semibold text-fg")}>{n.title}</span>
                      {!n.read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-label="Unread" />}
                    </span>
                    <span className="mt-0.5 line-clamp-2 block text-xs leading-5 text-muted">{n.body}</span>
                    <span className="mt-1 block text-[11px] text-subtle">{formatRelative(n.createdAt)}</span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="mt-1 border-t border-border pt-1.5">
        <Link href="/dashboard/notifications" className="block rounded-xl px-3 py-2 text-center text-sm font-medium text-accent transition hover:bg-surface-2">
          View all notifications
        </Link>
      </div>
    </div>
  );
}
