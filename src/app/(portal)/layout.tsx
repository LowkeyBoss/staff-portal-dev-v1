import type { ReactNode } from "react";
import { AuthProvider } from "@/providers/auth-provider";
import { NotificationsProvider } from "@/providers/notifications-provider";
import { AppShell } from "@/components/layout/app-shell";

/**
 * Persistent dashboard shell. Authentication is validated by the external API
 * from the client using its HttpOnly cookie; until that request succeeds,
 * AppShell renders only the existing loading state. Every data/mutation request
 * is separately checked by the backend, so this layout is not an authorization
 * boundary.
 */
export default function PortalLayout({ children }: { children: ReactNode }) {
  return (
    <AuthProvider dashboardAppearance>
      <NotificationsProvider>
        <AppShell>{children}</AppShell>
      </NotificationsProvider>
    </AuthProvider>
  );
}
