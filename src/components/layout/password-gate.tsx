"use client";

import { useState, type FormEvent } from "react";
import { KeyRound, LogOut } from "lucide-react";
import { useAuth } from "@/providers/auth-provider";
import { authService } from "@/services";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { AmbientBackground, Logo } from "@/components/domain/logo";

/**
 * Blocks the dashboard until a first-login temporary password is replaced.
 *
 * This gate is UX only — the real enforcement is server-side: while
 * `mustChangePassword` is set, every authenticated API mutation other than the password
 * change itself is rejected with `password_change_required`.
 */
export function PasswordChangeGate() {
  const { realUser, logout, refresh } = useAuth();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return setError("Enter your current password.");
    if (next.length < 10) return setError("New password must be at least 10 characters.");
    if (!/[0-9]/.test(next) || !/[A-Za-z]/.test(next)) return setError("Use a mix of letters and numbers.");
    if (next !== confirm) return setError("Passwords don't match.");
    setError(null);
    setBusy(true);
    try {
      await authService.changePassword(realUser?.id ?? "", current, next);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to change password.");
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen place-items-center bg-bg px-4">
      <AmbientBackground />
      <div className="w-full max-w-md animate-fade-up rounded-3xl border border-border-strong bg-surface/80 p-6 shadow-pop backdrop-blur-xl sm:p-8">
        <div className="flex items-center gap-3">
          <Logo size={40} />
          <span className="grid h-11 w-11 place-items-center rounded-xl bg-warning/15 text-warning"><KeyRound className="h-5 w-5" /></span>
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold tracking-tight text-fg">Set your own password</h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          You are signing in with a temporary password issued by an administrator. Before
          continuing to the dashboard, choose your own — at least 10 characters with a mix
          of letters and numbers.
        </p>
        <form onSubmit={submit} noValidate className="mt-6 space-y-4">
          {error && (
            <p role="alert" className="rounded-xl border border-danger/30 bg-danger/8 px-3.5 py-2.5 text-sm text-danger">{error}</p>
          )}
          <Field label="Current (temporary) password" htmlFor="gate-current">
            <Input id="gate-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} placeholder="••••••••••" />
          </Field>
          <Field label="New password" htmlFor="gate-next">
            <Input id="gate-next" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="At least 10 characters" />
          </Field>
          <Field label="Confirm new password" htmlFor="gate-confirm">
            <Input id="gate-confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} placeholder="Repeat the new password" />
          </Field>
          <div className="flex items-center gap-3 pt-1">
            <Button type="submit" size="lg" fullWidth loading={busy}>Save and continue</Button>
            <Button type="button" variant="ghost" leftIcon={<LogOut className="h-4 w-4" />} onClick={() => void logout()}>Sign out</Button>
          </div>
        </form>
      </div>
    </div>
  );
}
