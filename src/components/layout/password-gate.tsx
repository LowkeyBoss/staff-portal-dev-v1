"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, LogOut } from "lucide-react";
import { authService } from "@/services";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Logo } from "@/components/domain/logo";
import { PublicLoginBackground } from "@/components/domain/public-login-background";

/** Mounted by AuthProvider instead of the login page or the entire portal tree.
 * The server independently denies protected reads and writes while pending. */
export function PasswordChangeGate({ userId, logout, refresh }: {
  userId: string;
  logout(): Promise<void>;
  refresh(): Promise<void>;
}) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [saved, setSaved] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (!saved) {
      if (!current) return setError("Enter your current password.");
      if (next.trim().length < 10 || next.length > 200) return setError("Use 10–200 characters, excluding any padding.");
      if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) return setError("Use a mix of letters and numbers.");
      if (next.trim() === current.trim()) return setError("Choose a password different from your temporary one.");
      if (next !== confirm) return setError("Passwords don't match.");
    }
    setError(null);
    setBusy(true);
    try {
      if (!saved) {
        await authService.changePassword(userId, current, next);
        setCurrent("");
        setNext("");
        setConfirm("");
        setSaved(true);
      }
      // Never clear the restriction on the strength of the POST alone.
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to confirm your password change.");
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    try {
      await logout();
    } catch {
      setError("Unable to confirm sign-out. Please try again.");
    } finally {
      setBusy(false);
    }
  };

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
          You are signing in with a temporary password issued by an administrator. Before
          continuing to the dashboard, choose your own, at least 10 characters with a mix
          of letters and numbers.
        </p>
        <form onSubmit={submit} noValidate className="mt-6 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-sm text-danger">{error}</p>
          )}
          {saved ? <p role="status" className="text-sm text-muted">Password saved. Waiting for the server to confirm your session.</p> : (
            <fieldset disabled={busy} className="space-y-4">
              <Field label="Current (temporary) password" htmlFor="gate-current">
                <Input id="gate-current" type="password" maxLength={200} autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="••••••••••" />
              </Field>
              <Field label="New password" htmlFor="gate-next">
                <Input id="gate-next" type="password" maxLength={200} autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 10 characters" />
              </Field>
              <Field label="Confirm new password" htmlFor="gate-confirm">
                <Input id="gate-confirm" type="password" maxLength={200} autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the new password" />
              </Field>
            </fieldset>
          )}
          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" size="lg" fullWidth loading={busy}>{saved ? "Retry session check" : "Save and continue"}</Button>
            <Button type="button" variant="ghost" leftIcon={<LogOut className="h-4 w-4" />} disabled={busy} onClick={() => void signOut()}>Sign out</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
