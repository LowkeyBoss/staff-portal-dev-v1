"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Notification } from "@/lib/types";
import { notificationService, subscribeToChanges } from "@/services";
import { useAuth } from "./auth-provider";

interface NotificationsContextValue {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  reload(): Promise<void>;
  markRead(id: string): Promise<void>;
  markAllRead(): Promise<void>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [loading, setLoading] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const reload = useCallback(async () => {
    if (!userId) {
      setNotifications([]);
      return;
    }
    setLoading(true);
    try {
      setNotifications(await notificationService.list(userId));
    } catch {
      setNotifications([]); // No sample-data fallback when production integration is unavailable.
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial notifications are loaded after the account identity is available.
    void reload();
  }, [reload]);

  // Refresh (debounced) whenever the data layer reports a mutation.
  useEffect(() => {
    return subscribeToChanges(() => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 400);
    });
  }, [reload]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((n) => n.map((x) => (x.id === id ? { ...x, read: true } : x)));
    await notificationService.markRead(id);
  }, []);

  const markAllRead = useCallback(async () => {
    if (!userId) return;
    setNotifications((n) => n.map((x) => ({ ...x, read: true })));
    await notificationService.markAllRead(userId);
  }, [userId]);

  const value = useMemo(
    () => ({ notifications, unreadCount: notifications.filter((n) => !n.read).length, loading, reload, markRead, markAllRead }),
    [notifications, loading, reload, markRead, markAllRead],
  );
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
}
