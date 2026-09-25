"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowLeft } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Shared shell for every tool sub-page: a "Back to Tools" link plus a consistent header,
 * mirroring the directory → staff profile pattern. Every tool subpage uses this
 * default so back-navigation wording and placement stay identical everywhere.
 */
export function ToolPage({ title, description, icon: Icon, actions, children, backHref = "/dashboard/tools", backLabel = "Back to Tools", className }: { title: string; description?: string; icon?: LucideIcon; actions?: ReactNode; children: ReactNode; backHref?: string; backLabel?: string; className?: string }) {
  return (
    <div className={className}>
      <Link href={backHref} className="group mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-fg">
        <ArrowLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
        {backLabel}
      </Link>
      <header className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-3.5">
          {Icon && (
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-accent/12 text-accent">
              <Icon className="h-5 w-5" />
            </span>
          )}
          <div className="min-w-0">
            <p className="mb-1 text-xs font-semibold uppercase tracking-[0.14em] text-accent">Tools</p>
            <h1 className={cn("text-2xl font-semibold tracking-tight text-fg sm:text-3xl")}>{title}</h1>
            {description && <p className="mt-1.5 max-w-2xl text-sm text-muted sm:text-[15px]">{description}</p>}
          </div>
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </header>
      {children}
    </div>
  );
}
