"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Timer } from "lucide-react";
import { APP_CONFIG } from "@/config/app.config";
import { useAuth } from "@/providers/auth-provider";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";

const mmss = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;

/** One warning for one authoritative expiry. Closing it suppresses only that
 * expiry; successful renewal changes the expiry and arms the next warning. */
export function SessionGuard() {
  const { status, secondsRemaining, extendSession, logout, sessionExpiresAt } = useAuth();
  const router = useRouter();
  const [dismissedExpiry, setDismissedExpiry] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const warnAt = APP_CONFIG.auth.expiryWarningMinutes * 60;
  const open = status === "authenticated" && !!sessionExpiresAt && secondsRemaining !== null
    && secondsRemaining <= warnAt && sessionExpiresAt !== dismissedExpiry;

  useEffect(() => {
    if (status === "unauthenticated" && secondsRemaining === 0) router.replace("/?reason=expired");
  }, [status, secondsRemaining, router]);

  const extend = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await extendSession();
      // No success toast or second dialog. The server-provided expiry is now the
      // countdown's source of truth; suppress any stale pre-renewal render.
      setDismissedExpiry(sessionExpiresAt);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to extend your session. Please sign in again.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await logout();
      router.replace("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Unable to sign out.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => { if (!busy) setDismissedExpiry(sessionExpiresAt); }}
      closeDisabled={busy}
      size="sm"
      title="Your session is about to expire"
      description="For your security, this session will shortly expire. Extend it to keep working, or sign out."
      footer={
        <>
          <Button variant="ghost" leftIcon={<LogOut className="h-4 w-4" />} disabled={busy} onClick={() => void signOut()}>Sign out</Button>
          <Button loading={busy} onClick={() => void extend()}>Extend Session</Button>
        </>
      }
    >
      <div className="flex items-center gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-warning/15 text-warning"><Timer className="h-6 w-6" /></span>
        <div>
          <p className="font-display text-2xl font-semibold text-fg tabular-nums">{secondsRemaining !== null ? mmss(secondsRemaining) : "--:--"}</p>
          <p className="text-sm text-muted">remaining before this access expires.</p>
        </div>
      </div>
      {error && <p role="alert" className="mt-4 rounded-xl border border-danger/30 bg-danger/10 p-3 text-sm text-danger">{error}</p>}
    </Modal>
  );
}
