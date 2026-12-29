"use client";

import { useMemo, useState } from "react";
import { KeyRound, Laptop, LogOut, RefreshCw, ShieldAlert, ShieldCheck, Smartphone, Users } from "lucide-react";
import type { AdminSessionAccount, AdminSessionRow } from "@/services";
import { compareStaff } from "@/lib/permissions";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { sessionService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useMinuteClock } from "@/hooks/use-clock";
import { useAuth } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { SearchInput } from "@/components/ui/controls";
import { ConfirmDialog } from "@/components/ui/modal";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { RoleBadge, AccountStatusBadge } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

/**
 * Sessions & Tokens — administrative session management for every dashboard
 * account the viewer is permitted to see.
 *
 * Authorization is the server's: `view:sessions` to read, `manage:sessions` to
 * act, the rank ceiling per account, and `view:ip_details` for any network
 * data. The UI mirrors those rules (no action is offered where the server would
 * refuse), but every request is re-authorized server-side — hiding a button is
 * never the control. Only fields the backend genuinely records are displayed.
 */
export default function SessionsToolPage() {
  return (
    <RequirePermission permission="view:admin_sessions">
      <ToolPage
        title="Sessions & Tokens"
        description="Active sessions across every account you're permitted to administer, with revocation and token rotation."
        icon={KeyRound}
      >
        <SessionsTool />
      </ToolPage>
    </RequirePermission>
  );
}

type Scope = "all" | "mine" | "others";

