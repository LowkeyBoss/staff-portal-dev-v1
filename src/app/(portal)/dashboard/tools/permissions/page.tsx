"use client";

import { useEffect, useMemo, useState } from "react";
import { Check, KeyRound, RotateCcw, ShieldCheck, Trash2, Undo2, Wrench, X } from "lucide-react";
import type { OverrideEffect, OverrideScope, PermissionOverride } from "@/lib/types";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { ROLE_META, ROLE_ORDER, PERMISSION_KEYS, OWNER_ONLY, evaluatePermission } from "@/lib/permissions";
import { PERMISSION_CATALOG } from "@/config/permissions.catalog";
import { cn, formatDate, formatRelative } from "@/lib/utils";
import { permissionsService, sessionService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { loadPermissionTargets } from "@/services/api/permissions";
import { useAuth, useCurrentUser } from "@/providers/auth-provider";
import { useToast } from "@/components/ui/toast";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Field, Input, Textarea } from "@/components/ui/form";
import { SelectMenu } from "@/components/ui/select-menu";
import { ConfirmDialog } from "@/components/ui/modal";
import { EmptyState, ErrorState, SkeletonList } from "@/components/ui/feedback";
import { Avatar } from "@/components/ui/avatar";
import { RoleBadge, ToneChip } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { ToolPage } from "@/components/domain/tool-page";

type Scope = OverrideScope;

export default function PermissionsToolPage() {
  return (
    <RequirePermission permission="manage:permissions">
      <ToolPage title="Global Permissions Manager" description="Authoritative control over what every rank and every individual can see and do across the entire dashboard." icon={ShieldCheck}>
        <Tools />
      </ToolPage>
    </RequirePermission>
  );
}

