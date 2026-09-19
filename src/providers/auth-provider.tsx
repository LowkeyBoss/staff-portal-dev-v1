"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import type { PermissionOverride, Role, StaffMember } from "@/lib/types";
import { APP_CONFIG } from "@/config/app.config";
import { hasAnyPermission, hasPermission, setPermissionOverrides, type Permission } from "@/lib/permissions";
import { AuthError } from "@/lib/auth-error";
import { auditService, authService, permissionsService, staffService, subscribeToChanges } from "@/services";

export type AuthStatus = "loading" | "authenticated" | "unauthenticated";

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

export function AuthProvider({ children }: { children: ReactNode }) {
  const [realUser, setRealUser] = useState<StaffMember | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [demoRole, setDemoRoleState] = useState<Role | null>(null);
  const [impersonating, setImpersonating] = useState<StaffMember | null>(null);
  const [overrides, setOverrides] = useState<PermissionOverride[]>([]);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [tokenVersion, setTokenVersion] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);

  const user = impersonating ?? realUser;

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

  useEffect(() => {
    void refresh().catch(() => undefined);
  }, [refresh]);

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
    await auditService.record({ actorId: realUser.id, action: "auth.impersonate_end", targetType: "staff", targetId: impersonating.id, severity: "notice", summary: `Ended impersonation of ${impersonating.displayName}` });
    setImpersonating(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
  }, [realUser, impersonating]);

  /* Restore an impersonation session across reloads. */
  useEffect(() => {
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
    }
  }, []);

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
