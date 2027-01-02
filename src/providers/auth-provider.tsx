"use client";

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PermissionOverride, Role, StaffMember } from "@/lib/types";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { PERMISSION_CATALOG, type PermissionGroup } from "@/config/permissions.catalog";
import { ApiError, isDefinitiveAccessFailure, loadPermissionSnapshot, type PermissionSnapshot } from "@/services/api/permissions";
import { invalidateAsyncCache } from "@/hooks/use-async";
import { SENSITIVE_PERMISSIONS, evaluatePermission, hasPermission, setPermissionOverrides, type Permission } from "@/lib/permissions";
import { AuthError } from "@/lib/auth-error";
import { auditService, authService, permissionsService, staffService, subscribeToChanges } from "@/services";
import { useTheme } from "@/providers/theme-provider";
import type { AuthIdentity } from "@/services/types";
import { PasswordChangeGate } from "@/components/layout/password-gate";
import { clearLegacyClientAuthStorage, apiStartImpersonation, apiStopImpersonation } from "@/services/api/auth";

export type AuthStatus = "loading" | "password_change_required" | "authenticated" | "unauthenticated";

/**
 * Canonical fingerprint of a permission-override list. Store commits (audit writes,
 * reads that record access) notify every subscriber, and the demo override list is
 * re-read on each notification; publishing an equal-but-new array would change the
 * identity of `can`, re-running every consumer effect that depends on it and, with
 * reads that audit themselves, producing an unbounded refetch loop.
 */
function overrideFingerprint(list: PermissionOverride[]): string {
  return list
    .map((o) => [o.id, o.scope, o.target, o.permission, o.effect, o.note ?? "", o.updatedBy, o.updatedAt].join(":"))
    .sort()
    .join("|");
}

// Capability fingerprint only: expiry timestamps and the permission catalogue are deliberately
// EXCLUDED so unchanged background polls never look like "the session changed". The catalog still
// re-renders through context when the snapshot object is replaced; it just does not remount the tree.
function permissionSnapshotFingerprint(snapshot: PermissionSnapshot | null): string {
  if (!snapshot) return "none";
  return JSON.stringify({
    revision: snapshot.revision,
    user: [snapshot.user.id, snapshot.user.rank, snapshot.user.accountStatus, snapshot.user.tokenVersion],
    impersonating: snapshot.impersonating && [snapshot.impersonating.id, snapshot.impersonating.rank, snapshot.impersonating.accountStatus],
    impersonationMode: snapshot.impersonationMode,
    impersonationId: snapshot.impersonationId,
    invalidImpersonation: snapshot.invalidImpersonation,
    permissions: [...snapshot.permissions].sort(),
  });
}

