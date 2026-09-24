"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PermissionOverride, Role, StaffMember } from "@/lib/types";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { PERMISSION_CATALOG, type PermissionGroup } from "@/config/permissions.catalog";
import { ApiError, loadPermissionSnapshot, type PermissionSnapshot } from "@/services/api/permissions";
import { invalidateAsyncCache } from "@/hooks/use-async";
import { SENSITIVE_PERMISSIONS, evaluatePermission, hasPermission, setPermissionOverrides, type Permission } from "@/lib/permissions";
import { AuthError } from "@/lib/auth-error";
import { type SessionRenewalResult } from "@/lib/session-warning";
import { auditService, authService, permissionsService, staffService, subscribeToChanges } from "@/services";
import { clearLegacyClientAuthStorage, identityFromUser, apiStartImpersonation, apiStopImpersonation, type ApiUser } from "@/services/api/auth";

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
  /**
   * `expiresAt` and `secondsRemaining` as one atomic pair. Consumers MUST read
   * the countdown from here: reading the two values from separate state meant a
   * render could pair a *new* expiry with a *stale* remaining-seconds value,
   * which is what re-opened the expiration dialog right after it was dismissed.
   */
  sessionClock: { expiresAt: string; secondsRemaining: number } | null;
  extendSession(): Promise<SessionRenewalResult>;

  /* Permission overrides */
  permissionCatalog: PermissionGroup[];
  overrides: PermissionOverride[];
  reloadOverrides(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Synchronous identity derivation from a server bootstrap payload. */
function bootstrapUser(bootstrap: AuthBootstrap): { realUser: StaffMember; impersonating: StaffMember | null } {
  const realUser = identityFromUser(bootstrap.user);
  const impersonating = bootstrap.impersonating ? identityFromUser(bootstrap.impersonating) : null;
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
  const [sessionClock, setSessionClock] = useState<{ expiresAt: string; secondsRemaining: number } | null>(null);
  const secondsRemaining = sessionClock?.secondsRemaining ?? null;

  const [permissionSnapshot, setPermissionSnapshot] = useState<PermissionSnapshot | null>(null);
  const [permissionError, setPermissionError] = useState(false);
  const [permissionChecking, setPermissionChecking] = useState(IS_PRODUCTION && !!initial);
  const snapshotRef = useRef<PermissionSnapshot | null>(null);
  const requestSequence = useRef(0);
  const activeCheck = useRef<AbortController | null>(null);
  const user = useMemo(() => {
    const identity = impersonating ?? realUser;
    return identity && IS_PRODUCTION ? { ...identity, effectivePermissions: permissionSnapshot?.permissions ?? [] } : identity;
  }, [impersonating, realUser, permissionSnapshot]);
  const permissionCatalog = useMemo(() => IS_PRODUCTION ? permissionSnapshot?.catalog ?? [] : PERMISSION_CATALOG.map((g) => ({ ...g, items: g.items.filter((p) => !SENSITIVE_PERMISSIONS.includes(p.id) || evaluatePermission(user ? { id: user.id, role: user.role, status: user.account.status } : null, p.id, overrides)) })).filter((g) => g.items.length > 0), [permissionSnapshot, user, overrides]);

  const revalidatePermissions = useCallback(async () => {
    const sequence = ++requestSequence.current;
    activeCheck.current?.abort();
    const controller = new AbortController();
    activeCheck.current = controller;
    setPermissionChecking(true);
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const next = await loadPermissionSnapshot(controller.signal);
      if (sequence !== requestSequence.current) return;
      if (snapshotRef.current?.revision !== next.revision) {
        invalidateAsyncCache();
        snapshotRef.current = next;
        setPermissionSnapshot(next);
        setRealUser(identityFromUser(next.user));
        setImpersonating(next.impersonating ? identityFromUser(next.impersonating) : null);
      }
      setPermissionError(next.invalidImpersonation);
    } catch (error) {
      if (sequence !== requestSequence.current) return;
      setPermissionError(true);
      invalidateAsyncCache();
      if (error instanceof ApiError && error.status === 401) {
        setPermissionSnapshot(null);
        snapshotRef.current = null;
        setRealUser(null);
        setStatus("unauthenticated");
      }
    } finally {
      clearTimeout(timeout);
      if (sequence === requestSequence.current) setPermissionChecking(false);
    }
  }, []);

  useEffect(() => {
    if (!IS_PRODUCTION || status !== "authenticated") return;
    const refreshVisible = () => { if (document.visibilityState === "visible") void revalidatePermissions(); };
    const visibility = () => {
      if (document.visibilityState === "hidden") setPermissionChecking(true);
      else refreshVisible();
    };
    const initialCheck = setTimeout(() => void revalidatePermissions(), 0);
    const sequenceRef = requestSequence;
    const checkRef = activeCheck;
    const timer = setInterval(refreshVisible, 15_000);
    window.addEventListener("focus", refreshVisible);
    window.addEventListener("online", refreshVisible);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      clearTimeout(initialCheck); clearInterval(timer); ++sequenceRef.current; checkRef.current?.abort();
      window.removeEventListener("focus", refreshVisible);
      window.removeEventListener("online", refreshVisible);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [status, revalidatePermissions]);

  // Mask existing content, including portals, while current permissions are checked.
  // Keep mounted state on an unchanged revision; changed revisions remount below.
  useLayoutEffect(() => {
    const masked = IS_PRODUCTION && status === "authenticated" && permissionChecking;
    const focused = masked && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.documentElement.dataset.permissionCheck = String(masked);
    document.body.inert = masked;
    return () => {
      delete document.documentElement.dataset.permissionCheck;
      document.body.inert = false;
      // Unchanged polls must not steal keyboard focus. A removed/restricted control
      // is disconnected after a changed revision and must never regain focus.
      if (focused?.isConnected) focused.focus({ preventScroll: true });
    };
  }, [status, permissionChecking]);

  /* Production: drop stale Phase 1 client-side auth artifacts once. */
  useEffect(() => {
    if (IS_PRODUCTION) clearLegacyClientAuthStorage();
  }, []);

  const reloadOverrides = useCallback(async () => {
    if (IS_PRODUCTION) { await revalidatePermissions(); return; }
    try {
      const list = await permissionsService.list();
      setOverrides(list);
      setPermissionOverrides(list);
    } catch {
      /* Demo-only overrides */
    }
  }, [revalidatePermissions]);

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
    if (!IS_PRODUCTION && status === "authenticated") void reloadOverrides();
  }, [status, reloadOverrides]);

  useEffect(() => subscribeToChanges(() => void reloadOverrides()), [reloadOverrides]);

  /**
   * Session countdown + hard expiry.
   *
   * The expiry and the remaining time are written as a single state object so
   * every consumer sees a consistent pair (see `sessionClock` above). The tick
   * also runs immediately whenever the expiry changes, so a renewal is visible
   * in the very same commit that closes the warning dialog.
   */
  const realUserRef = useRef(realUser);
  useEffect(() => {
    realUserRef.current = realUser;
  }, [realUser]);
  const expiring = useRef(false);

  useEffect(() => {
    if (!sessionExpiresAt) {
      setSessionClock(null);
      expiring.current = false;
      return;
    }
    let cancelled = false;
    const tick = () => {
      if (cancelled) return;
      const left = Math.max(0, Math.round((new Date(sessionExpiresAt).getTime() - Date.now()) / 1000));
      setSessionClock({ expiresAt: sessionExpiresAt, secondsRemaining: left });
      if (left === 0 && realUserRef.current && !expiring.current) {
        // Sign out once, not once per tick.
        expiring.current = true;
        void authService.logout().then(() => { setStatus("unauthenticated"); setSessionClock(null); expiring.current = false; });
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [sessionExpiresAt]);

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
    setSessionClock(null);
    setStatus("unauthenticated");
    setPermissionSnapshot(null); snapshotRef.current = null; invalidateAsyncCache();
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
        setImpersonating(identityFromUser(target));
        await revalidatePermissions();
        return;
      }
      const target = await staffService.getById(staffId);
      if (!target) throw new Error("Staff member not found.");
      setImpersonating(target);
      if (typeof window !== "undefined") window.localStorage.setItem(APP_CONFIG.storage.impersonation, staffId);
      await auditService.record({ actorId: realUser.id, action: "auth.impersonate", targetType: "staff", targetId: staffId, severity: "critical", summary: `Started read-only impersonation of ${target.displayName}`, impersonating: staffId });
    },
    [realUser, revalidatePermissions],
  );

  const stopImpersonation = useCallback(async () => {
    if (!realUser || !impersonating) return;
    if (IS_PRODUCTION) {
      await apiStopImpersonation();
      setImpersonating(null);
      await revalidatePermissions();
      return;
    }
    await auditService.record({ actorId: realUser.id, action: "auth.impersonate_end", targetType: "staff", targetId: impersonating.id, severity: "notice", summary: `Ended impersonation of ${impersonating.displayName}` });
    setImpersonating(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
  }, [realUser, impersonating, revalidatePermissions]);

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
      if (IS_PRODUCTION) return !permissionError && (permissionSnapshot?.permissions.includes(permission) ?? false);
      const base = evaluatePermission({ id: user.id, role: user.role, status: user.account.status }, permission, overrides);
      if (!impersonating) return base;
      // Impersonation is strictly read-only.
      if (!permission.startsWith("view:")) return false;
      if (permission === "view:impersonation") return false;
      if (permission === "view:sensitive_info" && realUser?.role !== "owner") return false;
      return base;
    },
    [user, impersonating, realUser, overrides, permissionSnapshot, permissionError],
  );

  const canAny = useCallback((permissions: Permission[]) => permissions.some((p) => can(p)), [can]);

  /**
   * Explicit renewal ("Extend Session").
   *
   * Writes the new expiry AND the matching countdown in one commit, then marks
   * the new lifetime as already handled so nothing downstream can raise a second
   * expiration notification. A refusal or failure is reported back to the single
   * caller (the session guard) instead of emitting its own toast, which is what
   * used to produce the duplicate popup.
   */
  const extendSession = useCallback(async (): Promise<SessionRenewalResult> => {
    try {
      const next = await authService.extendSession();
      if (next?.expiresAt) {
        const expiresAt = next.expiresAt;
        setSessionExpiresAt(expiresAt);
        setTokenVersion(next.tokenVersion ?? null);
        setSessionClock({ expiresAt, secondsRemaining: Math.max(0, Math.round((new Date(expiresAt).getTime() - Date.now()) / 1000)) });
        expiring.current = false;
        return { ok: true, expiresAt };
      }
      // The server refused renewal (expired/revoked) — re-validate so the guard signs out.
      await refresh();
      return { ok: false, reason: "refused" };
    } catch (error) {
      return { ok: false, reason: "error", message: error instanceof Error ? error.message : undefined };
    }
  }, [refresh]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user, realUser, status, login, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile,
      impersonating, startImpersonation, stopImpersonation, readOnly: !!impersonating,
      sessionExpiresAt, tokenVersion, secondsRemaining, sessionClock, extendSession,
      permissionCatalog, overrides, reloadOverrides,
    }),
    [user, realUser, status, login, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile, impersonating, startImpersonation, stopImpersonation, sessionExpiresAt, tokenVersion, secondsRemaining, sessionClock, extendSession, permissionCatalog, overrides, reloadOverrides],
  );

  const blocked = IS_PRODUCTION && status === "authenticated" && (!permissionSnapshot || permissionError);
  return <AuthContext.Provider value={value}>
    {blocked ? <div role="status" className="p-8 text-center">
      <p>{permissionError ? "Access could not be verified. Protected content is hidden." : "Checking access…"}</p>
      <button className="m-3 underline" onClick={() => void revalidatePermissions()}>Retry access check</button>
      <button className="m-3 underline" onClick={() => void apiStopImpersonation().then(revalidatePermissions).catch(() => setPermissionError(true))}>End impersonation</button>
      <button className="m-3 underline" onClick={() => void logout()}>Sign out</button>
    </div> : <div style={{ display: "contents" }} key={IS_PRODUCTION ? permissionSnapshot?.revision : "demo"}>{children}</div>}
  </AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}

/** Optional auth access for shared shell artwork rendered on public routes. */
export function useOptionalAuth(): AuthContextValue | null {
  return useContext(AuthContext);
}

/** Convenience for pages that only render when authenticated. */
export function useCurrentUser(): StaffMember {
  const { user } = useAuth();
  if (!user) throw new Error("useCurrentUser requires an authenticated session");
  return user;
}
