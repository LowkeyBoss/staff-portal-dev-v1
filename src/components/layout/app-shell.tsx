"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronRight, Eye, Lock } from "lucide-react";
import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";
import { findNavItem } from "@/config/navigation";
import { scrollPage } from "@/lib/scroll";
import { cn } from "@/lib/utils";
import { useAuth } from "@/providers/auth-provider";
import { isTextEntryEvent } from "@/lib/keyboard";
import { hasBlockingOverlay } from "@/components/ui/overlay-manager";
import { useTheme } from "@/providers/theme-provider";
import { useToast } from "@/components/ui/toast";
import { Button } from "@/components/ui/button";
import { Avatar } from "@/components/ui/avatar";
import { AmbientBackground, Logo } from "@/components/domain/logo";
import { BackToTop } from "./back-to-top";
import { LinkPreviewLayer } from "@/components/domain/link-preview";
import { ShellLink } from "./shell-link";
import { Sidebar } from "./sidebar";
import { TopBar } from "./topbar";
import { MobileNav } from "./mobile-nav";
import { GlobalSearch } from "./global-search";
import { SessionGuard } from "./session-guard";
import { PasswordChangeGate } from "./password-gate";
import { ImpersonationViewportIndicator } from "./impersonation-viewport-indicator";

/** Breadcrumb + live URL strip (off by default, toggle in Appearance settings). */
function UrlBar({ pathname }: { pathname: string }) {
  const current = findNavItem(pathname);
  const parts = pathname.split("/").filter(Boolean);
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 rounded-xl border border-border bg-surface/60 px-3 py-2 text-xs text-muted backdrop-blur">
      <Lock className="h-3.5 w-3.5 text-subtle" aria-hidden />
      <nav aria-label="Breadcrumb" className="flex min-w-0 flex-wrap items-center gap-1">
        {parts.map((part, i) => {
          const href = `/${parts.slice(0, i + 1).join("/")}`;
          const last = i === parts.length - 1;
          return (
            <span key={href} className="flex items-center gap-1">
              {i > 0 && <ChevronRight className="h-3 w-3 text-subtle" aria-hidden />}
              {last ? (
                <span className="font-medium text-fg">{decodeURIComponent(part)}</span>
              ) : (
                <ShellLink href={href} className="transition hover:text-accent">{decodeURIComponent(part)}</ShellLink>
              )}
            </span>
          );
        })}
      </nav>
      <span className="ml-auto hidden font-mono text-[11px] text-subtle sm:inline">{current ? `${current.label} · ` : ""}{pathname}</span>
    </div>
  );
}

function ImpersonationBanner() {
  const { impersonating, impersonationMode, impersonationId, stopImpersonation, realUser } = useAuth();
  const router = useRouter();
  if (!impersonating || !realUser) return null;
  const isMaster = impersonationMode === "master";
  return (
    <div className={cn(
      "sticky top-3 z-20 mb-4 flex flex-col gap-3 rounded-2xl border p-3 backdrop-blur sm:flex-row sm:items-center",
      isMaster ? "border-red-500/40 bg-red-500/12" : "border-amber-500/40 bg-amber-500/12"
    )}>
      <span className={cn(
        "grid h-9 w-9 shrink-0 place-items-center rounded-xl",
        isMaster ? "bg-red-500/20 text-red-600 dark:text-red-300" : "bg-amber-500/20 text-amber-600 dark:text-amber-300"
      )}><Eye className="h-4.5 w-4.5" /></span>
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 text-sm font-semibold text-fg">
          <span>{isMaster ? "Master impersonating" : "Impersonating"} {impersonating.displayName}</span>
          <span className={cn(
            "rounded-md px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
            isMaster ? "bg-red-500/20 text-red-700 dark:text-red-200" : "bg-amber-500/20 text-amber-700 dark:text-amber-200"
          )}>{isMaster ? "Full Access" : "Read-only"}</span>
          {impersonationId && <span className="rounded bg-surface-2 px-1 py-0.5 font-mono text-[10px] text-subtle">{impersonationId.slice(0, 12)}</span>}
        </p>
        <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
          <span>Viewing as <strong className="font-medium text-fg">{impersonating.displayName}</strong> ({impersonating.role.replace("_", " ")})</span>
          <span className="text-subtle">·</span>
          <span>Viewer: <strong className="font-medium text-fg">{realUser.displayName}</strong> ({realUser.role.replace("_", " ")})</span>
          <span className="text-subtle">·</span>
          <span>{isMaster ? "Full modification allowed — all actions audited" : "Actions disabled — strictly read-only"}</span>
        </p>
        <p className="mt-1 text-[11px] leading-4 text-subtle">
          {isMaster
            ? `Master mode: you have full account access as ${impersonating.displayName}, including sensitive data and modification rights. Every action is recorded with actor ${realUser.displayName} impersonating ${impersonating.displayName}.`
            : `You are viewing the portal as ${impersonating.displayName} using their theme, appearance, and preferences. Changes are blocked${realUser.role === "owner" ? "" : " and sensitive fields are hidden"}; every impersonation session is written to the audit log.`}
        </p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <Avatar name={impersonating.displayName} src={impersonating.avatar} size="sm" rank={impersonating.role} />
        <Button size="sm" variant={isMaster ? "danger" : "secondary"} onClick={() => void stopImpersonation().then(() => router.push("/dashboard"))}>{isMaster ? "Exit master session" : "Back to my account"}</Button>
      </div>
    </div>
  );
}

