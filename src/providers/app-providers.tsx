"use client";

import { useEffect, type ReactNode } from "react";
import { subscribeToChanges } from "@/services";
import { invalidateAsyncCache } from "@/hooks/use-async";
import { ThemeProvider } from "./theme-provider";
import { ToastProvider } from "@/components/ui/toast";

/**
 * Root-level providers shared by EVERY route, including public ones (login, not-found).
 *
 * AuthProvider and NotificationsProvider intentionally live one level down, in the
 * authenticated (portal) layout: public routes must not initialize protected-session
 * state or account appearance. The portal activates it only after auth is verified.
 */
export function AppProviders({ children }: { children: ReactNode }) {
  // Any mutation in the service layer clears the navigation cache so the next
  // page render revalidates instead of showing stale data.
  useEffect(() => subscribeToChanges(() => invalidateAsyncCache()), []);

  return (
    <ThemeProvider>
      <ToastProvider>{children}</ToastProvider>
    </ThemeProvider>
  );
}