interface AuthContextValue {
  /** The identity the portal is currently rendering (impersonated, if impersonating). */
  user: StaffMember | null;
  /** The account that actually signed in. */
  realUser: StaffMember | null;
  status: AuthStatus;
  sessionError: string | null;
  login(identifier: string, password: string, remember: boolean): Promise<StaffMember | null>;
  loginWithDiscord(next?: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<void>;
  can(permission: Permission): boolean;
  canAny(permissions: Permission[]): boolean;
  demoRole: Role | null;
  setDemoRole(role: Role | null): Promise<void>;
  updateProfile(patch: Partial<Pick<StaffMember, "displayName" | "pronouns" | "bio" | "timezone" | "birthdayVisible" | "avatar" | "banner">>): Promise<void>;

  /* Impersonation (read-only + master) */
  impersonating: StaffMember | null;
  impersonationMode: "read_only" | "master" | null;
  impersonationId: string | null;
  startImpersonation(staffId: string, mode?: "read_only" | "master"): Promise<void>;
  stopImpersonation(): Promise<void>;
  readOnly: boolean;

  /* Session lifetime */
  sessionExpiresAt: string | null;
  tokenVersion: number | null;
  secondsRemaining: number | null;
  extendSession(): Promise<void>;

  /* Permission overrides */
  permissionCatalog: PermissionGroup[];
  overrides: PermissionOverride[];
  reloadOverrides(): Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({
  children,
  autoValidate = true,
  dashboardAppearance = false,
}: {
  children: ReactNode;
  /** Validate the backend-managed session on mount. */
  autoValidate?: boolean;
  /** The protected portal alone may activate account appearance (never Login/Home). */
  dashboardAppearance?: boolean;
}) {
  const { activateAppearance, deactivateAppearance } = useTheme();
  const [realUser, setRealUser] = useState<StaffMember | null>(null);
  const [status, setStatus] = useState<AuthStatus>(autoValidate ? "loading" : "unauthenticated");
  const [pendingId, setPendingId] = useState<string | null>(null);
  const identitySequence = useRef(0);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [demoRole, setDemoRoleState] = useState<Role | null>(null);
  const [impersonating, setImpersonating] = useState<StaffMember | null>(null);
  const [impersonationMode, setImpersonationMode] = useState<"read_only" | "master" | null>(null);
  const [impersonationId, setImpersonationId] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<PermissionOverride[]>([]);
  const [sessionExpiresAt, setSessionExpiresAt] = useState<string | null>(null);
  const [tokenVersion, setTokenVersion] = useState<number | null>(null);
  const [secondsRemaining, setSecondsRemaining] = useState<number | null>(null);

  const [permissionSnapshot, setPermissionSnapshot] = useState<PermissionSnapshot | null>(null);
  const [permissionError, setPermissionError] = useState(false);
  const [permissionChecking, setPermissionChecking] = useState(false);
  const snapshotRef = useRef<PermissionSnapshot | null>(null);
  const requestSequence = useRef(0);
  const activeCheck = useRef<AbortController | null>(null);
  const expiryCheck = useRef(false);
  const overridesFingerprint = useRef<string | null>(null);
  const reloadingOverrides = useRef(false);
  const overridesQueued = useRef(false);
  const user = useMemo(() => {
    const identity = impersonating ?? realUser;
    return identity && IS_PRODUCTION ? { ...identity, effectivePermissions: permissionSnapshot?.permissions ?? [] } : identity;
  }, [impersonating, realUser, permissionSnapshot]);

  const blocked = IS_PRODUCTION && status === "authenticated" && (!permissionSnapshot || permissionError);
  const appearanceAccountId = blocked ? null : user?.id ?? null;
  // Layout cleanup resets document appearance before a public route can paint.
  useLayoutEffect(() => {
    if (!dashboardAppearance) return;
    if (status === "authenticated" && appearanceAccountId) {
      activateAppearance(appearanceAccountId);
      return () => deactivateAppearance();
    }
    deactivateAppearance();
  }, [dashboardAppearance, status, appearanceAccountId, activateAppearance, deactivateAppearance]);

  /**
   * Effective-permission revision: changes only when the values `can` evaluates
   * actually change (identity, impersonation, demo role/evaluated overrides,
   * production snapshot revision, error state, mode).
   */
  const permissionRevision = useMemo(() => [
    user ? `${user.id}:${user.role}:${user.account.status}` : "anonymous",
    impersonating ? `impersonating:${impersonating.id}` : "",
    impersonationMode ? `mode:${impersonationMode}` : "",
    realUser ? `actor:${realUser.id}` : "",
    permissionError ? "error" : "ok",
    IS_PRODUCTION ? `snapshot:${permissionSnapshotFingerprint(permissionSnapshot)}` : `overrides:${overrideFingerprint(overrides)}`,
  ].join("|"), [user, impersonating, impersonationMode, realUser, permissionError, permissionSnapshot, overrides]);

  const permissionCatalog = useMemo(() => IS_PRODUCTION ? permissionSnapshot?.catalog ?? [] : PERMISSION_CATALOG.map((g) => ({ ...g, items: g.items.filter((p) => !SENSITIVE_PERMISSIONS.includes(p.id) || evaluatePermission(user ? { id: user.id, role: user.role, status: user.account.status } : null, p.id, overrides)) })).filter((g) => g.items.length > 0), [permissionSnapshot, user, overrides]);

  const clearAccess = useCallback(() => {
    ++requestSequence.current;
    activeCheck.current?.abort();
    snapshotRef.current = null;
    setPermissionSnapshot(null);
    setPermissionError(false);
    setPermissionChecking(false);
    setImpersonating(null);
    setImpersonationMode(null);
    setImpersonationId(null);
    invalidateAsyncCache();
  }, []);

  // One boundary for login, page reload and password replacement. A restricted
  // identity never becomes the current staff profile or starts permission polling.
  const acceptIdentity = useCallback((identity: AuthIdentity | null, newLogin = false) => {
    const member = identity && !("kind" in identity) ? identity : null;
    const pending = identity && (!member || (!IS_PRODUCTION && member.account.mustChangePassword));
    const profile = pending ? null : member;
    const previous = snapshotRef.current?.user;
    if (newLogin || !profile || (previous && (previous.id !== profile.id || previous.tokenVersion !== profile.account.tokenVersion))) {
      clearAccess();
    }
    setPendingId(pending ? identity.id : null);
    setRealUser(profile);
    setStatus(pending ? "password_change_required" : profile ? "authenticated" : "unauthenticated");
    setDemoRoleState(profile ? authService.getDemoRole() : null);
    const session = identity ? authService.getSession() : null;
    setSessionExpiresAt(session?.expiresAt ?? null);
    setTokenVersion(session?.tokenVersion ?? profile?.account.tokenVersion ?? null);
    return profile;
  }, [clearAccess]);

  const refresh = useCallback(async () => {
    const sequence = ++identitySequence.current;
    setSessionError(null);
    try {
      const current = await authService.getCurrentUser();
      if (sequence !== identitySequence.current) return;
      if (pendingId && current && current.id !== pendingId) {
        acceptIdentity(null);
        setSessionError("Your staff session changed. Sign in again to continue.");
        return;
      }
      acceptIdentity(current);
    } catch (error) {
      if (sequence !== identitySequence.current) return;
      acceptIdentity(null);
      if (error instanceof AuthError && (error.code === "account_disabled" || error.code === "account_terminated")) {
        setSessionError(error.message);
        throw error;
      }
      setSessionError(error instanceof Error ? error.message : "The backend session could not be checked. Try again.");
    }
  }, [acceptIdentity, pendingId]);

  const revalidatePermissions = useCallback(async (): Promise<boolean> => {
    const sequence = ++requestSequence.current;
    activeCheck.current?.abort();
    const controller = new AbortController();
    activeCheck.current = controller;
    // Detect-then-mask: a silent poll whose snapshot is byte-identical to the last one must not
    // set `checking` — masking hides the entire portal and would flash on every focus event.
    let masked = false;
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const next = await loadPermissionSnapshot(controller.signal);
      if (sequence !== requestSequence.current) return false;
      const changed = permissionSnapshotFingerprint(snapshotRef.current) !== permissionSnapshotFingerprint(next);
      if (changed) {
        masked = true;
        setPermissionChecking(true);
        const current = await authService.getCurrentUser();
        if (sequence !== requestSequence.current) return false;
        if (current && "kind" in current) {
          acceptIdentity(current);
          return false;
        }
        if (!current || current.id !== next.user.id || current.role !== next.user.rank || next.user.accountStatus !== "active"
          || (!next.impersonating && current.account.tokenVersion !== next.user.tokenVersion)) {
          acceptIdentity(null);
          setSessionError("Your backend session is no longer valid. Sign in again to continue.");
          return false;
        }
        let target: StaffMember | null = null;
        if (next.impersonating && !next.invalidImpersonation) {
          target = await staffService.getById(next.impersonating.id);
          if (!target) throw new ApiError(502, "The backend did not return the active impersonation profile.", "invalid_response");
        }
        if (sequence !== requestSequence.current) return false;
        invalidateAsyncCache();
        snapshotRef.current = next;
        setPermissionSnapshot(next);
        setRealUser(current);
        setImpersonating(target);
        setImpersonationMode((next.impersonationMode as "read_only" | "master" | null) ?? (target ? "read_only" : null));
        setImpersonationId(next.impersonationId ?? null);
      }
      snapshotRef.current = next;
      // Expiry remains backend-provided. If the API does not publish one, no
      // client countdown or synthetic renewal deadline is displayed.
      const expiry = [next.user.tokenExpiresAt, next.user.sessionExpiresAt]
        .filter((value): value is string => typeof value === "string" && Number.isFinite(Date.parse(value)))
        .sort()[0] ?? authService.getSession()?.expiresAt ?? null;
      setSessionExpiresAt(expiry);
      setTokenVersion(next.user.tokenVersion ?? null);
      setPermissionError(next.invalidImpersonation);
      if (!masked && next.invalidImpersonation) setPermissionChecking(false);
      return !next.invalidImpersonation;
    } catch (error) {
      if (sequence !== requestSequence.current) return false;
      if (!isDefinitiveAccessFailure(error)) {
        if (snapshotRef.current) {
          // A blip (transport failure, timeout, 5xx, an unreadable envelope, an aborted poll)
          // must not mask the whole portal and must not invalidate healthy data. Keep the last
          // known-good snapshot — the backend still enforces every permission server-side, so the
          // hidden-UI risk is cosmetic — and let the next scheduled poll (≤60 s) or any
          // focus/visibility event re-synchronize. Silent by design: this is a background
          // freshness check, not a user-initiated action.
          if (!IS_PRODUCTION) console.warn("[auth] permission poll failed; keeping last known-good snapshot", error);
          return false;
        }
        // No snapshot staged — there is nothing known-good to fall back to, so this is not a
        // harmless blip: the portal has never verified this session. Block with an actionable
        // error instead of hanging on "Checking access…" forever.
        setPermissionError(true);
        invalidateAsyncCache();
        return false;
      }
      masked = true;
      setPermissionChecking(true);
      setPermissionError(true);
      invalidateAsyncCache();
      if (error instanceof ApiError && error.code === "password_change_required") {
        // A previously open tab can encounter a newly restricted session.
        clearAccess();
        await refresh().catch(() => undefined);
      } else if (error instanceof ApiError && error.status === 401) {
        acceptIdentity(null);
        setSessionError("Your backend session expired. Sign in again to continue.");
      } else if (error instanceof AuthError && (error.code === "account_disabled" || error.code === "account_terminated")) {
        acceptIdentity(null);
        setSessionError(error.message);
      }
      return false;
    } finally {
      clearTimeout(timeout);
      if (sequence === requestSequence.current && masked) setPermissionChecking(false);
    }
  }, [acceptIdentity, clearAccess, refresh]);

  const lastAutoRevalidate = useRef(0);
  const autoRevalidate = useCallback(() => {
    if (document.visibilityState !== "visible") return;
    // Focus/visibility storms (Alt-Tab, dock, breakpoints) coalesce into one check per 2 s.
    if (Date.now() - lastAutoRevalidate.current < 2_000) return;
    lastAutoRevalidate.current = Date.now();
    void revalidatePermissions();
  }, [revalidatePermissions]);

  useEffect(() => {
    if (!IS_PRODUCTION || status !== "authenticated") return;
    const initialCheck = setTimeout(() => void revalidatePermissions(), 0);
    const sequenceRef = requestSequence;
    const checkRef = activeCheck;
    // Presence-free freshness: the backend is authoritative on every call; this loop only keeps the
    // effective-permission snapshot warm. It runs silently (see revalidatePermissions).
    const timer = setInterval(autoRevalidate, 60_000);
    window.addEventListener("focus", autoRevalidate);
    window.addEventListener("online", autoRevalidate);
    document.addEventListener("visibilitychange", autoRevalidate);
    return () => {
      clearTimeout(initialCheck); clearInterval(timer); ++sequenceRef.current; checkRef.current?.abort();
      window.removeEventListener("focus", autoRevalidate);
      window.removeEventListener("online", autoRevalidate);
      document.removeEventListener("visibilitychange", autoRevalidate);
    };
  }, [status, revalidatePermissions, autoRevalidate, realUser?.id, realUser?.account.tokenVersion]);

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

  /* Drop stale pre-HttpOnly auth artifacts; real sessions never live in Web Storage. */
  useEffect(() => {
    if (IS_PRODUCTION) clearLegacyClientAuthStorage();
  }, []);

  useEffect(() => {
    const onSessionExpired = () => {
      ++identitySequence.current;
      acceptIdentity(null);
      setSessionError("Your backend session expired. Sign in again to continue.");
    };
    window.addEventListener("ph:session-expired", onSessionExpired);
    return () => window.removeEventListener("ph:session-expired", onSessionExpired);
  }, [acceptIdentity]);

  const reloadOverrides = useCallback(async () => {
    if (IS_PRODUCTION) { await revalidatePermissions(); return; }
    // Coalesce bursts of store notifications into one in-flight read.
    if (reloadingOverrides.current) { overridesQueued.current = true; return; }
    reloadingOverrides.current = true;
    try {
      do {
        overridesQueued.current = false;
        const list = await permissionsService.list();
        const fingerprint = overrideFingerprint(list);
        if (fingerprint === overridesFingerprint.current) continue;
        overridesFingerprint.current = fingerprint;
        setOverrides(list);
        setPermissionOverrides(list);
      } while (overridesQueued.current);
    } catch {
      /* Demo-only overrides */
    } finally {
      reloadingOverrides.current = false;
    }
  }, [revalidatePermissions]);

  // All environments validate through their selected service boundary on mount.
  // Production's service checks the external HttpOnly-cookie session before rendering.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial session validation is asynchronous external-system synchronization.
    if (autoValidate) void refresh().catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Effective demo overrides load after authentication settles.
    if (!IS_PRODUCTION && status === "authenticated") void reloadOverrides();
  }, [status, reloadOverrides]);

  useEffect(() => {
    if (status === "authenticated") return subscribeToChanges(() => void reloadOverrides());
  }, [status, reloadOverrides]);

  /* Access-token countdown. At zero ask the server: a still-valid session may
   * have been renewed in another tab or transparently on a recent request. */
  useEffect(() => {
    if (!sessionExpiresAt) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The authoritative expiry change resets the old countdown before the next tick.
      setSecondsRemaining(null);
      return;
    }
    expiryCheck.current = false;
    const tick = () => {
      const left = Math.max(0, Math.ceil((new Date(sessionExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsRemaining(left);
      if (left === 0 && (realUser || pendingId) && !expiryCheck.current) {
        expiryCheck.current = true;
        const sequence = identitySequence.current;
        void authService.getCurrentUser().then((current) => {
          if (sequence !== identitySequence.current) return;
          const session = authService.getSession();
          acceptIdentity(current && session && Date.parse(session.expiresAt) > Date.now() ? current : null);
        }).catch(() => {
          // Transient failure: keep the warning visible; do not claim renewal.
          expiryCheck.current = false;
        });
      }
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [sessionExpiresAt, realUser, pendingId, acceptIdentity]);

  const login = useCallback(async (identifier: string, password: string, remember: boolean) => {
    setSessionError(null);
    const sequence = ++identitySequence.current;
    const identity = await authService.login(identifier, password, remember);
    return sequence === identitySequence.current ? acceptIdentity(identity, true) : null;
  }, [acceptIdentity]);

  const loginWithDiscord = useCallback(async (next?: string) => {
    await authService.loginWithDiscord(next);
  }, []);

  const logout = useCallback(async () => {
    // Root providers survive route changes. Remove the dashboard appearance
    // immediately, before the network sign-out and before Login can render.
    deactivateAppearance();
    await authService.logout();
    ++identitySequence.current;
    acceptIdentity(null);
    setSessionError(null);
    if (typeof window !== "undefined") window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
  }, [acceptIdentity, deactivateAppearance]);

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
    async (staffId: string, mode: "read_only" | "master" = "read_only") => {
      if (!realUser) return;
      if (IS_PRODUCTION) {
        // Server-side authorization (rank, target lookup) + signed marker cookie + audit.
        // Master mode requires view:master_impersonation and is fully audited.
        const target = await apiStartImpersonation(staffId, mode);
        setImpersonating(target);
        setImpersonationMode(mode);
        if (!await revalidatePermissions()) throw new AuthError("server_error", "Impersonation started, but the backend access snapshot could not be verified. Protected content remains hidden.");
        if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ph:impersonation-changed"));
        return;
      }
      const target = await staffService.getById(staffId);
      if (!target) throw new Error("Staff member not found.");
      setImpersonating(target);
      setImpersonationMode(mode);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(APP_CONFIG.storage.impersonation, staffId);
        window.dispatchEvent(new CustomEvent("ph:impersonation-changed"));
      }
      await auditService.record({ actorId: realUser.id, action: "auth.impersonate", targetType: "staff", targetId: staffId, severity: mode === "master" ? "critical" : "critical", summary: mode === "master" ? `Started MASTER impersonation of ${target.displayName}` : `Started read-only impersonation of ${target.displayName}`, impersonating: staffId });
    },
    [realUser, revalidatePermissions],
  );

  const stopImpersonation = useCallback(async () => {
    if (!realUser || !impersonating) return;
    if (IS_PRODUCTION) {
      await apiStopImpersonation();
      setImpersonating(null);
      setImpersonationMode(null);
      setImpersonationId(null);
      if (!await revalidatePermissions()) throw new AuthError("server_error", "Impersonation ended, but the backend access snapshot could not be verified. Protected content remains hidden.");
      if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("ph:impersonation-changed"));
      return;
    }
    await auditService.record({ actorId: realUser.id, action: "auth.impersonate_end", targetType: "staff", targetId: impersonating.id, severity: impersonationMode === "master" ? "critical" : "notice", summary: impersonationMode === "master" ? `Ended MASTER impersonation of ${impersonating.displayName}` : `Ended impersonation of ${impersonating.displayName}` });
    setImpersonating(null);
    setImpersonationMode(null);
    setImpersonationId(null);
    if (typeof window !== "undefined") {
      window.localStorage.removeItem(APP_CONFIG.storage.impersonation);
      window.dispatchEvent(new CustomEvent("ph:impersonation-changed"));
    }
  }, [realUser, impersonating, impersonationMode, revalidatePermissions]);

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
      const subjectAllowed = evaluatePermission({ id: user.id, role: user.role, status: user.account.status }, permission, overrides);
      if (!impersonating) return subjectAllowed;
      // Master impersonation: full access as target (demo parity with server)
      if (impersonationMode === "master") {
        return subjectAllowed;
      }
      // Normal read-only: Match the server's read-only intersection, including the non-delegable
      // mask on restricted records/IP data. Hiding a link is not authorization;
      // both demo services and production APIs independently enforce this rule.
      if (!permission.startsWith("view:") || permission === "view:impersonation" || permission === "view:master_impersonation" || permission === "view:ip_details" || permission === "view:login_history" || permission === "view:staff_records") return false;
      if (permission === "view:sensitive_info" && realUser?.role !== "owner") return false;
      return subjectAllowed && !!realUser && evaluatePermission({ id: realUser.id, role: realUser.role, status: realUser.account.status }, permission, overrides);
    },
    // Keyed on the effective-permission revision instead of the individual values.
    // Components legitimately list `can` in effect dependencies (it gates their
    // requests), so a new identity has to mean "permissions actually changed" —
    // not "some state object was re-created". Re-running those effects on unrelated
    // renders is what produced the profile/tools refetch loops.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- permissionRevision is derived from exactly these values.
    [permissionRevision],
  );

  const canAny = useCallback((permissions: Permission[]) => permissions.some((p) => can(p)), [can]);

  const extendSession = useCallback(async () => {
    const next = await authService.extendSession();
    if (!next || Date.parse(next.expiresAt) <= Date.now() + 1000) throw new AuthError("token_expired", "This session can no longer be extended. Please sign in again.");
    setSessionExpiresAt(next.expiresAt);
    setTokenVersion(next.tokenVersion);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      user, realUser, status, sessionError, login, loginWithDiscord, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile,
      impersonating, impersonationMode, impersonationId, startImpersonation, stopImpersonation, readOnly: !!impersonating && impersonationMode !== "master",
      sessionExpiresAt, tokenVersion, secondsRemaining, extendSession, permissionCatalog, overrides, reloadOverrides,
    }),
    [user, realUser, status, sessionError, login, loginWithDiscord, logout, refresh, can, canAny, demoRole, setDemoRole, updateProfile, impersonating, impersonationMode, impersonationId, startImpersonation, stopImpersonation, sessionExpiresAt, tokenVersion, secondsRemaining, extendSession, permissionCatalog, overrides, reloadOverrides],
  );

  // No portal descendants (including theme activation and notifications) while
  // the only allowed actions are password replacement, session check and logout.
  if (pendingId) return <PasswordChangeGate key={pendingId} userId={pendingId} logout={logout} refresh={refresh} />;
  return <AuthContext.Provider value={value}>
    {blocked ? <div role="status" className="p-8 text-center">
      <p>{permissionError ? "Access could not be verified. Protected content is hidden." : "Checking access…"}</p>
      {sessionError && <p role="alert" className="mt-2 text-sm text-danger">{sessionError}</p>}
      <button className="m-3 underline" onClick={() => void revalidatePermissions()}>Retry access check</button>
      <button className="m-3 underline" onClick={() => void logout().catch((error: unknown) => setSessionError(error instanceof Error ? error.message : "The backend could not end this session."))}>Sign out</button>
    </div> : <div style={{ display: "contents" }} key={IS_PRODUCTION ? permissionSnapshotFingerprint(permissionSnapshot) : "demo"}>{children}</div>}
  </AuthContext.Provider>;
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
