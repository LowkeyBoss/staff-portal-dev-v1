"use client";

import { usePathname } from "next/navigation";
import { MOBILE_NAV } from "@/config/navigation";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { useT } from "@/providers/theme-provider";
import { isActivePath } from "./sidebar";
import { ShellLink } from "./shell-link";

export function MobileNav() {
  const pathname = usePathname();
  const { can } = useAuth();
  const t = useT();
  const items = MOBILE_NAV.filter((i) => can(i.permission));
  return (
    <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border glass safe-bottom lg:hidden" aria-label="Quick navigation">
      <ul className="mx-auto flex max-w-lg items-stretch justify-around px-2">
        {items.map((item) => {
          const active = isActivePath(pathname, item.href);
          const Icon = item.icon;
          return (
            <li key={item.href} className="flex-1">
              <ShellLink href={item.href} aria-current={active ? "page" : undefined} className={cn("relative flex h-16 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60", active ? "text-accent" : "text-subtle hover:text-fg")}>
                {active && <span className="absolute top-0 h-0.5 w-8 rounded-b-full bg-brand" aria-hidden />}
                <span className={cn("grid h-8 w-12 place-items-center rounded-xl transition-colors", active && "bg-accent/12")}>
                  <Icon className="h-5 w-5" />
                </span>
                {t(item.i18n ?? item.label)}
              </ShellLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
