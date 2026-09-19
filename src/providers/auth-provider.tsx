"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { PermissionOverride, Role, StaffMember } from "@/lib/types";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { hasPermission, setPermissionOverrides, type Permission } from "@/lib/permissions";
import { AuthError } from "@/lib/auth-error";
import { auditService, authService, permissionsService, staffService, subscribeToChanges } from "@/services";
import { clearLegacyClientAuthStorage, mergeProfile, apiStartImpersonation, apiStopImpersonation, type ApiUser } from "@/services/api/auth";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

/**
 * Server-verified session snapshot (production). Built by the (portal) layout at request
 * time so the first client render is already authenticated — no "validating token" flash.
 */
export interface AuthBootstrap {
  user: ApiUser;
  impersonating: ApiUser | null;
}

interface AuthContextValue {
  /** The identity the portal is currently rendering (impersonated, if impersonating). */
  user: StaffMember | null;
  /** The account that actually signed in. */
  realUser: StaffMember | null;
  status: AuthStatus;
  login(identifier: string, password: string, remember: boolean): Promise<StaffMember>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  can(permission: Permission): boolean;
  canAny(permissions: Permission[]): boolean;
  demoRole: Role | null;
  setDemoRole(role: Role | null): Promise<void>;
  updateProfile(patch: Partial<Pick<StaffMember, "displayName" | "pronouns" | "bio" | "timezone" | "birthdayVisible" | "avatar" | "banner">>): Promise<void>;

  /* Impersonation (read-only) */
  impersonating: StaffMember | null;
  startImpersonation(staffId: string): Promise<void>;
  stopImpersonation(): Promise<void>;
  readOnly: boolean;

  /* Session lifetime */
  sessionExpiresAt: string | null;
  tokenVersion: number | null;
  secondsRemaining: number | null;
  extendSession(): Promise<void>;

