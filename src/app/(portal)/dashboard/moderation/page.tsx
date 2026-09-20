"use client";

import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, ArrowRight, Lightbulb, Siren } from "lucide-react";
import type { ModerationProcedure, Severity } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ROLE_ORDER } from "@/lib/permissions";
import { moderationService, staffService } from "@/services";
import { useAsync } from "@/hooks/use-async";
import { Card, CardHeader, PageHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Modal } from "@/components/ui/modal";
import { Button, LinkButton } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { ErrorState, SkeletonGrid } from "@/components/ui/feedback";
import { TBody, Td, Th, THead, TableShell, Tr } from "@/components/ui/table";
import { RoleBadge } from "@/components/domain/badges";
import { RequirePermission } from "@/components/domain/require-permission";
import { MetaIcon } from "@/components/ui/icon";

const SEVERITY: Record<Severity, { label: string; soft: string; glow: string }> = {
  low: { label: "Routine", soft: "bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 ring-emerald-500/25", glow: "from-emerald-500/20" },
  medium: { label: "Moderate", soft: "bg-sky-500/12 text-sky-700 dark:text-sky-300 ring-sky-500/25", glow: "from-sky-500/20" },
  high: { label: "Serious", soft: "bg-amber-500/12 text-amber-700 dark:text-amber-300 ring-amber-500/25", glow: "from-amber-500/20" },
  critical: { label: "Critical", soft: "bg-red-500/12 text-red-700 dark:text-red-300 ring-red-500/25", glow: "from-red-500/25" },
};

export default function ModerationPage() {
  return (
    <RequirePermission permission="view:moderation">
      <ModerationGuide />
    </RequirePermission>
  );
}

