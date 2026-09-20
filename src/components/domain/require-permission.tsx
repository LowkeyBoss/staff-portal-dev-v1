"use client";

import type { ReactNode } from "react";
import { ShieldOff } from "lucide-react";
import type { Permission } from "@/lib/permissions";
import { useAuth } from "@/providers/auth-provider";
import { EmptyState } from "@/components/ui/feedback";
import { LinkButton } from "@/components/ui/button";

/**
 * Route-level guard. Hiding navigation is not authorization — every protected page
 * also renders through this gate (and the backend must enforce it again server-side).
 */
/**
 * Gate a control by permission.
 * - `mode="hide"` (default) removes it entirely.
 * - `mode="disable"` renders it visible but inert, matching the "can see but cannot use"
 *   distinction enforced by the Global Permissions Manager.
 */
export function Can({ permission, mode = "hide", reason, children }: { permission: Permission | Permission[]; mode?: "hide" | "disable"; reason?: string; children: ReactNode }) {
  const { can, canAny } = useAuth();
  const allowed = Array.isArray(permission) ? canAny(permission) : can(permission);
  if (allowed) return <>{children}</>;
  if (mode === "hide") return null;
  return (
    <span className="pointer-events-none inline-flex cursor-not-allowed opacity-45" aria-disabled title={reason ?? "You don't have permission to use this."}>
      {children}
    </span>
  );
}

export function RequirePermission({ permission, children, fallback }: { permission: Permission | Permission[]; children: ReactNode; fallback?: ReactNode }) {
  const { can, canAny } = useAuth();
  const allowed = Array.isArray(permission) ? canAny(permission) : can(permission);
  if (allowed) return <>{children}</>;
  return (
    <>
      {fallback ?? (
        <EmptyState
          icon={ShieldOff}
          title="This area is restricted"
          description="Your current effective permissions do not include access to this section. If you think that's a mistake, contact an administrator."
          action={<LinkButton href="/dashboard" variant="primary">Back to dashboard</LinkButton>}
          className="mt-10"
        />
      )}
    </>
  );
}
