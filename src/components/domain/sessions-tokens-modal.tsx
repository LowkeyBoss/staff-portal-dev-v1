"use client";

import { useMemo, useState } from "react";
import { History, KeyRound, Laptop, LogOut, MonitorSmartphone, ShieldCheck, Smartphone } from "lucide-react";
import { APP_CONFIG, IS_DEMO } from "@/config/app.config";
import type { SessionInfo } from "@/lib/types";
import { formatDate, formatRelative } from "@/lib/utils";
import { authService, sessionService } from "@/services";
import { useAuth } from "@/providers/auth-provider";
import { useMinuteClock } from "@/hooks/use-clock";
import { useToast } from "@/components/ui/toast";
import { useAsync } from "@/hooks/use-async";
import { Modal, ConfirmDialog } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { SearchInput } from "@/components/ui/controls";

type Filter = "all" | "current" | "other";

/**
 * Sessions & tokens — the tool's dedicated surface (replaces the old
 * redirect into Staff Management). Shows only what the server returns for the
 * signed-in account: device, activity, expiry and — only when the account
 * holds the explicit IP permission — location (the API redacts it otherwise;
 * nothing is hidden client-side as a substitute). No token data is invented:
 * the only token facts shown are the version, TTL policy and expiry the API
 * already reports.
 */
export function SessionsTokensModal({ open, onClose }: { open: boolean; onClose(): void }) {
  // The body only mounts while open, so all of its state resets on close.
  if (!open) return null;
  return <SessionsTokensBody onClose={onClose} />;
}

