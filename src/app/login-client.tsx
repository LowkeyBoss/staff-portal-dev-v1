"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Ban, CalendarX2, Eye, EyeOff, KeyRound, LockKeyhole, ShieldCheck, Sparkles, TriangleAlert, UserRound, Users } from "lucide-react";
import { APP_CONFIG, IS_PRODUCTION, SHOW_DEMO_UI } from "@/config/app.config";
import { ROLE_META, ROLE_ORDER } from "@/lib/permissions";
import { AuthError, isAuthError } from "@/lib/auth-error";
import type { LoginFailure } from "@/lib/types";
import { cn, formatDate } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { MetaIcon } from "@/components/ui/icon";
import { AmbientBackground, Logo, Wordmark } from "@/components/domain/logo";
import { LOGIN_BACKGROUND, pickLoginBackground } from "@/config/login-background";

export function LoginClient() {
  return (
    <Suspense fallback={null}>
      <LoginScreen />
    </Suspense>
  );
}

function LoginScreen() {
  const { status, login } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const toast = useToast();
  // Same-origin return paths only — rejects protocol-relative, absolute and backslash paths.
  // Normal sign-in always lands on the dashboard; return paths are handled by
  // validated OAuth state, never by a user-controllable query parameter.
  const next = "/dashboard";
  const reason = params.get("reason");
  const queryError = params.get("error");

  const [identifier, setIdentifier] = useState(SHOW_DEMO_UI ? APP_CONFIG.demoUser.username : "");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [remember, setRemember] = useState(true);
  const [errors, setErrors] = useState<{ identifier?: string; password?: string }>({});
  const [failure, setFailure] = useState<LoginFailure | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (status === "authenticated") router.replace(next);
  }, [status, router, next]);

  useEffect(() => {
    if (!reason && !queryError) return;
    const map: Record<string, LoginFailure> = {
      expired: { code: "token_expired", message: "Your session expired. Sign in again to continue." },
      token_version: { code: "token_version", message: "Your session was invalidated by an administrator. Sign in again." },
      account_disabled: { code: "account_disabled", message: "Your account has been temporarily disabled." },
      account_terminated: { code: "account_terminated", message: "Your staff account has been terminated." },
    };
    // eslint-disable-next-line react-hooks/set-state-in-effect -- URL error details initialize the sign-in feedback after navigation.
    setFailure(map[reason ?? ""] ?? (queryError ? { code: "server_error", message: queryError } : null));
  }, [reason, queryError]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const nextErrors: typeof errors = {};
    if (!identifier.trim()) nextErrors.identifier = "Enter your username or email.";
    if (!password) nextErrors.password = "Enter your password.";
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;
    setSubmitting(true);
    setFailure(null);
    try {
      const user = await login(identifier, password, remember);
      toast.success(`Welcome back, ${user.displayName}`, "Signed in to the Pride Haven Staff Portal.");
      router.replace(next);
    } catch (err) {
      if (isAuthError(err)) {
        setFailure({ code: err.code, message: err.message, reason: err.reason, since: err.since });
      } else {
        setFailure({ code: "server_error", message: err instanceof Error ? err.message : "Unable to sign in right now." });
      }
      setSubmitting(false);
    }
  };

  const useDemo = () => {
    setIdentifier(APP_CONFIG.demoUser.username);
    setPassword(APP_CONFIG.auth.demoPassword);
    setErrors({});
    setFailure(null);
  };

  const blocked = failure?.code === "account_disabled" || failure?.code === "account_terminated";

  return (
    <div className="relative min-h-screen lg:grid lg:grid-cols-[1.1fr_1fr]">
      <LoginBackdrop />
      {LOGIN_BACKGROUND.showAurora && <AmbientBackground intense />}

      {/* Brand panel */}
      <section className="relative hidden overflow-hidden lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
        <div className="absolute inset-0 -z-10 bg-gradient-to-br from-violet-600/20 via-fuchsia-500/10 to-cyan-400/15 dark:from-violet-700/25 dark:via-fuchsia-600/12 dark:to-cyan-500/12" aria-hidden />
        <div className="absolute inset-y-0 right-0 w-px bg-gradient-to-b from-transparent via-border-strong to-transparent" aria-hidden />
        <Wordmark />
        <div className="max-w-xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-border-strong bg-surface/50 px-3 py-1 text-xs font-medium text-muted backdrop-blur">
            <Sparkles className="h-3.5 w-3.5 text-accent" /> Internal staff platform
          </span>
          <h1 className="mt-6 font-display text-5xl font-semibold leading-[1.05] tracking-tight text-fg xl:text-6xl">
            Welcome back.
            <span className="mt-2 block text-gradient">Your team is waiting.</span>
          </h1>
          <p className="mt-6 max-w-md text-lg leading-8 text-muted">The official headquarters for the Pride Haven staff team. Handbook, training, evaluations, calendar and everything in between.</p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2">
            {[
              { icon: ShieldCheck, title: "Moderation guide", text: "Procedures and punishments at a glance." },
              { icon: Users, title: "Staff directory", text: "Know who's on shift and how to reach them." },
              { icon: Sparkles, title: "Training & standing", text: "Track your growth, quarter by quarter." },
              { icon: LockKeyhole, title: "Token-secured", text: "Short-lived access tokens, revocable sessions." },
            ].map((f) => (
              <li key={f.title} className="flex gap-3 rounded-2xl border border-border bg-surface/50 p-4 backdrop-blur">
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><f.icon className="h-4 w-4" /></span>
                <span>
                  <span className="block text-sm font-semibold text-fg">{f.title}</span>
                  <span className="block text-[13px] text-muted">{f.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </div>
        <div className="flex items-center gap-3 text-sm text-muted">
          <div className="flex -space-x-1.5">
            {ROLE_ORDER.map((r) => (
              <span
                key={r}
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full ring-2 ring-surface"
                style={{ background: `color-mix(in oklab, ${ROLE_META[r].hex} 20%, var(--surface))`, color: ROLE_META[r].hex, boxShadow: `inset 0 0 0 1px color-mix(in oklab, ${ROLE_META[r].hex} 45%, transparent)` }}
                title={ROLE_META[r].label}
              >
                <MetaIcon name={ROLE_META[r].icon} src={ROLE_META[r].customIcon} className="h-4 w-4" />
              </span>
            ))}
          </div>
          <span>Junior Moderator to Owner. One team, one portal.</span>
        </div>
      </section>

      {/* Form panel */}
      <section className="flex min-h-screen flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="mb-8 flex flex-col items-center text-center lg:hidden">
          <Logo size={56} />
          <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight text-fg">Welcome back.</h1>
          <p className="mt-1 text-sm text-muted">Sign in to the Pride Haven Staff Portal.</p>
        </div>

        <div className="w-full max-w-md animate-fade-up rounded-3xl border border-border-strong bg-surface/80 p-6 shadow-pop backdrop-blur-xl sm:p-8">
          {blocked ? (
            <BlockedAccount failure={failure!} onBack={() => { setFailure(null); setPassword(""); }} />
          ) : (
            <>
              <div className="hidden lg:block">
                <h2 className="font-display text-2xl font-semibold tracking-tight text-fg">Sign in</h2>
                <p className="mt-1 text-sm text-muted">Sign in to the Pride Haven Staff Portal.</p>
              </div>

              <form onSubmit={submit} noValidate className="mt-2 space-y-5 lg:mt-6">
                {failure && !blocked && (
                  <div role="alert" className={cn("flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm", failure.code === "invalid_credentials" || failure.code === "server_error" ? "border-danger/30 bg-danger/8 text-danger" : "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300")}>
                    <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{failure.message}</span>
                  </div>
                )}
                <Field label="Username or email" htmlFor="identifier" error={errors.identifier} required>
                  <Input id="identifier" name="identifier" autoComplete="username" value={identifier} onChange={(e) => setIdentifier(e.target.value)} invalid={!!errors.identifier} placeholder="carlos or carlos@pridehaven.gg" leftIcon={<UserRound className="h-4 w-4" />} />
                </Field>
                <Field label="Password" htmlFor="password" error={errors.password} required>
                  <Input
                    id="password"
                    name="password"
                    type={show ? "text" : "password"}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    invalid={!!errors.password}
                    placeholder="••••••••••"
                    leftIcon={<KeyRound className="h-4 w-4" />}
                    rightSlot={
                      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} aria-pressed={show} className="rounded-lg p-1.5 text-subtle transition hover:bg-surface-3 hover:text-fg">
                        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    }
                  />
                </Field>
                <div className="flex items-center justify-between gap-3">
                  <Checkbox checked={remember} onChange={setRemember} label="Remember me" />
                  <button type="button" onClick={() => toast.info("Password resets are handled by an administrator", "Ask in #staff-help and we'll sort it out.")} className="text-sm font-medium text-accent hover:underline">Forgot password?</button>
                </div>
                <Button type="submit" size="lg" fullWidth loading={submitting} rightIcon={<ArrowRight className="h-4 w-4" />}>
                  {submitting ? "Verifying…" : "Sign in"}
                </Button>
              </form>

              <div className="my-5 flex items-center gap-3 text-xs text-subtle">
                <span className="h-px flex-1 bg-border" />or<span className="h-px flex-1 bg-border" />
              </div>

              {IS_PRODUCTION ? (
                <Button variant="secondary" size="lg" fullWidth onClick={() => router.push(`/api/auth/discord?next=${encodeURIComponent(next)}`)} leftIcon={<DiscordMark />}>
                  Continue with Discord
                </Button>
              ) : (
                <button type="button" disabled className="flex h-12 w-full cursor-not-allowed items-center justify-center gap-2 rounded-xl border border-border bg-surface-2/60 text-sm font-medium text-subtle" aria-disabled title="Discord sign-in becomes available once the backend is deployed in production mode">
                  <DiscordMark />
                  Continue with Discord
                  <span className="rounded-md bg-surface-3 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide">Unavailable in demo</span>
                </button>
              )}

              {SHOW_DEMO_UI && (
                <div className="mt-6 rounded-2xl border border-accent/25 bg-accent/8 p-4">
                  <p className="flex items-center gap-2 text-sm font-semibold text-fg"><span className="h-2 w-2 animate-pulse-soft rounded-full bg-accent" aria-hidden />{APP_CONFIG.environmentLabel}</p>
                  <p className="mt-1 text-[13px] leading-6 text-muted">
                    Sign in as <span className="font-medium text-fg">{APP_CONFIG.demoUser.username}</span> (Owner) or any staff username: <span className="font-mono text-xs">amai</span> (Admin), <span className="font-mono text-xs">yuko</span> (Moderator) or <span className="font-mono text-xs">bob</span> (Junior Mod), with the password <span className="rounded-md bg-surface-3 px-1.5 py-0.5 font-mono text-xs text-fg">{APP_CONFIG.auth.demoPassword}</span>.
                  </p>
                  <p className="mt-1.5 text-[12px] leading-5 text-subtle">Try <span className="font-mono">lena</span> (disabled account) or <span className="font-mono">riley</span> (terminated account) to see the blocked-access screens.</p>
                  <Button variant="subtle" size="sm" className="mt-3" onClick={useDemo}>Fill demo credentials</Button>
                </div>
              )}

              {IS_PRODUCTION && (
                <p className="mt-5 text-center text-[11px] leading-5 text-subtle">
                  Access requires a valid token issued by the Pride Haven backend. Tokens expire after {APP_CONFIG.auth.accessTokenTtlMinutes} minutes and can be revoked by administrators at any time.
                </p>
              )}
            </>
          )}
        </div>
        <p className="mt-6 text-center text-xs text-subtle">© {new Date().getFullYear()} Pride Haven · Staff access only</p>
      </section>
    </div>
  );
}

/** Renders the configured login backdrop (default gradient, fixed image, or a rotating pick). */
function LoginBackdrop() {
  const [image, setImage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const chosen = pickLoginBackground();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- The rotating login background is selected only in the browser.
    setImage(chosen);
    if (!chosen) return;
    const img = new window.Image();
    img.onload = () => setLoaded(true);
    img.src = chosen;
  }, []);

  if (!image) return null;
  return (
    <div className="pointer-events-none fixed inset-0 -z-20 overflow-hidden bg-bg" aria-hidden>
      {/* The image itself is fully static (no Ken-Burns pan/zoom drift) per
         the current design; only the initial fade-in once it has loaded. */}
      <div
        className={cn("absolute inset-0 bg-cover bg-center transition-opacity duration-[1200ms]", loaded ? "opacity-100" : "opacity-0")}
        style={{ backgroundImage: `url(${image})`, filter: LOGIN_BACKGROUND.blur ? `blur(${LOGIN_BACKGROUND.blur}px)` : undefined }}
      />
      <div className="absolute inset-0" style={{ background: `color-mix(in oklab, var(--bg) ${LOGIN_BACKGROUND.scrim}%, transparent)` }} />
      <div className="absolute inset-0 bg-gradient-to-r from-bg/70 via-transparent to-bg/85" />
    </div>
  );
}

function BlockedAccount({ failure, onBack }: { failure: LoginFailure; onBack(): void }) {
  const terminated = failure.code === "account_terminated";
  const Icon = terminated ? Ban : CalendarX2;
  return (
    <div className="animate-fade-in">
      <span className={cn("grid h-14 w-14 place-items-center rounded-2xl", terminated ? "bg-danger/12 text-danger" : "bg-amber-500/15 text-amber-600 dark:text-amber-300")}>
        <Icon className="h-7 w-7" />
      </span>
      <h2 className="mt-4 font-display text-2xl font-semibold tracking-tight text-fg">{terminated ? "Account terminated" : "Account temporarily disabled"}</h2>
      <p className="mt-2 text-sm leading-6 text-muted">
        {terminated
          ? "Your credentials are correct, but this account has been terminated from the Pride Haven staff team. Access to the dashboard is permanently revoked."
          : "Your credentials are correct, but this account has been temporarily disabled by administration. You can't access the dashboard until it is re-enabled."}
      </p>
      {failure.reason && (
        <div className={cn("mt-4 rounded-xl border p-3.5", terminated ? "border-danger/30 bg-danger/8" : "border-amber-500/30 bg-amber-500/8")}>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-subtle">Reason</p>
          <p className="mt-1 text-sm leading-6 text-fg">{failure.reason}</p>
          {failure.since && <p className="mt-2 text-xs text-muted">Effective {formatDate(failure.since, "long")}</p>}
        </div>
      )}
      <div className="mt-5 rounded-xl border border-border bg-surface-2/60 p-3.5 text-sm text-muted">
        {terminated ? "If you believe this is a mistake, contact an administrator in Discord." : "Ask administration in Discord for more details."}
      </div>
      <Button variant="secondary" fullWidth className="mt-5" onClick={onBack}>Back to sign in</Button>
    </div>
  );
}

function DiscordMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-4.5 w-4.5 fill-current" aria-hidden>
      <path d="M20.3 4.4A19.8 19.8 0 0 0 15.4 3l-.2.4a13.5 13.5 0 0 1 3.3 1.7 15.6 15.6 0 0 0-13 0A13.5 13.5 0 0 1 8.8 3.4L8.6 3a19.8 19.8 0 0 0-4.9 1.4C.6 9.1-.3 13.7.2 18.2A20 20 0 0 0 6.3 21l1.3-2a12.7 12.7 0 0 1-2-1l.5-.4a14.2 14.2 0 0 0 12 0l.5.4a12.7 12.7 0 0 1-2 1l1.3 2a20 20 0 0 0 6.1-2.8c.6-5.2-.9-9.8-3.7-13.8ZM8.5 15.4c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Zm7 0c-1.2 0-2.2-1.1-2.2-2.4s1-2.4 2.2-2.4 2.2 1.1 2.2 2.4-1 2.4-2.2 2.4Z" />
    </svg>
  );
}
