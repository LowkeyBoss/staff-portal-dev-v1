"use client";

import Link from "next/link";
import { ArrowUpRight, CalendarDays } from "lucide-react";
import type { StaffMember } from "@/lib/types";
import { ROLE_META } from "@/lib/permissions";
import { rankVars } from "@/config/ranks";
import { formatDate, cn } from "@/lib/utils";
import { Avatar } from "@/components/ui/avatar";
import { RoleBadge, StandingBadge, StatusBadge } from "./badges";

export function StaffCard({ staff, href, isSelf, showScore, chips }: { staff: StaffMember; href?: string; isSelf?: boolean; showScore?: boolean; chips?: React.ReactNode }) {
  const link = href ?? (isSelf ? "/dashboard/profile" : `/dashboard/directory/${staff.id}`);
  return (
    <Link href={link} className="group block rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60">
      <article className="rank-card relative h-full overflow-hidden rounded-2xl border border-border bg-surface p-5 shadow-card" style={rankVars(staff.role)}>
        <div className="rank-gradient pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full opacity-20 blur-2xl transition-opacity group-hover:opacity-40" aria-hidden />
        <div className="flex items-start gap-4">
          <Avatar name={staff.displayName} src={staff.avatar} size="lg" status={staff.status} />
          <div className="min-w-0 flex-1">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 className="truncate text-base font-semibold text-fg">
                  {staff.displayName}
                  {isSelf && <span className="ml-1.5 text-xs font-medium text-accent">(you)</span>}
                </h3>
                <p className="truncate text-[13px] text-subtle">{staff.username ? `@${staff.username} · ` : ""}{staff.pronouns}</p>
              </div>
              <ArrowUpRight className="h-4 w-4 shrink-0 text-subtle opacity-0 transition group-hover:opacity-100" />
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              <RoleBadge role={staff.role} size="sm" />
              <StatusBadge status={staff.status} size="sm" />
              {chips}
            </div>
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between gap-3 border-t border-border pt-3.5 text-xs text-muted">
          <span className="inline-flex items-center gap-1.5">
            <CalendarDays className="h-3.5 w-3.5" />
            {staff.staffSince?`Since ${formatDate(staff.staffSince)}`:staff.modId}
          </span>
          {staff.standing!==undefined && <StandingBadge standing={staff.standing} score={showScore ? staff.standingScore : undefined} size="sm" />}
        </div>
      </article>
    </Link>
  );
}

export function StaffRow({ staff, href, trailing, subtitle }: { staff: StaffMember; href?: string; trailing?: React.ReactNode; subtitle?: React.ReactNode }) {
  const content = (
    <>
      <Avatar name={staff.displayName} src={staff.avatar} size="sm" status={staff.status} />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-fg">{staff.displayName}</p>
        <p className="truncate text-xs text-subtle">{subtitle ?? `${ROLE_META[staff.role].label}`}</p>
      </div>
      {trailing}
    </>
  );
  const cls = "flex items-center gap-3 rounded-xl px-2 py-2 transition hover:bg-surface-2";
  return href ? <Link href={href} className={cls}>{content}</Link> : <div className={cls}>{content}</div>;
}