/**
 * Cross-fades route content in place. The shell (sidebar, top bar, background) never
 * unmounts, so navigation feels like a single-page app with no flicker or reflow.
 */
function RouteTransition({ pathname, children }: { pathname: string; children: ReactNode }) {
  const { appearance } = useTheme();
  const [shown, setShown] = useState(children);
  const [phase, setPhase] = useState<"in" | "out">("in");
  const previous = useRef(pathname);

  useEffect(() => {
    if (previous.current === pathname) {
      setShown(children);
      return;
    }
    if (appearance.reduceMotion) {
      previous.current = pathname;
      // Immediate route replacement is the reduced-motion path for this transition.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setShown(children);
      scrollPage({ top: 0 });
      return;
    }
    setPhase("out");
    const t = setTimeout(() => {
      previous.current = pathname;
      setShown(children);
      setPhase("in");
      scrollPage({ top: 0, behavior: "auto" });
    }, 110);
    return () => clearTimeout(t);
  }, [pathname, children, appearance.reduceMotion]);

  return (
    <div
      className="min-h-[60vh] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none"
      style={{ opacity: phase === "out" ? 0 : 1, transform: phase === "out" ? "translateY(6px)" : "none" }}
    >
      {shown}
    </div>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const { status, logout, realUser, impersonating, impersonationMode } = useAuth();
  const { appearance } = useTheme();
  const router = useRouter();
  const pathname = usePathname();
  const toast = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  // A drawer opened on a narrow viewport must not remain a hidden focus trap
  // when the device rotates or the browser is widened to the desktop layout.
  useEffect(() => {
    const query = window.matchMedia("(min-width: 1024px)");
    const onChange = () => { if (query.matches) setMobileOpen(false); };
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    // Hydrate the persisted browser preference after mount to keep server rendering deterministic.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCollapsed(localStorage.getItem(APP_CONFIG.storage.sidebar) === "true");
  }, []);

  useEffect(() => {
    if (status === "unauthenticated") router.replace("/");
  }, [status, router, pathname]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTextEntryEvent(e) || hasBlockingOverlay()) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const toggleCollapsed = useCallback(() => {
    setCollapsed((c) => {
      localStorage.setItem(APP_CONFIG.storage.sidebar, String(!c));
      return !c;
    });
  }, []);

  // Expose the live docked-sidebar width to the whole document so fixed,
  // layout-aware controls (back-to-top, toasts, floating menus) can position
  // themselves from layout state instead of a hardcoded offset.
  useEffect(() => {
    document.documentElement.style.setProperty("--sidebar-w", `${collapsed ? 76 : 272}px`);
  }, [collapsed]);

  const handleLogout = useCallback(async () => {
    await logout();
    toast.info("Signed out", "See you next shift.");
    router.replace("/");
  }, [logout, router, toast]);

  const persistentProductionRoute = /^\/dashboard\/(?:settings|changelog|audit|directory(?:\/|$)|profile(?:\/|$)|tools(?:$|\/(?:applications|articles|calendar|handbook|resources|staff-records|staff-history|permissions)(?:\/|$)))/.test(pathname);

  if (status !== "authenticated") {
    return (
      <div className="grid min-h-screen place-items-center bg-bg">
        <AmbientBackground />
        <div className="flex animate-fade-in flex-col items-center gap-4">
          <Logo size={56} className="animate-pulse-soft" />
        </div>
      </div>
    );
  }

  // First-login temporary password: block the dashboard until it's replaced. The server
  // independently rejects every other mutation while this flag is set.
  if (realUser?.account.mustChangePassword) {
    return <PasswordChangeGate />;
  }

  return (
    // The portal runs in a fixed-height app frame: the window itself never
    // scrolls. Only <main> scrolls, so the sidebar/header always reach the
    // viewport edges (the page scrollbar can never run into, or notch out of,
    // the top bar) and the shell stays perfectly stable between navigations.
    // The impersonation outline frames the ENTIRE dashboard from the outside and
    // sits on a non-blocking layer (pointer-events pass through the frame itself).
    <div className="h-screen overflow-hidden supports-[height:100dvh]:h-dvh">
      <AmbientBackground />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-xl focus:bg-surface focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:shadow-pop">
        Skip to content
      </a>
      <Sidebar collapsed={collapsed} onToggleCollapsed={toggleCollapsed} mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)} onLogout={() => void handleLogout()} orientation={appearance.sidebarOrientation} />
      <div
        className={cn(
          "flex h-full min-w-0 flex-col transition-[padding] duration-200",
          appearance.sidebarOrientation === "right" ? (collapsed ? "lg:pr-[76px]" : "lg:pr-[272px]") : (collapsed ? "lg:pl-[76px]" : "lg:pl-[272px]"),
        )}
      >
        <TopBar onOpenMenu={() => setMobileOpen(true)} onOpenSearch={() => setSearchOpen(true)} onLogout={() => void handleLogout()} />
        <main id="main" tabIndex={-1} className="scroll-smooth min-h-0 flex-1 overflow-y-auto overscroll-behavior-y-contain px-4 pb-28 pt-5 outline-none sm:px-6 sm:pt-6 lg:px-8 lg:pb-12">
          <div className="mx-auto w-full max-w-[1600px]">
            {appearance.urlBar && <UrlBar pathname={pathname} />}
            <ImpersonationBanner />
            <RouteTransition pathname={pathname}>{IS_PRODUCTION && !persistentProductionRoute ? (
              <section className="rounded-2xl border border-border bg-surface p-6">
                <h1 className="text-xl font-semibold">Phase 4 integration in progress</h1>
                <p className="mt-3 text-muted">This workflow is awaiting its persistent backend. Production does not use browser-local sample staff records.</p>
                <p className="mt-3 text-muted">Authentication, account security, authorized audit access and the Owner’s Global Permissions Manager are available. Account preferences are not yet synchronized across devices.</p>
                <ShellLink className="mt-4 inline-block underline" href="/dashboard/settings">Account settings</ShellLink>
              </section>
            ) : children}</RouteTransition>
          </div>
        </main>
        <MobileNav />
      </div>
      <GlobalSearch open={searchOpen} onClose={() => setSearchOpen(false)} />
      <SessionGuard />
      <BackToTop />
      {/* In-app link destination previews: opt-in per account, disabled by default. */}
      <LinkPreviewLayer />
      {realUser && (
        <p className="sr-only" aria-live="polite">
          Signed in as {realUser.displayName}. {impersonating ? `${impersonationMode === "master" ? "Master impersonating" : "Impersonating"} ${impersonating.displayName} in ${impersonationMode === "master" ? "full-access" : "read-only"} mode.` : ""}
        </p>
      )}
      <ImpersonationViewportIndicator active={!!impersonating} mode={impersonationMode ?? "read_only"} />
    </div>
  );
}
