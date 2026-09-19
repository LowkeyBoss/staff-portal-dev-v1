"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, Timer } from "lucide-react";
import { APP_CONFIG } from "@/config/app.config";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";

const mmss = (total: number) => `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;

/**
 * Watches the access-token lifetime. Warns before expiry, offers a one-click extension,
 * and forces re-authentication when the token lapses or is revoked server-side.
 */
export function SessionGuard() {
  const { secondsRemaining, extendSession, logout, sessionExpiresAt, realUser } = useAuth();
  const router = useRouter();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const warnAt = APP_CONFIG.auth.expiryWarningMinutes * 60;

  useEffect(() => {
    if (!sessionExpiresAt || secondsRemaining === null) return;
    if (secondsRemaining <= warnAt && secondsRemaining > 0) setOpen(true);
    if (secondsRemaining === 0) {
      setOpen(false);
      toast.warning("Session expired", "For your security you've been signed out.");
      router.replace("/login?reason=expired");
    }
  }, [secondsRemaining, warnAt, sessionExpiresAt, router, toast]);

  // Re-validate periodically so a server-side revocation (token version bump) kicks us out.
  useEffect(() => {
    if (!realUser || APP_CONFIG.environment !== "production") return;
    const t = setInterval(() => void checkAlive(), 60_000);
    async function checkAlive() {
      try {
        const res = await fetch(`${APP_CONFIG.api.baseUrl}/auth/session`, { credentials: "same-origin" });
        if (res.status === 401) {
          const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
          toast.error("Session invalidated", data.error ?? "Please sign in again.");
          await logout();
          router.replace(`/login?reason=${data.code ?? "invalid"}`);
        }
      } catch {
        /* offline — ignore */
      }
    }
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realUser]);

  const extend = async () => {
    setBusy(true);
    try {
      await extendSession();
      setOpen(false);
      toast.success("Session extended", `You're signed in for another ${APP_CONFIG.auth.accessTokenTtlMinutes} minutes.`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      size="sm"
      title="Your session is about to expire"
      description="For security, access tokens are short-lived. Extend to keep working, or sign out and back in later."
      footer={
        <>
          <Button variant="ghost" leftIcon={<LogOut className="h-4 w-4" />} onClick={() => void logout().then(() => router.replace("/login"))}>Sign out</Button>
          <Button loading={busy} onClick={() => void extend()}>Stay signed in</Button>
        </>
      }
    >
      <div className="flex items-center gap-4">
        <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-warning/15 text-warning"><Timer className="h-6 w-6" /></span>
        <div>
          <p className="font-display text-2xl font-semibold text-fg tabular-nums">{secondsRemaining !== null ? mmss(secondsRemaining) : "--:--"}</p>
          <p className="text-sm text-muted">remaining before you're signed out automatically.</p>
        </div>
      </div>
    </Modal>
  );
}
