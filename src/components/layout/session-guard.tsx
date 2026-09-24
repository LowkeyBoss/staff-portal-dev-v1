"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, ShieldAlert, Timer } from "lucide-react";
import { APP_CONFIG } from "@/config/app.config";
import { useAuth } from "@/providers/auth-provider";
import { Modal, ModalActions } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_SESSION_WARNING_CONFIG, createSessionWarningMemory, formatCountdown, markDismissed, markRenewed,
  resetSessionWarningMemory, shouldWarn, type SessionWarningConfig, type SessionWarningMemory,
} from "@/lib/session-warning";

/**
 * Watches the access-token lifetime and raises a SINGLE expiration dialog.
 *
 * The dialog's visibility is derived (`shouldWarn`) from the atomic session
 * clock plus one small memory object, so:
 *
 *   - it appears once per session lifetime,
 *   - "Extend Session" renews, resets the countdown and closes it,
 *   - a renewed session can never raise a second expiration popup — not even
 *     when the countdown and the expiry briefly disagree during a render,
 *   - a failed renewal reports inside this same dialog instead of stacking
 *     toasts or opening another window,
 *   - dismissing snoozes the warning instead of fighting the countdown.
 */
export function SessionGuard() {
  const { sessionClock, extendSession, logout } = useAuth();
  const router = useRouter();
  const [memory, setMemory] = useState<SessionWarningMemory>(createSessionWarningMemory);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lifetime, setLifetime] = useState<string | null>(null);

  const config = useMemo<SessionWarningConfig>(
    () => ({ ...DEFAULT_SESSION_WARNING_CONFIG, warnAtSeconds: APP_CONFIG.auth.expiryWarningMinutes * 60 }),
    [],
  );

  const seconds = sessionClock?.secondsRemaining ?? null;
  const expiresAt = sessionClock?.expiresAt ?? null;
  const isExpired = sessionClock !== null && sessionClock.secondsRemaining <= 0;

  /**
   * Derived, not stored: the dialog is open exactly while the pure predicate
   * says so, which makes duplicate popups structurally impossible.
   */
  const visible = useMemo(
    () => (expiresAt && seconds !== null
      ? shouldWarn({ expiresAt, secondsRemaining: seconds, memory, config })
      : false),
    [expiresAt, seconds, memory, config],
  );

  // Adjusting state while rendering is the documented way to react to a changed
  // session: signing out starts the next sign-in from a clean slate.
  if (sessionClock === null && lifetime !== null) {
    setLifetime(null);
    setMemory(resetSessionWarningMemory());
  } else if (sessionClock && sessionClock.expiresAt !== lifetime) {
    setLifetime(sessionClock.expiresAt);
  }

  // Expiry is a different flow: sign the user out once, and say so on the
  // sign-in screen rather than raising another dialog here.
  useEffect(() => {
    if (!isExpired) return;
    router.replace("/?reason=expired");
  }, [isExpired, router]);

  /** Manual dismissal: snooze instead of re-opening on the next tick. */
  const dismiss = useCallback(() => {
    if (!expiresAt || seconds === null) return;
    setMemory((current) => markDismissed(current, expiresAt, seconds, config));
  }, [expiresAt, seconds, config]);

  const extend = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const result = await extendSession();
    setBusy(false);
    if (result.ok) {
      // Renewal already rewrote the countdown; recording the new lifetime is
      // what stops the dialog from ever coming back for it. No toast: the
      // dialog closing IS the confirmation, so there is no second popup.
      setMemory((current) => markRenewed(current, result.expiresAt));
      return;
    }
    setError(
      result.reason === "refused"
        ? "Your session could not be renewed — it has already ended or was revoked. Sign in again to continue."
        : result.message || "We couldn't reach the server to renew your session. Try again in a moment.",
    );
  }, [busy, extendSession]);

  return (
    <Modal
      open={visible}
      onClose={dismiss}
      size="sm"
      icon={Timer}
      tone="warning"
      eyebrow="Session"
      closeOnBackdrop={!busy}
      closeOnEscape={!busy}
      title="Your session is about to expire"
      description="For your security, access tokens are short-lived. Extend your session to stay signed in, or sign out now."
      footer={
        <ModalActions>
          <Button variant="ghost" leftIcon={<LogOut className="h-4 w-4" />} onClick={() => void logout().then(() => router.replace("/"))} disabled={busy}>
            Sign out
          </Button>
          <Button loading={busy} onClick={() => void extend()}>
            Extend Session
          </Button>
        </ModalActions>
      }
    >
      <div className="space-y-4">
        <div className="flex items-center gap-4">
          <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-warning/15 text-warning" aria-hidden="true">
            <Timer className="h-6 w-6" />
          </span>
          <div className="min-w-0">
            <p className="font-display text-2xl font-semibold text-fg tabular-nums" data-session-countdown="">
              {seconds !== null ? formatCountdown(seconds) : "--:--"}
            </p>
            <p className="text-sm text-muted">remaining before you&apos;re signed out automatically.</p>
          </div>
        </div>
        {error && (
          <p
            role="alert"
            data-session-renewal-error=""
            className="flex items-start gap-2 rounded-xl border border-danger/40 bg-danger/10 px-3 py-2.5 text-sm leading-6 text-danger"
          >
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </p>
        )}
        {isExpired && !error && (
          <p role="status" className="text-sm text-muted">Your session has ended. Taking you back to sign-in…</p>
        )}
      </div>
    </Modal>
  );
}