  /* Permission overrides */
  overrides: PermissionOverride[];
  reloadOverrides(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Synchronous identity derivation from a server bootstrap payload. */
function bootstrapUser(bootstrap: AuthBootstrap): { realUser: StaffMember; impersonating: StaffMember | null } {
  const realUser = mergeProfile(null, bootstrap.user, bootstrap.user.tokenExpiresAt ?? null);
  const impersonating = bootstrap.impersonating ? mergeProfile(null, bootstrap.impersonating, null) : null;
  return { realUser, impersonating };
}

export function AuthProvider({
  children,
  bootstrap = null,
  autoValidate = true,
}: {
  children: ReactNode;
  /** Production: server-verified session snapshot for this request (skips the loading state). */
  bootstrap?: AuthBootstrap | null;
  /** Demo: validate the local mock session on mount. Login sets this false in production. */
  autoValidate?: boolean;
}) {
  const initial = useMemo(() => (bootstrap ? bootstrapUser(bootstrap) : null), [bootstrap]);
  const [realUser, setRealUser] = useState<StaffMember | null>(initial?.realUser ?? null);
  const [status, setStatus] = useState<AuthStatus>(initial ? "authenticated" : autoValidate ? "loading" : "unauthenticated");
  const [demoRole, setDemoRoleState] = useState<Role | null>(null);
  const [impersonating, setImpersonating] = useState<StaffMember | null>(initial?.impersonating ?? null);
  const [overrides, setOverrides] = useState<PermissionOverride[]>([]);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(initial ? (bootstrap?.user.tokenExpiresAt ?? null) : null);
  const [tokenVersion, setTokenVersion] = useState<number | null>(initial ? (bootstrap?.user.tokenVersion ?? null) : null);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);

  const user = impersonating ?? realUser;

  /* Production: drop stale Phase 1 client-side auth artifacts once. */
  useEffect(() => {
    if (IS_PRODUCTION) clearLegacyClientAuthStorage();
  }, []);

  const reloadOverrides = useCallback(async () => {
    try {
      const list = await permissionsService.list();
      setOverrides(list);
      setPermissionOverrides(list);
    } catch {
      /* overrides are optional */
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const current = await authService.getCurrentUser();
      setRealUser(current);
      setStatus(current ? "authenticated" : "unauthenticated");
      setDemoRoleState(authService.getDemoRole());
      const session = authService.getSession();
      setSessionExpiresAt(session?.expiresAt ?? null);
      setTokenVersion(session?.tokenVersion ?? current?.account.tokenVersion ?? null);
    } catch (e) {
      if (e instanceof AuthError && (e.code === "account_disabled" || e.code === "account_terminated")) {
        setRealUser(null);
        setStatus("unauthenticated");
        throw e;
      }
      setRealUser(null);
      setStatus("unauthenticated");
    }
  }, []);

  // Session bootstrap already happened server-side in production; only the demo mock
  // session needs client-side validation on mount.
  useEffect(() => {
    if (!initial && autoValidate) void refresh().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (status === "authenticated") void reloadOverrides();
  }, [status, reloadOverrides]);

  useEffect(() => subscribeToChanges(() => void reloadOverrides()), [reloadOverrides]);

  /* Session countdown + hard expiry. */
  useEffect(() => {
    if (!sessionExpiresAt) {
      setSecondsRemaining(null);
      return;
    }
    const tick = () => {
      const left = Math.max(0, Math.round((new Date(sessionExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsRemaining(left);
      if (left === 0 && realUser) void authService.logout().then(() => setStatus("unauthenticated"));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [sessionExpiresAt, realUser]);

  const login = useCallback(async (identifier: string, password: string, remember: boolean) => {
    const u = await authService.login(identifier, password, remember);
    setRealUser(u);
    setImpersonating(null);
    setStatus("authenticated");
    setDemoRoleState(authService.getDemoRole());
    const session = authService.getSession();
    setSessionExpiresAt(session?.expiresAt ?? null);
    setTokenVersion(session?.tokenVersion ?? u.account.tokenVersion);
    return u;
  }, []);

  const logout = useCallback(async () => {
    await authService.logout();
    setRealUser(null);
    setImpersonating(null);
    setDemoRoleState(null);
    setSessionExpiresAt(null);
    setStatus("unauthenticated");
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
  }, []);

  const setDemoRole = useCallback(
    async (role: Role | null) => {
      await authService.setDemoRole(role);
      await refresh();
    },
    [refresh],
  );

  const updateProfile = useCallback(
    async (patch: Partial<Pick<StaffMember, "displayName" | "pronouns" | "bio" | "timezone" | "birthdayVisible" | "avatar" | "banner">>) => {
      if (!realUser) return;
      const updated = await authService.updateProfile(realUser.id, patch);
      setRealUser(updated);
    },
    [realUser],
  );

  const startImpersonation = useCallback(
    async (staffId: string) => {
      if (!realUser) return;
      if (IS_PRODUCTION) {
        // Server-side authorization (rank, target lookup) + signed marker cookie + audit.
        const target = await apiStartImpersonation(staffId);
        setImpersonating(mergeProfile(null, target, null));
        return;
      }
      const target = await staffService.getById(staffId);
      if (!target) throw new Error("Staff member not found.");
      setImpersonating(target);
      if (typeof window !== "undefined") window.localStorage.setItem(APP_CONFIG.storage.impersonation, staffId);
      await auditService.record({ actorId: realUser.id, action: "auth.impersonate", targetType: "staff", targetId: staffId, severity: "critical", summary: `Started read-only impersonation of ${target.displayName}`, impersonating: staffId });
    },
    [realUser],
  );

  const stopImpersonation = useCallback(async () => {
    if (!realUser || !impersonating) return;
    if (IS_PRODUCTION) {
      await apiStopImpersonation();
      setImpersonating(null);
      return;
    }
    await auditService.record({ actorId: realUser.id, action: "auth.impersonate_end", targetType: "staff", targetId: impersonating.id, severity: "notice", summary: `Ended impersonation of ${impersonating.displayName}` });
    setImpersonating(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
  }, [realUser, impersonating]);

  /* Restore a demo impersonation session across reloads (production uses the server cookie,
     delivered via the bootstrap payload instead). */
  useEffect(() => {
    if (IS_PRODUCTION) return;
    if (status !== "authenticated" || !realUser || !APP_CONFIG.features.impersonation) return;
    const saved = typeof window !== "undefined" ? window.localStorage.getItem(APP_CONFIG.storage.impersonation) : null;
    if (!saved || saved === impersonating?.id) return;
    if (!hasPermission(realUser, "view:impersonation")) return;
    void staffService.getById(saved).then((t) => t && setImpersonating(t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, realUser]);

  const can = useCallback(
    (permission: Permission) => {
      if (!user) return false;
      const base = hasPermission(user, permission);
      if (!impersonating) return base;
      // Impersonation is strictly read-only.
      if (permission.startsWith("manage:")) return false;
      if (permission === "view:impersonation") return false;
      if (permission === "view:sensitive_info" && realUser?.role !== "owner") return false;
      return base;
    },
    [user, impersonating, realUser],
  );

  const canAny = useCallback((permissions: Permission[]) => permissions.some((p) => can(p)), [can]);

  const extendSession = useCallback(async () => {
    const next = await authService.extendSession();
    if (next) {
      setSessionExpiresAt(next.expiresAt);
      setTokenVersion(next.tokenVersion);
    } else {
      // The server refused renewal (expired/revoked) — re-validate so the guard signs out.
      await refresh();
    }
  }, [refresh]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user, realUser, status, login, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile,
      impersonating, startImpersonation, stopImpersonation, readOnly: !!impersonating,
      sessionExpiresAt, tokenVersion, secondsRemaining, extendSession, overrides, reloadOverrides,
    }),
    [user, realUser, status, login, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile, impersonating, startImpersonation, stopImpersonation, sessionExpiresAt, tokenVersion, secondsRemaining, extendSession, overrides, reloadOverrides],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/** Convenience for pages that only render when authenticated. */
export function useCurrentUser(): StaffMember {
  const { user } = useAuth();
  if (!user) throw new Error("useCurrentUser requires an authenticated session");
  return user;
}
