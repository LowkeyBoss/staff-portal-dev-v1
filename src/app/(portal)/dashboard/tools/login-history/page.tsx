"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, ChevronLeft, ChevronRight, Clock, Fingerprint, History, KeyRound, LogIn, LogOut, RefreshCw, ShieldAlert, ShieldCheck, Users } from "lucide-react";
import type { LoginHistoryAccount, LoginHistoryPage, LoginHistoryRecord } from "@/services";
import { compareStaff } from "@/lib/permissions";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { loginHistoryService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { useAuth } from "@/providers/auth-provider";
import { Card, CardHeader, StatCard } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar } from "@/components/ui/avatar";
import { Modal } from "@/components/ui/modal";
import { SearchInput } from "@/components/ui/controls";
import { EmptyState, ErrorState, SkeletonList, Spinner } from "@/components/ui/feedback";
import { AccountStatusBadge, RoleBadge } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

/**
 * Login History — a dedicated security tool for investigating sign-in activity
 * on staff accounts. Deliberately **not** another view of the Audit Log: it is
 * scoped to one account at a time, covers only authentication events, and pages
 * server-side so a long history stays fast.
 *
 * Access requires `view:login_history` (Owner by default, grantable through the
 * Global Permissions Manager). The server re-authorizes every request, applies
 * the rank ceiling per account, and only includes IP data for holders of
 * `view:ip_details`. Nothing here is surfaced on staff profiles or other pages.
 */
export default function LoginHistoryToolPage() {
  return (
    <RequirePermission permission="view:login_history">
      <ToolPage
        title="Login History"
        description="Recorded sign-in activity for staff accounts: attempts, outcomes, method and the security events tied to each session."
        icon={Fingerprint}
      >
        <LoginHistoryTool />
      </ToolPage>
    </RequirePermission>
  );
}

function LoginHistoryTool() {
  const { readOnly } = useAuth();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<LoginHistoryAccount | null>(null);
  const { data, loading, error, reload } = useAsync(() => loginHistoryService.listAccounts(), [], { key: "tools:login-history" });

  const accounts = useMemo(() => {
    const rows = data?.accounts ?? [];
    const q = query.trim().toLowerCase();
    return [...rows]
      .filter((a) => !q || `${a.displayName} ${a.username} ${a.modId} ${a.rank}`.toLowerCase().includes(q))
      .sort((a, b) => compareStaff({ role: a.rank, modId: a.modId, id: a.id }, { role: b.rank, modId: b.modId, id: b.id }));
  }, [data, query]);

  if (readOnly) {
    return (
      <Card>
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
          <p className="text-sm leading-6 text-muted">Login history is unavailable while impersonating — this tool is restricted to the real signed-in account.</p>
        </div>
      </Card>
    );
  }

  if (error) return <ErrorState title="Couldn't load login history" description={error} onRetry={reload} />;
  if (loading || !data) return <SkeletonList rows={6} />;

  const withHistory = data.accounts.filter((a) => a.records > 0);
  const totalRecords = data.accounts.reduce((n, a) => n + a.records, 0);

  return (
    <div className="space-y-6">
      <div className="stagger grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <StatCard label="Accounts in scope" value={data.accounts.length} icon={Users} tone="accent" hint="Within your rank ceiling" />
        <StatCard label="Accounts with history" value={withHistory.length} icon={History} tone="info" />
        <StatCard label="Recorded events" value={totalRecords} icon={Clock} tone="violet" />
      </div>

      {!data.canViewIp && (
        <p className="rounded-xl border border-border bg-surface-2/50 p-3 text-xs leading-5 text-muted">
          Network addresses are excluded from these records. Viewing them requires the explicit IP details permission.
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <SearchInput value={query} onChange={setQuery} placeholder="Search accounts…" ariaLabel="Search accounts" className="max-w-sm flex-1" />
        <Button size="sm" variant="ghost" leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={reload}>Refresh</Button>
      </div>

      {accounts.length === 0 ? (
        <EmptyState icon={Users} title="No accounts match" description="Try a different search." />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {accounts.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => setOpen(a)}
              disabled={a.records === 0}
              className={cn(
                "card-hover flex items-center gap-3 rounded-2xl border border-border bg-surface p-4 text-left shadow-card transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 motion-reduce:transition-none",
                a.records === 0 && "cursor-not-allowed opacity-60 hover:translate-y-0",
              )}
            >
              <Avatar name={a.displayName} src={a.avatar} size="md" rank={a.rank} />
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="truncate text-sm font-semibold text-fg">{a.displayName}</span>
                  <RoleBadge role={a.rank} size="sm" />
                  <AccountStatusBadge status={a.status} />
                </span>
                <span className="mt-0.5 block truncate text-xs text-muted">
                  {a.modId} · @{a.username}
                </span>
                <span className="mt-0.5 block text-[11px] text-subtle">
                  {a.records === 0 ? "No recorded sign-in activity" : `${a.records} record${a.records === 1 ? "" : "s"} · last ${formatRelative(a.lastAt!)}`}
                </span>
              </span>
              {a.records > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-subtle" aria-hidden />}
            </button>
          ))}
        </div>
      )}

      {open && <AccountHistoryModal account={open} onClose={() => setOpen(null)} />}
    </div>
  );
}