function ModerationGuide() {
  const [open, setOpen] = useState<ModerationProcedure | null>(null);
  const { data, loading, error, reload } = useAsync(async () => {
    const [guide, staff] = await Promise.all([moderationService.getGuide(), staffService.list({ status: "active" })]);
    return { ...guide, onDuty: staff.filter((s) => s.role === "senior_mod" || s.role === "admin" || s.role === "owner") };
  }, [], { key: "moderation:guide" });

  return (
    <div>
      <PageHeader eyebrow="Knowledge" title="Moderation Guide" description="Quick reference for the moment you need it. Tap a card for step-by-step procedures." actions={<LinkButton href="/dashboard/handbook/moderation" variant="secondary" rightIcon={<ArrowRight className="h-4 w-4" />}>Full policy</LinkButton>} />

      <div className="mb-6 flex flex-col gap-3 rounded-2xl border border-red-500/30 bg-gradient-to-r from-red-500/10 via-orange-500/8 to-transparent p-4 sm:flex-row sm:items-center">
        <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-red-500/15 text-red-500"><Siren className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-fg">Emergency? Contain first, escalate second.</p>
          <p className="text-sm text-muted">Raid → <code className="rounded bg-surface-3 px-1 text-xs">/lockdown</code>. Doxxing → delete & ban. Crisis → warmth + #support resources. Then ping a Senior Moderator.</p>
        </div>
        <Button variant="danger" size="sm" onClick={() => data && setOpen(data.procedures.find((p) => p.id === "emergency") ?? null)}>Emergency steps</Button>
      </div>

      {loading ? (
        <SkeletonGrid count={8} lines={2} />
      ) : error || !data ? (
        <ErrorState onRetry={reload} />
      ) : (
        <>
          <div className="stagger grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {data.procedures.map((p) => (
              <button key={p.id} type="button" onClick={() => setOpen(p)} className="card-hover group relative overflow-hidden rounded-2xl border border-border bg-surface p-5 text-left shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
                <div className={cn("pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full bg-gradient-to-br to-transparent blur-2xl", SEVERITY[p.severity].glow)} aria-hidden />
                <div className="flex items-start justify-between gap-2">
                  <span className="grid h-12 w-12 place-items-center rounded-2xl bg-surface-2 text-accent transition group-hover:scale-105" aria-hidden><MetaIcon name={p.icon} className="h-6 w-6" /></span>
                  <Badge soft={SEVERITY[p.severity].soft} size="sm">{SEVERITY[p.severity].label}</Badge>
                </div>
                <h3 className="mt-4 text-base font-semibold text-fg group-hover:text-accent">{p.title}</h3>
                <p className="mt-1 text-sm leading-6 text-muted">{p.summary}</p>
                <p className="mt-3 text-xs font-medium text-accent">{p.steps.length} steps →</p>
              </button>
            ))}
          </div>

          <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
            <Card padding="none" className="overflow-hidden">
              <div className="p-5 pb-3 sm:p-6 sm:pb-3">
                <CardHeader title="Punishment guidelines" description="Standard responses by offense. Severe cases may skip rungs, so document why." className="mb-0" />
              </div>
              <TableShell className="rounded-none border-x-0 border-b-0 shadow-none">
                <THead>
                  <tr><Th>Offense</Th><Th>1st</Th><Th>2nd</Th><Th>3rd</Th><Th>Notes</Th></tr>
                </THead>
                <TBody>
                  {data.punishments.map((g) => (
                    <Tr key={g.offense}>
                      <Td className="font-medium text-fg">{g.offense}</Td>
                      <Td><StepBadge value={g.first} /></Td>
                      <Td><StepBadge value={g.second} /></Td>
                      <Td><StepBadge value={g.third} /></Td>
                      <Td className="max-w-xs text-xs">{g.notes}</Td>
                    </Tr>
                  ))}
                </TBody>
              </TableShell>
            </Card>

            <div className="space-y-6">
              <Card>
                <CardHeader title="Escalation chain" icon={AlertTriangle} />
                <ol className="space-y-2">
                  {ROLE_ORDER.map((r, i) => (
                    <li key={r} className="flex items-center gap-3">
                      <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-surface-3 text-[11px] font-semibold text-muted">{i + 1}</span>
                      <RoleBadge role={r} size="sm" />
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-xs text-muted">Skip levels only in emergencies. No reply in 10 minutes → next level.</p>
              </Card>
              <Card>
                <CardHeader title="Senior staff on duty" description="Active right now" />
                <ul className="space-y-1">
                  {data.onDuty.map((s) => (
                    <li key={s.id}>
                      <Link href={`/dashboard/directory/${s.id}`} className="flex items-center gap-3 rounded-xl px-2 py-1.5 transition hover:bg-surface-2">
                        <Avatar name={s.displayName} src={s.avatar} size="sm" status={s.status} rank={s.role} />
                        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium text-fg">{s.displayName}</span><span className="block text-xs text-muted">{s.timezone.split("/").pop()?.replace(/_/g, " ")}</span></span>
                        <RoleBadge role={s.role} size="sm" short />
                      </Link>
                    </li>
                  ))}
                </ul>
              </Card>
            </div>
          </div>
        </>
      )}

      <Modal open={!!open} onClose={() => setOpen(null)} title={open ? `${open.title}` : undefined} description={open?.summary} size="md" footer={<Button onClick={() => setOpen(null)}>Got it</Button>}>
        {open && (
          <div className="space-y-5">
            <Badge soft={SEVERITY[open.severity].soft}>{SEVERITY[open.severity].label} severity</Badge>
            <ol className="space-y-3">
              {open.steps.map((s, i) => (
                <li key={s} className="flex gap-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-brand text-xs font-semibold text-white">{i + 1}</span>
                  <p className="pt-0.5 text-sm leading-6 text-fg">{s}</p>
                </li>
              ))}
            </ol>
            {open.tips.length > 0 && (
              <div className="rounded-xl border border-accent/25 bg-accent/8 p-4">
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-accent"><Lightbulb className="h-3.5 w-3.5" /> Tips</p>
                <ul className="mt-2 space-y-1.5 text-sm text-fg">{open.tips.map((t) => <li key={t}>• {t}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}

function StepBadge({ value }: { value: string }) {
  if (value === "—") return <span className="text-subtle">—</span>;
  const tone = /ban/i.test(value) ? "danger" : /7d|3d/i.test(value) ? "warning" : /mute/i.test(value) ? "info" : "success";
  return <Badge tone={tone} size="sm">{value}</Badge>;
}
