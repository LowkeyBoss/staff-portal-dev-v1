"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Check, Eye, EyeOff, KeyRound, Loader2, LogOut } from "lucide-react";
import { authService } from "@/services";
import { ApiError } from "@/services/api/client";
import { validateNewPassword, PASSWORD_MAX_LENGTH, PASSWORD_MIN_EFFECTIVE_LENGTH } from "@/lib/password-policy";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Logo } from "@/components/domain/logo";
import { PublicLoginBackground } from "@/components/domain/public-login-background";
import { cn } from "@/lib/utils";

type Visible = { current: boolean; next: boolean; confirm: boolean };

/** One visibility toggle per field — independent, labelled, and never submits. */
function ShowHideToggle({ shown, onToggle, label }: { shown: boolean; onToggle(): void; label: string }) {
  return (
    <button
      type="button"
      onClick={(e) => { e.preventDefault(); onToggle(); }}
      aria-label={shown ? `Hide ${label}` : `Show ${label}`}
      aria-pressed={shown}
      tabIndex={0}
      className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-3 hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
    >
      {shown ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
    </button>
  );
}

/** Mounted by AuthProvider instead of the login page or the entire portal tree.
 * The server independently denies protected reads and writes while pending. */
export function PasswordChangeGate({ userId, logout, refresh }: {
  userId: string;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}) {
  const router = useRouter();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState<Visible>({ current: false, next: false, confirm: false });
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const busy = saving || signingOut;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!saved) {
      if (!current) { setError("Enter your current password."); return; }
      const invalid = validateNewPassword(next, current);
      if (invalid) { setError(invalid); return; }
      if (next !== confirm) { setError("Passwords don't match. Type the same new password in both fields."); return; }
    }
    setError(null);
    setSaving(true);
    try {
      if (!saved) {
        // The raw value is sent untouched — never trimmed or normalized.
        await authService.changePassword(userId, current, next);
        setCurrent(""); setNext(""); setConfirm("");
        setSaved(true);
      }
      // Never clear the restriction on the strength of the POST alone.
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to confirm your password change. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const signOut = async () => {
    if (busy) return;
    setSigningOut(true);
    setSignOutError(null);
    try {
      // Server-side revocation + local cleanup happen inside logout(); the
      // session probe afterwards is part of the contract, not optional.
      await logout();
      router.replace("/");
    } catch (cause) {
      const unreachable = cause instanceof ApiError && (cause.code === "network_error" || cause.code === "timeout" || cause.status === 0);
      setSignOutError(
        unreachable
          ? "Couldn't reach the service to end your session. Check your connection and try again."
          : cause instanceof Error && cause.message
            ? `Sign-out didn't complete: ${cause.message}`
            : "Sign-out didn't complete. Please try again.",
      );
    } finally {
      setSigningOut(false);
    }
  };

  const toggle = (key: keyof Visible) => setShow((s) => ({ ...s, [key]: !s[key] }));

  return (
    <div className="relative grid min-h-screen place-items-center px-4 py-10">
      <PublicLoginBackground />
      <div className="w-full max-w-md animate-fade-up rounded-3xl border border-border-strong bg-surface/80 p-6 shadow-pop backdrop-blur-xl sm:p-8">
        <div className="flex items-center gap-3">
          <Logo size={40} />
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-warning/15 text-warning"><KeyRound className="h-5 w-5" /></span>
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight text-fg">Set your own password</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          You are signing in with a temporary password issued by an administrator. Choose your own password before continuing to the dashboard.
        </p>
        <ul className="mt-3 space-y-1 text-xs leading-5 text-subtle" aria-label="Password requirements">
          <li className="flex items-start gap-1.5"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />At least {PASSWORD_MIN_EFFECTIVE_LENGTH} characters, up to {PASSWORD_MAX_LENGTH} (leading and trailing spaces don’t count)</li>
          <li className="flex items-start gap-1.5"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />Any mix of uppercase and lowercase letters, numbers, spaces and ordinary keyboard symbols</li>
          <li className="flex items-start gap-1.5"><Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" aria-hidden />No required character combinations — but no emoji, either</li>
        </ul>
        <form onSubmit={submit} noValidate className="mt-5 space-y-4">
          {error && (
            <p role="alert" aria-live="polite" className="rounded-xl border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-sm text-danger">{error}</p>
          )}
          {saved ? (
            <p role="status" aria-live="polite" className="text-sm text-muted">Password saved. Waiting for the server to confirm your session…</p>
          ) : (
            <fieldset disabled={busy} className="space-y-4">
              <Field label="Current (temporary) password" htmlFor="gate-current">
                <Input id="gate-current" type={show.current ? "text" : "password"} maxLength={PASSWORD_MAX_LENGTH} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="••••••••••" rightSlot={<ShowHideToggle shown={show.current} onToggle={() => toggle("current")} label="current password" />} />
              </Field>
              <Field label="New password" htmlFor="gate-next" hint="Spaces are allowed and are kept exactly as typed.">
                <Input id="gate-next" type={show.next ? "text" : "password"} maxLength={PASSWORD_MAX_LENGTH} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 10 characters" rightSlot={<ShowHideToggle shown={show.next} onToggle={() => toggle("next")} label="new password" />} />
              </Field>
              <Field label="Confirm new password" htmlFor="gate-confirm">
                <Input id="gate-confirm" type={show.confirm ? "text" : "password"} maxLength={PASSWORD_MAX_LENGTH} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the new password" rightSlot={<ShowHideToggle shown={show.confirm} onToggle={() => toggle("confirm")} label="confirmation password" />} />
              </Field>
            </fieldset>
          )}
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button type="submit" size="lg" className="min-w-40 flex-1 sm:flex-none" loading={saving} disabled={busy && !saving}>{saved ? "Retry session check" : "Save and continue"}</Button>
            <Button type="button" variant="ghost" leftIcon={signingOut ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <LogOut className="h-4 w-4" aria-hidden />} disabled={busy && !signingOut} onClick={() => void signOut()}>{signingOut ? "Signing out…" : "Sign out"}</Button>
          </div>
          {signOutError && (
            <p role="alert" aria-live="polite" className="rounded-xl border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-sm text-danger">
              {signOutError} <button type="button" className="font-semibold underline" onClick={() => void signOut()}>Retry sign-out</button>
            </p>
          )}
        </form>
      </div>
    </div>
  );
}