function Tools() {
  const me = useCurrentUser();
  const { reloadOverrides } = useAuth();
  const toast = useToast();
  const { data: targetAccounts, error: targetError } = useAsync(() => IS_PRODUCTION ? loadPermissionTargets() : staffService.list(), [], { key: "permissions:targets" });
  const staff = useMemo(() => targetAccounts ?? [], [targetAccounts]);

  const [scope, setScope] = useState<Scope>("rank");
  const [target, setTarget] = useState<string>(ROLE_ORDER[0]!);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [rotateFor, setRotateFor] = useState<string | null>(null);

  const { data, loading, error, reload, setData } = useAsync(() => permissionsService.list(), [], { key: "permissions:overrides" });
  const overrides = useMemo(() => data ?? [], [data]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- A scope change or async staff load resets the target selector.
    setTarget(scope === "rank" ? ROLE_ORDER[0]! : staff[0]?.id ?? "");
  }, [scope, staff]);

  const targetLabel = scope === "rank" ? ROLE_META[target as keyof typeof ROLE_META]?.label ?? target : staff.find((s) => s.id === target)?.displayName ?? target;
  const targetRole = scope === "rank" ? (target as (typeof ROLE_ORDER)[number]) : staff.find((s) => s.id === target)?.role ?? "junior_mod";

  const stateFor = (permission: string): OverrideEffect | "default" => {
    const matches = overrides.filter((o) => o.scope === scope && o.target === target && o.permission === permission);
    if (matches.length) return matches.some((o) => o.effect !== "allow") ? "deny" : "allow";
    return "default";
  };

  const setOverride = async (permission: string, effect: OverrideEffect | "default") => {
    setBusy(true);
    try {
      if (effect === "default") {
        const existing = overrides.find((o) => o.scope === scope && o.target === target && o.permission === permission);
        if (existing) setData(await permissionsService.removeOverride(existing.id, me.id));
        else toast.info("No override to remove", "This permission already uses the rank default.");
      } else {
        setData(await permissionsService.setOverride({ scope, target, permission, effect, note: note.trim() || null }, me.id));
      }
      await reloadOverrides();
      toast.success(effect === "default" ? "Override removed" : `Permission ${effect === "allow" ? "granted" : "revoked"}`, `${permission} for ${targetLabel}.`);
    } catch (e) {
      toast.error("Unable to update permission", e instanceof Error ? e.message : undefined);
      reload();
    } finally {
      setBusy(false);
    }
  };

  const rotate = async () => {
    if (!rotateFor) return;
    setBusy(true);
    try {
      const version = await sessionService.rotateTokenVersion(rotateFor, me.id);
      toast.success("Token version rotated", `All sessions for ${staff.find((s) => s.id === rotateFor)?.displayName ?? rotateFor} are now closed (v${version}).`);
      setRotateFor(null);
    } catch (e) {
      toast.error("Unable to rotate tokens", e instanceof Error ? e.message : undefined);
    } finally {
      setBusy(false);
    }
  };

  const effective = useMemo(() => {
    const preview = { role: targetRole, id: scope === "user" ? target : undefined };
    return new Set(PERMISSION_KEYS.filter((p) => evaluatePermission(preview, p, overrides)));
  }, [targetRole, scope, target, overrides]);

  return (
    <div>
      {targetError && <p role="alert" className="mb-4 text-danger">Unable to load account targets. Reload before editing individual permissions.</p>}
      <Card>
        <CardHeader title="Overrides" description="Override what a rank (or one specific person) can view and do. Defaults → rank override → individual override. Owner authority is non-delegable. Server requests use current policy; active screens check every 15 seconds." icon={ShieldCheck} />
        <div className="grid gap-4 border-b border-border pb-5 lg:grid-cols-[200px_minmax(0,1fr)_minmax(0,1fr)]">
          <Field label="Scope" htmlFor="pm-scope">
            <SelectMenu<Scope> ariaLabel="Override scope" value={scope} onChange={setScope} options={[{ value: "rank", label: "By rank", description: "Applies to everyone with this rank" }, { value: "user", label: "By person", description: "Applies to one staff member" }]} />
          </Field>
          <Field label={scope === "rank" ? "Rank" : "Staff member"} htmlFor="pm-target">
            {scope === "rank" ? (
              <SelectMenu ariaLabel="Rank" value={target} onChange={setTarget} options={ROLE_ORDER.map((r) => ({ value: r, label: ROLE_META[r].label, icon: ROLE_META[r].icon, iconSrc: ROLE_META[r].customIcon, color: ROLE_META[r].hex }))} />
            ) : (
              <SelectMenu ariaLabel="Staff member" value={target} onChange={setTarget} options={staff.map((s) => ({ value: s.id, label: s.displayName, description: `${ROLE_META[s.role].label} · ${s.modId}`, color: ROLE_META[s.role].hex }))} />
            )}
          </Field>
          <Field label="Note (shown in the audit log)" htmlFor="pm-note"><Input id="pm-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Q3 analytics pilot" /></Field>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted">Editing overrides for</span>
          {scope === "rank" ? <RoleBadge role={targetRole} size="sm" /> : <ToneChip color={ROLE_META[targetRole].hex} size="sm">{targetLabel}</ToneChip>}
          <span className="text-sm text-muted">· {effective.size} permissions currently effective</span>
          {overrides.filter((o) => o.target === target).length > 0 && (
            <Button size="xs" variant="ghost" className="ml-auto" leftIcon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => setConfirmReset(true)}>Clear overrides for this {scope === "rank" ? "rank" : "person"}</Button>
          )}
        </div>

        <div className="mt-5 space-y-6">
          {PERMISSION_CATALOG.map((group) => (
            <div key={group.id}>
              <p className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-subtle">{group.label}</p>
              <p className="mb-3 text-xs text-muted">{group.description}</p>
              <div className="grid gap-2 md:grid-cols-2">
                {group.items.map((p) => {
                  const state = stateFor(p.id);
                  const allowed = effective.has(p.id);
                  return (
                    <div key={p.id} className={cn("rounded-xl border p-3 transition", state !== "default" ? "border-accent/40 bg-accent/5" : "border-border")}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-fg">
                            {p.label}
                            <Badge tone={p.kind === "do" ? "accent" : "neutral"} size="sm">{p.kind === "do" ? "Action" : "View"}</Badge>
                            {state !== "default" && <Badge tone={state === "allow" ? "success" : "danger"} size="sm">{state === "allow" ? "Forced allow" : "Forced deny"}</Badge>}
                          </p>
                          <p className="mt-0.5 text-xs leading-5 text-muted">{p.description}</p>
                          <code className="mt-1 block text-[10px] text-subtle">{p.id}</code>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <TriState value={state} onChange={(v) => void setOverride(p.id, v)} disabled={busy || loading || targetRole === "owner" || OWNER_ONLY.includes(p.id)} label={p.label} />
                        </div>
                      </div>
                      <p className={cn("mt-2 text-[11px] font-semibold", allowed ? "text-emerald-500" : "text-subtle")}>{allowed ? "Currently allowed" : "Currently denied"}</p>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-6 grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Active overrides" description={`${overrides.length} in effect`} icon={Wrench} />
          {loading ? <SkeletonList rows={3} /> : error ? <ErrorState onRetry={reload} /> : overrides.length === 0 ? (
            <EmptyState compact icon={ShieldCheck} title="No overrides" description="Every rank is using its default permission set." />
          ) : (
            <ul className="divide-y divide-border">
              {overrides.map((o: PermissionOverride) => (
                <li key={o.id} className="flex flex-wrap items-center gap-2 py-2.5 first:pt-0 last:pb-0">
                  <Badge tone={o.effect === "allow" ? "success" : "danger"} size="sm">{o.effect === "allow" ? "Allow" : "Deny"}</Badge>
                  <code className="text-xs text-muted">{o.permission}</code>
                  <span className="text-xs text-subtle">·</span>
                  <span className="text-sm font-medium text-fg">{o.scope === "rank" ? ROLE_META[o.target as keyof typeof ROLE_META]?.label ?? o.target : staff.find((s) => s.id === o.target)?.displayName ?? o.target}</span>
                  <span className="ml-auto flex items-center gap-2">
                    <span className="hidden text-[11px] text-subtle sm:inline">{formatRelative(o.updatedAt)}</span>
                    <Button size="icon-sm" variant="ghost" aria-label="Remove override" onClick={async () => { try { setData(await permissionsService.removeOverride(o.id, me.id)); await reloadOverrides(); toast.success("Override removed"); } catch (e) { toast.error("Unable to remove override", e instanceof Error ? e.message : undefined); reload(); } }}><Trash2 className="h-3.5 w-3.5" /></Button>
                  </span>
                  {o.note && <span className="w-full text-xs text-muted">{o.note}</span>}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title="Token rotation" description="Force a staff member to re-authenticate on every device by invalidating their issued tokens." icon={KeyRound} />
          <p className="mb-4 text-sm leading-6 text-muted">Permission changes do not require token rotation. Rotating increments the account&apos;s token version. Any access token carrying an older version is rejected immediately, so the member is signed out and must sign in again.</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <Field label="Staff member" htmlFor="tr-staff" className="flex-1">
              <SelectMenu ariaLabel="Staff member" value={rotateFor ?? ""} onChange={(v) => setRotateFor(v || null)} options={[{ value: "", label: "Select a staff member" }, ...staff.map((s) => ({ value: s.id, label: s.displayName, description: ROLE_META[s.role].label, color: ROLE_META[s.role].hex }))]} />
            </Field>
            <Button variant="danger" disabled={!rotateFor} loading={busy} leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => void rotate()}>Rotate tokens</Button>
          </div>
          {rotateFor && (
            <div className="mt-4 flex items-center gap-3 rounded-xl border border-danger/30 bg-danger/8 p-3">
              <Avatar name={staff.find((s) => s.id === rotateFor)?.displayName ?? "?"} src={null} size="sm" />
              <p className="text-xs leading-5 text-muted">You are about to sign <span className="font-medium text-fg">{staff.find((s) => s.id === rotateFor)?.displayName}</span> out of every device.</p>
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <CardHeader title="Environment" description="How this deployment is configured" />
          <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[
              ["Environment", APP_CONFIG.environment],
              ["Auth mode", IS_PRODUCTION ? "External Pride Haven API (backend-managed session)" : "Mock service layer"],
              ["Access token TTL", IS_PRODUCTION ? "Managed by backend" : `${APP_CONFIG.auth.accessTokenTtlMinutes} minutes`],
              ["Session lifetime", IS_PRODUCTION ? "Managed by backend" : `${APP_CONFIG.auth.sessionTtlHours} hours`],
              ["Idle timeout", IS_PRODUCTION ? "Managed by backend" : `${APP_CONFIG.auth.idleTimeoutMinutes} minutes`],
              ["Expiry warning", IS_PRODUCTION ? `When API reports expiry (${APP_CONFIG.auth.expiryWarningMinutes} minute warning)` : `${APP_CONFIG.auth.expiryWarningMinutes} minutes before`],
              ["Discord sign-in", APP_CONFIG.features.discordLogin ? "Enabled" : "Disabled"],
              ["Demo login", APP_CONFIG.features.demoLogin ? "Enabled" : "Disabled"],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl border border-border bg-surface-2/60 p-3">
                <dt className="text-[11px] font-semibold uppercase tracking-wider text-subtle">{k}</dt>
                <dd className="mt-1 text-sm font-medium text-fg">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-4 text-xs leading-5 text-muted">Switch environments with <code className="rounded bg-surface-3 px-1 py-0.5 font-mono">NEXT_PUBLIC_APP_ENV</code> (see <code className="rounded bg-surface-3 px-1 py-0.5 font-mono">src/config/app.config.ts</code> and <code className="rounded bg-surface-3 px-1 py-0.5 font-mono">.env.example</code>). Last config read {formatDate(new Date().toISOString(), "datetime")}.</p>
        </Card>
      </div>

      <ConfirmDialog open={confirmReset} onClose={() => setConfirmReset(false)} tone="danger" confirmLabel="Clear overrides" title={`Remove every override for ${targetLabel}?`} description="They will return to the default permission set for their rank." onConfirm={async () => { const remaining = overrides.filter((o) => o.target !== target || o.scope !== scope); for (const o of overrides.filter((x) => x.target === target && x.scope === scope)) await permissionsService.removeOverride(o.id, me.id); setData(remaining); await reloadOverrides(); setConfirmReset(false); toast.success("Overrides cleared"); }} />
    </div>
  );
}

function TriState({ value, onChange, disabled, label }: { value: OverrideEffect | "default"; onChange(v: OverrideEffect | "default"): void; disabled?: boolean; label: string }) {
  const options: Array<{ id: OverrideEffect | "default"; title: string; icon: typeof Check; cls: string }> = [
    { id: "default", title: `Use rank default for ${label}`, icon: Undo2, cls: "text-subtle" },
    { id: "allow", title: `Force allow ${label}`, icon: Check, cls: "text-emerald-500" },
    { id: "deny", title: `Force deny ${label}`, icon: X, cls: "text-red-500" },
  ];
  return (
    <div role="group" aria-label={`Permission override for ${label}`} className="flex items-center gap-0.5 rounded-xl border border-border bg-surface-2 p-0.5">
      {options.map((o) => {
        const active = value === o.id;
        return (
          <button key={o.id} type="button" disabled={disabled} title={o.title} aria-label={o.title} aria-pressed={active} onClick={() => onChange(o.id)} className={cn("grid h-7 w-7 place-items-center rounded-lg transition", active ? "bg-surface shadow-sm" : "hover:bg-surface-3", active ? o.cls : "text-subtle")}>
            <o.icon className="h-3.5 w-3.5" />
          </button>
        );
      })}
    </div>
  );
}