function SessionsTokensBody({ onClose }: { onClose(): void }) {
  const { user, readOnly, can } = useAuth();
  const toast = useToast();
  const now = useMinuteClock();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [revokeTarget, setRevokeTarget] = useState<SessionInfo | null>(null);
  const [rotateOpen, setRotateOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  // Session details are unavailable while impersonating (the API 403s them),
  // so don't fetch in that mode.
  const { data, loading, error, reload, setData } = useAsync(
    async () => {
      if (!user || readOnly) return { sessions: [] as SessionInfo[], logins: [] as Awaited<ReturnType<typeof authService.getLoginHistory>> };
      const [sessions, logins] = await Promise.all([authService.listSessions(user.id), authService.getLoginHistory(user.id)]);
      return { sessions, logins };
    },
    [user?.id, readOnly],
  );

  const sessions = useMemo(() => data?.sessions ?? [], [data]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return sessions.filter((s) => {
      if (filter === "current" && !s.current) return false;
      if (filter === "other" && s.current) return false;
      if (q && !`${s.device} ${s.location}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [sessions, query, filter]);

  if (!user) return null;

  const revoke = async (s: SessionInfo) => {
    setBusy(true);
    try {
      await authService.revokeSession(s.id, user.id);
      setData((d) => (d ? { ...d, sessions: d.sessions.filter((x) => x.id !== s.id) } : d));
      setRevokeTarget(null);
      toast.success("Session revoked", "That device must sign in again.");
    } catch (err) {
      toast.error("Unable to revoke session", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const revokeOthers = async () => {
    setBusy(true);
    try {
      await authService.revokeOtherSessions(user.id);
      setData((d) => (d ? { ...d, sessions: d.sessions.filter((s) => s.current) } : d));
      toast.success("Signed out everywhere else", "Every other device now needs a fresh sign-in.");
    } catch (err) {
      toast.error("Unable to revoke sessions", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    setBusy(true);
    try {
      await sessionService.rotateTokenVersion(user.id, user.id);
      setRotateOpen(false);
      toast.success("Token version rotated", "Sessions using the old token version are rejected. Other devices must sign in again.");
    } catch (err) {
      toast.error("Unable to rotate token", err instanceof Error ? err.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const chip = (id: Filter, label: string, count: number) => (
    <button key={id} type="button" onClick={() => setFilter(id)} aria-pressed={filter === id} className={`rounded-full px-3 py-1 text-xs font-medium transition ${filter === id ? "bg-accent/12 text-accent ring-1 ring-accent/30" : "bg-surface-2 text-muted hover:text-fg"}`}>
      {label} <span className="opacity-70">{count}</span>
    </button>
  );

  return (
    <>
      <Modal open onClose={onClose} size="lg" title="Sessions & tokens" description="Every device holding a valid token for this account, plus the token version protecting it.">
        <div className="space-y-5">
          {readOnly && (
            <div className="flex items-start gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
              <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
              <span>Session details are unavailable while impersonating — the portal keeps session and token administration to the real signed-in account.</span>
            </div>
          )}

          {!readOnly && error && <ErrorState compact title="Couldn't load sessions" description={error} onRetry={reload} />}

          {!readOnly && (loading || !data) && !error && (
            <div className="space-y-3">
              <SkeletonList rows={3} />
              <p className="text-xs text-subtle">Loading sessions for your account…</p>
            </div>
          )}

          {!readOnly && data && !error && (
            <>
              {/* Active sessions */}
              <section aria-label="Active sessions">
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <h3 className="mr-auto text-sm font-semibold text-fg">Active sessions</h3>
                  <div className="flex gap-1.5">
                    {chip("all", "All", sessions.length)}
                    {chip("current", "This device", sessions.filter((s) => s.current).length)}
                    {chip("other", "Other", sessions.filter((s) => !s.current).length)}
                  </div>
                </div>
                {sessions.length > 0 && (
                  <div className="mb-3">
                    <SearchInput value={query} onChange={setQuery} placeholder="Search device or location…" ariaLabel="Search sessions" />
                  </div>
                )}
                {sessions.length === 0 ? (
                  <EmptyState compact icon={Laptop} title="No active sessions" description="You're not signed in anywhere." />
                ) : visible.length === 0 ? (
                  <EmptyState compact icon={Laptop} title="No matching sessions" description="Try a different search or filter." />
                ) : (
                  <ul className="max-h-[46vh] space-y-2.5 overflow-y-auto pr-1">
                    {visible.map((s) => {
                      const expired = new Date(s.expiresAt) < now;
                      return (
                        <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-2/50 p-3">
                          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted">
                            {/iphone|android|mobile|pad/i.test(s.device) ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex flex-wrap items-center gap-2">
                              <span className="truncate text-sm font-medium text-fg">{s.device}</span>
                              {s.current && <Badge tone="success" size="sm" dot="bg-success">This device</Badge>}
                              {expired ? <Badge tone="danger" size="sm">Expired</Badge> : <Badge tone="neutral" size="sm">Active</Badge>}
                            </span>
                            <span className="mt-0.5 block text-xs text-muted">
                              {s.location} · active {formatRelative(s.lastActive)} · expires {formatDate(s.expiresAt, "datetime")}
                            </span>
                            <span className="mt-0.5 block text-[11px] text-subtle">Issued {formatDate(s.issuedAt, "datetime")} · token v{s.tokenVersion}</span>
                          </span>
                          {!s.current && !expired && (
                            <Button size="xs" variant="ghost" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => setRevokeTarget(s)}>
                              Revoke
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {sessions.filter((s) => !s.current).length > 0 && (
                  <div className="mt-3 flex justify-end">
                    <Button size="sm" variant="secondary" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => void revokeOthers()}>
                      Sign out everywhere else
                    </Button>
                  </div>
                )}
              </section>

              {/* Token facts — only what the server reports */}
              <section aria-label="Access token" className="rounded-xl border border-border bg-surface-2/50 p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-accent/12 text-accent"><KeyRound className="h-4 w-4" /></span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-fg">Access token · version {user.account.tokenVersion}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Tokens expire {APP_CONFIG.auth.accessTokenTtlMinutes} minutes after sign-in. Sessions holding an older token version are rejected immediately.
                    </p>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!can("manage:sessions") || busy}
                    title={can("manage:sessions") ? "Reject every session using the current token version" : "Requires the manage:sessions permission"}
                    onClick={() => setRotateOpen(true)}
                  >
                    Rotate token version
                  </Button>
                </div>
                {!can("manage:sessions") && (
                  <p className="mt-2 text-[11px] text-subtle">Rotating the token version is restricted to staff with the manage:sessions permission.</p>
                )}
              </section>

              {/* Recent sign-ins */}
              {data.logins.length > 0 && (
                <section aria-label="Recent sign-ins">
                  <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-fg"><History className="h-4 w-4 text-subtle" /> Recent sign-ins</h3>
                  <ul className="max-h-[32vh] space-y-1.5 overflow-y-auto pr-1">
                    {data.logins.slice(0, 8).map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg px-1 py-1.5 text-sm">
                        <span className="flex min-w-0 items-center gap-2">
                          <MonitorSmartphone className="h-3.5 w-3.5 shrink-0 text-subtle" aria-hidden />
                          <span className="truncate text-fg">{l.device}</span>
                          <span className="truncate text-xs text-muted">{l.location}</span>
                        </span>
                        <span className="flex items-center gap-2 text-xs text-muted">
                          <Badge tone={l.success ? "success" : "danger"} size="sm">{l.success ? "Success" : "Failed"}</Badge>
                          {formatRelative(l.at)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          {IS_DEMO && !readOnly && (
            <p className="rounded-lg bg-surface-2/60 px-3 py-2 text-[11px] leading-5 text-subtle">
              Demo mode: sessions are simulated per browser. Location is shown only because the demo account carries the IP-visibility permission; without it the server returns no IP data at all.
            </p>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          if (revokeTarget) void revoke(revokeTarget);
        }}
        tone="danger"
        loading={busy}
        title={`Revoke ${revokeTarget?.device ?? "session"}?`}
        description="That device is signed out immediately and must authenticate again. This action is recorded in the audit log."
        confirmLabel="Revoke session"
      />
      <ConfirmDialog
        open={rotateOpen}
        onClose={() => setRotateOpen(false)}
        onConfirm={() => void rotate()}
        loading={busy}
        tone="danger"
        title="Rotate the token version?"
        description="Every session using the current token version is rejected. You keep your own session; every other device must sign in again."
        confirmLabel="Rotate now"
      />
    </>
  );
}
