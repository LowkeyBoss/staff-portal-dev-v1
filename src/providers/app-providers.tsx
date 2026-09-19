"use client";

import { useEffect, type ReactNode } from "react";
import { subscribeToChanges } from "@/services";
import { invalidateAsyncCache } from "@/hooks/use-async";
import { ThemeProvider } from "./theme-provider";
import { AuthProvider } from "./auth-provider";
import { NotificationsProvider } from "./notifications-provider";
import { ToastProvider } from "@/components/ui/toast";

export function AppProviders({ children }: { children: ReactNode }) {
  // Any mutation in the service layer clears the navigation cache so the next
  // page render revalidates instead of showing stale data.
  useEffect(() => subscribeToChanges(() => invalidateAsyncCache()), []);

  return (
    <ThemeProvider>
      <ToastProvider>
        <AuthProvider>
          <NotificationsProvider>{children}</NotificationsProvider>
        </AuthProvider>
      </ToastProvider>
    </ThemeProvider>
  );
}