function SessionsTool() {
  const toast = useToast();
  const now = useMinuteClock();
  const { readOnly } = useAuth();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [selected, setSelected] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AdminSessionRow | null>(null);
  const [revokeAccount, setRevokeAccount] = useState<AdminSessionAccount | null>(null);
  const [rotateTarget, setRotateTarget] = useState<AdminSessionAccount | null>(null);
  const [busy, setBusy] = useState(false);

  const { data, loading, error, reload } = useAsync(() => sessionService.listAll(), [], { key: "tools:sessions" });

  const accounts = useMemo(() => {
    const rows = data?.accounts ?? [];
    return [...rows].sort((a, b) => compareStaff({ role: a.rank, modId: a.modId, id: a.id }, { role: b.rank, modId: b.modId, id: b.id }));
  }, [data]);

  const sessionsByAccount = useMemo(() => {
    const map = new Map<string, AdminSessionRow[]>();
    for (const s of data?.sessions ?? []) {
      const list = map.get(s.userId) ?? [];
      list.push(s);
      map.set(s.userId, list);
    }
    return map;
  }, [data]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return accounts.filter((a) => {
      if (scope === "mine" && !a.self) return false;
      if (scope === "others" && a.self) return false;
      if (q && !`${a.displayName} ${a.username} ${a.modId} ${a.rank}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [accounts, query, scope]);

  const totalSessions = data?.sessions.length ?? 0;
  const canManage = (data?.canManage ?? false) && !readOnly;

  const run = async (fn: () => Promise<unknown>, success: string, detail?: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(success, detail);
      reload();
    } catch (e) {
      toast.error("Action rejected", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
      setRevokeTarget(null);
      setRevokeAccount(null);
      setRotateTarget(null);
    }
  };

  if (readOnly) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
          <p className="text-sm leading-6 text-muted">
            Session and token administration is unavailable while impersonating — the portal keeps it to the real signed-in account.
          </p>
        </div>
      </Card>
    );
  }

  if (error) return <ErrorState title="Couldn't load sessions" description={error} onRetry={reload} />;
  if (loading || !data) return <SkeletonList rows={6} />;

  return (
    <div className="space-y-6">
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <StatCard label="Accounts in scope" value={accounts.length} icon={Users} tone="accent" hint="Within your rank ceiling" />
        <StatCard label="Active sessions" value={totalSessions} icon={Laptop} tone="info" />
        <StatCard label="Accounts signed in" value={sessionsByAccount.size} icon={ShieldCheck} tone="success" />
        <StatCard label="Stale tokens" value={data.sessions.filter((s) => s.stale).length} icon={ShieldAlert} tone={data.sessions.some((s) => s.stale) ? "warning" : "neutral"} hint="Already rejected at sign-in" />
      </div>

      {!data.canViewIp && (
        <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs leading-5 text-muted">
          Network addresses are not included in these responses. Viewing them requires the explicit IP details permission.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={query} onChange={setQuery} placeholder="Search accounts…" ariaLabel="Search accounts" className="max-w-sm flex-1" />
        <div className="flex gap-1.5" role="group" aria-label="Account scope">
          {([["all", "All"], ["mine", "My account"], ["others", "Other accounts"]] as Array<[Scope, string]>).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setScope(id)}
              aria-pressed={scope === id}
              className={cn("rounded-full px-3 py-1.5 text-xs font-medium transition motion-reduce:transition-none", scope === id ? "bg-accent/12 text-accent ring-1 ring-accent/30" : "bg-surface-2 text-muted hover:text-fg")}
            >
              {label}
            </button>
          ))}
        </div>
        <Button size="sm" variant="ghost" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={reload}>Refresh</Button>
      </div>

      {visible.length === 0 ? (
        <EmptyState icon={Users} title="No accounts match" description="Try a different search or scope." />
      ) : (
        <div className="space-y-3">
          {visible.map((account) => {
            const sessions = sessionsByAccount.get(account.id) ?? [];
            const open = selected === account.id;
            return (
              <Card key={account.id} padding="none" className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => setSelected(open ? null : account.id)}
                  aria-expanded={open}
                  className="flex w-full flex-wrap items-center gap-3 p-4 text-left transition hover:bg-surface-2/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 motion-reduce:transition-none"
                >
                  <Avatar name={account.displayName} src={account.avatar} size="md" rank={account.rank} />
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="truncate text-sm font-semibold text-fg">{account.displayName}</span>
                      <RoleBadge role={account.rank} size="sm" />
                      <AccountStatusBadge status={account.status} />
                      {account.self && <Badge tone="accent" size="sm">You</Badge>}
                      {!account.manageable && <Badge tone="neutral" size="sm">Read-only</Badge>}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {account.modId} · @{account.username} · token v{account.tokenVersion}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span className="block text-sm font-semibold text-fg">{sessions.length}</span>
                    <span className="block text-[11px] text-subtle">session{sessions.length === 1 ? "" : "s"}</span>
                  </span>
                </button>

                {open && (
                  <div className="border-t border-border bg-surface-2/40 p-4">
                    {sessions.length === 0 ? (
                      <EmptyState compact icon={Laptop} title="No active sessions" description="This account isn't signed in anywhere." />
                    ) : (
                      <ul className="space-y-2.5">
                        {sessions.map((s) => {
                          const expired = new Date(s.expiresAt) < now;
                          return (
                            <li key={s.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-surface p-3">
                              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-surface-3 text-muted">
                                {/iphone|android|mobile|ios|pad/i.test(s.device) ? <Smartphone className="h-4 w-4" /> : <Laptop className="h-4 w-4" />}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-2">
                                  <span className="truncate text-sm font-medium text-fg">{s.device}</span>
                                  {s.current && <Badge tone="success" size="sm" dot="bg-success">This device</Badge>}
                                  {expired ? <Badge tone="danger" size="sm">Expired</Badge> : <Badge tone="neutral" size="sm">Active</Badge>}
                                  {s.stale && <Badge tone="warning" size="sm">Stale token</Badge>}
                                </span>
                                <span className="mt-0.5 block text-xs text-muted">
                                  active {formatRelative(s.lastActive)} · expires {formatDate(s.expiresAt, "datetime")}
                                </span>
                                <span className="mt-0.5 block text-[11px] text-subtle">
                                  Issued {formatDate(s.issuedAt, "datetime")} · token v{s.tokenVersion}
                                  {data.canViewIp && s.ip ? ` · ${s.ip}` : ""}
                                </span>
                              </span>
                              {canManage && account.manageable && !s.current && (
                                <Button size="xs" variant="ghost" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => setRevokeTarget(s)}>Revoke</Button>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {canManage && account.manageable && (
                      <div className="mt-3 flex flex-wrap justify-end gap-2">
                        {sessions.some((s) => !s.current) && (
                          <Button size="sm" variant="secondary" leftIcon={<LogOut className="h-3.5 w-3.5" />} onClick={() => setRevokeAccount(account)}>
                            Revoke all sessions
                          </Button>
                        )}
                        <Button size="sm" variant="danger" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => setRotateTarget(account)}>
                          Rotate token version
                        </Button>
                      </div>
                    )}
                    {!account.manageable && (
                      <p className="mt-3 text-xs text-subtle">Management actions are unavailable: this account is at or above your own rank.</p>
                    )}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Card>
        <CardHeader title="What this tool reports" description="Only facts the authentication backend actually records." icon={ShieldCheck} />
        <ul className="space-y-1.5 text-sm leading-6 text-muted">
          <li>Device and browser as derived from the user agent at sign-in.</li>
          <li>Issue time, last activity and expiry of each server-side session row.</li>
          <li>The token version the session was issued under, and whether the account has since moved past it.</li>
          <li>Network address only for holders of the explicit IP details permission.</li>
        </ul>
      </Card>

      <ConfirmDialog
        open={!!revokeTarget}
        onClose={() => setRevokeTarget(null)}
        tone="danger"
        confirmLabel="Revoke session"
        title="Revoke this session?"
        description="That device is signed out immediately and must authenticate again."
        onConfirm={() => run(() => sessionService.revokeForAccount(revokeTarget!.id), "Session revoked")}
        loading={busy}
      />
      <ConfirmDialog
        open={!!revokeAccount}
        onClose={() => setRevokeAccount(null)}
        tone="danger"
        confirmLabel="Revoke all sessions"
        title={`Revoke every session for ${revokeAccount?.displayName ?? ""}?`}
        description="Every device holding a session for this account is signed out. Your own current session is kept."
        onConfirm={() => run(() => sessionService.revokeAccountSessions(revokeAccount!.id), "Sessions revoked")}
        loading={busy}
      />
      <ConfirmDialog
        open={!!rotateTarget}
        onClose={() => setRotateTarget(null)}
        tone="danger"
        confirmLabel="Rotate now"
        title={`Rotate the token version for ${rotateTarget?.displayName ?? ""}?`}
        description="Every access token issued under the old version is rejected immediately and every session for the account ends."
        onConfirm={() => run(() => sessionService.rotateTokenVersion(rotateTarget!.id, rotateTarget!.id), "Token version rotated", "Existing tokens for that account are now invalid.")}
        loading={busy}
      />
    </div>
  );
}
