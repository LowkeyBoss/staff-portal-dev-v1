import type { AccountStatus, AnnouncementPriority, CalendarEventType, RequestStatus, Role, StaffStatus, Standing, SuggestionStatus } from "@/lib/types";
import { ACCOUNT_STATUS_META, ROLE_META, STATUS_META, standingMeta } from "@/lib/permissions";
import { REQUEST_STATUS_META, SUGGESTION_STATUS_META } from "@/data/community";
import { EVENT_TYPE_META } from "@/config/event-meta";
import { PRIORITY_META } from "@/config/announcement-meta";
import { cn } from "@/lib/utils";
import { MetaIcon } from "@/components/ui/icon";

/** A pill whose colours are derived from a single hex, in both light and dark mode. */
export function ToneChip({ color, icon, iconSrc, size = "md", className, children }: { color: string; icon?: string; iconSrc?: string | null; size?: "xs" | "sm" | "md"; className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn("chip whitespace-nowrap", size === "xs" ? "px-2 py-0.5 text-[11px]" : size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[13px]", className)}
      style={{ "--chip": color } as React.CSSProperties}
    >
      {icon && <MetaIcon name={icon} src={iconSrc} className={size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} />}
      {children}
    </span>
  );
}

export function RoleIcon({ role, className, style }: { role: Role; className?: string; style?: React.CSSProperties }) {
  const m = ROLE_META[role];
  return <span className="inline-flex shrink-0 items-center" style={style}><MetaIcon name={m.icon} src={m.customIcon} className={cn("shrink-0", className ?? "h-3.5 w-3.5")} /></span>;
}
export function StandingIcon({ standing, className, style }: { standing: Standing | null; className?: string; style?: React.CSSProperties }) {
  return <span className="inline-flex shrink-0 items-center" style={{ color: standingMeta(standing).hex, ...style }}><MetaIcon name={standingMeta(standing).icon} className={cn("shrink-0", className ?? "h-4 w-4")} /></span>;
}

export function RoleBadge({ role, size = "md", short, className }: { role: Role; size?: "xs" | "sm" | "md"; short?: boolean; className?: string }) {
  const m = ROLE_META[role];
  return (
    <span
      className={cn("rank-chip whitespace-nowrap", m.premium && "rank-premium", size === "xs" ? "px-2 py-0.5 text-[11px]" : size === "sm" ? "px-2.5 py-1 text-xs" : "px-3 py-1.5 text-[13px]", className)}
      style={{ "--rank": m.hex, "--rank-2": m.hex2 } as React.CSSProperties}
    >
      <RoleIcon role={role} className={size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} />
      {short ? m.short : m.label}
    </span>
  );
}

export function StandingBadge({ standing, score, size = "md", className }: { standing: Standing | null; score?: number | null; size?: "xs" | "sm" | "md"; className?: string }) {
  const m = standingMeta(standing);
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size} className={className}>
      {m.label}
      {typeof score === "number" && <span className="opacity-70">· {score.toFixed(1)}</span>}
    </ToneChip>
  );
}

export function StatusBadge({ status, size = "md", className }: { status: StaffStatus; size?: "xs" | "sm" | "md"; className?: string }) {
  const m = STATUS_META[status];
  return (
    <ToneChip color={m.hex} size={size} className={className}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: m.hex }} aria-hidden />
      {m.label}
    </ToneChip>
  );
}

export function AccountStatusBadge({ status, size = "sm", className }: { status: AccountStatus; size?: "xs" | "sm" | "md"; className?: string }) {
  const m = ACCOUNT_STATUS_META[status];
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size} className={className}>
      {m.label}
    </ToneChip>
  );
}

export function PriorityBadge({ priority, size = "sm" }: { priority: AnnouncementPriority; size?: "xs" | "sm" | "md" }) {
  const m = PRIORITY_META[priority];
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size}>
      {m.label}
    </ToneChip>
  );
}

export function RequestStatusBadge({ status, size = "sm" }: { status: RequestStatus; size?: "xs" | "sm" | "md" }) {
  const m = REQUEST_STATUS_META[status];
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size}>
      {m.label}
    </ToneChip>
  );
}

export function SuggestionStatusBadge({ status, size = "sm" }: { status: SuggestionStatus; size?: "xs" | "sm" | "md" }) {
  const m = SUGGESTION_STATUS_META[status];
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size}>
      {m.label}
    </ToneChip>
  );
}

export function EventTypeBadge({ type, size = "sm", className }: { type: CalendarEventType; size?: "xs" | "sm" | "md"; className?: string }) {
  const m = EVENT_TYPE_META[type];
  return (
    <ToneChip color={m.hex} icon={m.icon} size={size} className={className}>
      {m.label}
    </ToneChip>
  );
}
