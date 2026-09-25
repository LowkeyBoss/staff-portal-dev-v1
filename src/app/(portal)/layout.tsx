import type { ReactNode } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { bootstrapProtectedSession, renewedCookieMaxAgeSeconds, type AuthBootstrapData } from "@/server/bootstrap";
import { AuthProvider } from "@/providers/auth-provider";
import { NotificationsProvider } from "@/providers/notifications-provider";
import { AppShell } from "@/components/layout/app-shell";

/**
 * Persistent portal shell for every authenticated route.
 *
 * Phase 2: in production the session is resolved HERE, server-side, before any HTML is
 * streamed — signature, expiry, token version, session row, idle window and account
 * status. Invalid sessions redirect at the server (preserving the deep link via `next`),
 * valid ones bootstrap the client auth state synchronously, so the first paint is the
 * real shell instead of a "validating token" flash. A lapsed-but-valid session is
 * transparently renewed and the fresh token cookie is set on this very response.
 *
 * Demo/beta keeps the existing client-side mock validation (no bootstrap).
 */
export default async function PortalLayout({ children }: { children: ReactNode }) {
  let bootstrap: AuthBootstrapData | null = null;

  if (IS_PRODUCTION) {
    const headerList = await headers();
    const cookieHeader = headerList.get("cookie");
    const currentPath = headerList.get("x-ph-path") ?? "/dashboard";
    const result = await bootstrapProtectedSession(cookieHeader, currentPath);
    if (result.kind === "redirect") redirect(result.to);
    bootstrap = result.data;

    if (result.renewed) {
      const store = await cookies();
      store.set(APP_CONFIG.auth.cookieName, result.renewed.token, {
        path: "/",
        httpOnly: true,
        sameSite: "lax",
        secure: true,
        maxAge: renewedCookieMaxAgeSeconds(result.renewed),
      });
    }
  }

  return (
    <AuthProvider bootstrap={bootstrap} dashboardAppearance>
      <NotificationsProvider>
        <AppShell>{children}</AppShell>
      </NotificationsProvider>
    </AuthProvider>
  );
}
