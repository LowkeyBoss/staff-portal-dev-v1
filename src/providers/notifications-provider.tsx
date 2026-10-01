"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { Notification } from "@/lib/types";
import { notificationService, subscribeToChanges } from "@/services";
import { useAuth } from "./auth-provider";

interface NotificationsContextValue {
  notifications: Notification[];
  unreadCount: number;
  loading: boolean;
  error: string | null;
  reload(): Promise<boolean>;
  markRead(id: string): Promise<boolean>;
  markAllRead(): Promise<boolean>;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(null);

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Notifications could not be loaded. Try again.";
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const userId = user?.id ?? null;
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [notificationsOwnerId, setNotificationsOwnerId] = useState<string | null>(userId);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<{ userId: string | null; message: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const requestSequence = useRef(0);

  const reload = useCallback(async (): Promise<boolean> => {
    const request = ++requestSequence.current;
    if (!userId) {
      setNotifications([]);
      setNotificationsOwnerId(null);
      setLoadError(null);
      setLoading(false);
      return false;
    }
    setLoading(true);
    try {
      const next = await notificationService.list(userId);
      if (request !== requestSequence.current) return false;
      setNotifications(next);
      setNotificationsOwnerId(userId);
      setLoadError(null);
      return true;
    } catch (cause) {
      if (request !== requestSequence.current) return false;
      // Keep any previously loaded data, but never turn a failed read into an empty state.
      setLoadError({ userId, message: errorMessage(cause) });
      return false;
    } finally {
      if (request === requestSequence.current) setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial notifications are loaded after the account identity is available.
    void reload();
  }, [reload]);

  useEffect(() => {
    return subscribeToChanges(() => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void reload(), 400);
    });
  }, [reload]);

  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current);
    requestSequence.current++;
  }, []);

  const markRead = useCallback(async (id: string): Promise<boolean> => {
    if (!userId) return false;
    try {
      await notificationService.markRead(id);
      // Re-read only after the backend confirms the mutation. No optimistic state
      // change can make a failed or ambiguous write look successful.
      return await reload();
    } catch (cause) {
      setLoadError({ userId, message: errorMessage(cause) });
      return false;
    }
  }, [userId, reload]);

  const markAllRead = useCallback(async (): Promise<boolean> => {
    if (!userId) return false;
    try {
      await notificationService.markAllRead(userId);
      return await reload();
    } catch (cause) {
      setLoadError({ userId, message: errorMessage(cause) });
      return false;
    }
  }, [userId, reload]);

  const value = useMemo(() => {
    const sameAccount = notificationsOwnerId === userId;
    const visibleNotifications = sameAccount ? notifications : [];
    const visibleError = loadError?.userId === userId ? loadError.message : null;
    return {
      notifications: visibleNotifications,
      unreadCount: visibleNotifications.filter((n) => !n.read).length,
      loading: loading || (userId !== null && !sameAccount),
      error: visibleError,
      reload,
      markRead,
      markAllRead,
    };
  }, [notifications, notificationsOwnerId, userId, loading, loadError, reload, markRead, markAllRead]);
  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications(): NotificationsContextValue {
  const ctx = useContext(NotificationsContext);
  if (!ctx) throw new Error("useNotifications must be used within NotificationsProvider");
  return ctx;
}