const PAGE_SIZE = 25;
type Outcome = "all" | "success" | "failure";

const ACTION_META: Record<string, { label: string; icon: typeof LogIn; tone: "success" | "danger" | "warning" | "neutral" | "accent" }> = {
  "auth.login": { label: "Sign-in", icon: LogIn, tone: "success" },
  "auth.login_failed": { label: "Failed sign-in", icon: ShieldAlert, tone: "danger" },
  "auth.logout": { label: "Sign-out", icon: LogOut, tone: "neutral" },
  "auth.session_revoked": { label: "Session revoked", icon: ShieldAlert, tone: "warning" },
  "auth.token_rotated": { label: "Token rotated", icon: KeyRound, tone: "warning" },
  "auth.password_changed": { label: "Password changed", icon: KeyRound, tone: "accent" },
  "auth.impersonate": { label: "Impersonation", icon: ShieldAlert, tone: "warning" },
};

/** Detailed, paginated history for one account. */
function AccountHistoryModal({ account, onClose }: { account: LoginHistoryAccount; onClose(): void }) {
  const [page, setPage] = useState(0);
  const [outcome, setOutcome] = useState<Outcome>("all");
  const [order, setOrder] = useState<"asc" | "desc">("desc");
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [data, setData] = useState<LoginHistoryPage | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sequence = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(search);
      setPage(0);
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const load = useCallback(async () => {
    const id = ++sequence.current;
    setLoading(true);
    try {
      const result = await loginHistoryService.history({ staffId: account.id, limit: PAGE_SIZE, offset: page * PAGE_SIZE, outcome, q: debounced || undefined, order });
      if (id !== sequence.current) return;
      setData(result);
      setError(null);
    } catch (e) {
      if (id !== sequence.current) return;
      setError(e instanceof Error ? e.message : "Unable to load login history.");
    } finally {
      if (id === sequence.current) setLoading(false);
    }
  }, [account.id, page, outcome, debounced, order]);

  useEffect(() => {
    void load();
  }, [load]);

  const total = data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <Modal open onClose={onClose} size="xl" title={`Login history — ${account.displayName}`} description={`${account.modId} · @${account.username}`}>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-border bg-surface-2/50 p-3">
          <Avatar name={account.displayName} src={account.avatar} size="md" rank={account.rank} />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="truncate text-sm font-semibold text-fg">{account.displayName}</span>
              <RoleBadge role={account.rank} size="sm" />
              <AccountStatusBadge status={account.status} />
            </div>
            <p className="mt-0.5 text-xs text-muted">{account.records} recorded event{account.records === 1 ? "" : "s"} in total</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Search records…" ariaLabel="Search login records" className="min-w-[12rem] flex-1" />
          <div className="flex gap-1.5" role="group" aria-label="Outcome filter">
            {([["all", "All"], ["success", "Successful"], ["failure", "Failed"]] as Array<[Outcome, string]>).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setOutcome(id); setPage(0); }}
                aria-pressed={outcome === id}
                className={cn("rounded-full px-3 py-1.5 text-xs font-medium transition motion-reduce:transition-none", outcome === id ? "bg-accent/12 text-accent ring-1 ring-accent/30" : "bg-surface-2 text-muted hover:text-fg")}
              >
                {label}
              </button>
            ))}
          </div>
          <Button size="sm" variant="ghost" leftIcon={<ArrowDownUp className="h-3.5 w-3.5" />} onClick={() => { setOrder((o) => (o === "desc" ? "asc" : "desc")); setPage(0); }}>
            {order === "desc" ? "Newest first" : "Oldest first"}
          </Button>
        </div>

        <div className="min-h-[18rem]">
          {error ? (
            <ErrorState compact title="Couldn't load records" description={error} onRetry={() => void load()} />
          ) : loading && !data ? (
            <div className="space-y-3 py-6">
              <Spinner label="Loading login history" />
              <SkeletonList rows={5} />
            </div>
          ) : !data || data.records.length === 0 ? (
            <EmptyState
              compact
              icon={History}
              title={debounced || outcome !== "all" ? "No matching records" : "No login history"}
              description={debounced || outcome !== "all" ? "Try a different search or filter." : "The portal has not recorded any authentication activity for this account."}
            />
          ) : (
            <ul className={cn("space-y-2 transition-opacity motion-reduce:transition-none", loading && "opacity-60")} aria-busy={loading}>
              {data.records.map((r) => (
                <RecordRow key={r.id} record={r} canViewIp={data.canViewIp} />
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3">
          <p className="text-xs text-muted">
            {total === 0 ? "No records" : `Showing ${page * PAGE_SIZE + 1}–${Math.min(total, (page + 1) * PAGE_SIZE)} of ${total}`}
          </p>
          <div className="flex items-center gap-2">
            <Button size="xs" variant="secondary" leftIcon={<ChevronLeft className="h-3.5 w-3.5" />} disabled={page === 0 || loading} onClick={() => setPage((p) => Math.max(0, p - 1))}>Previous</Button>
            <span className="text-xs tabular-nums text-muted">{page + 1} / {pages}</span>
            <Button size="xs" variant="secondary" rightIcon={<ChevronRight className="h-3.5 w-3.5" />} disabled={page + 1 >= pages || loading} onClick={() => setPage((p) => p + 1)}>Next</Button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

function RecordRow({ record, canViewIp }: { record: LoginHistoryRecord; canViewIp: boolean }) {
  const meta = ACTION_META[record.action] ?? { label: record.action, icon: History, tone: "neutral" as const };
  const Icon = meta.icon;
  return (
    <li className="flex flex-wrap items-start gap-3 rounded-xl border border-border bg-surface-2/50 p-3">
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", record.success ? "bg-surface-3 text-muted" : "bg-danger/12 text-danger")}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-fg">{meta.label}</span>
          <Badge tone={meta.tone} size="sm">{record.success ? "Success" : "Failed"}</Badge>
          {record.method && <Badge tone="neutral" size="sm">{record.method}</Badge>}
        </span>
        <span className="mt-0.5 block text-xs text-muted">{record.summary}</span>
        {record.detail && <span className="mt-0.5 block text-[11px] text-subtle">{record.detail}</span>}
        <span className="mt-0.5 block text-[11px] text-subtle">
          {formatDate(record.at, "datetime")} · {formatRelative(record.at)}
          {record.sessionId ? ` · session ${record.sessionId}` : ""}
          {canViewIp && record.ip ? ` · ${record.ip}` : ""}
        </span>
      </span>
    </li>
  );
}
