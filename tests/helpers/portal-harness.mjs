/**
 * Portal page harness: mounts a real route component against the real demo
 * service registry. Framework boundaries are stubbed (routing, icon glyphs and
 * the authenticated session) so pages can be exercised without a browser or a
 * running Next.js server.
 */
import React from "react";
import { browserDom, iconStub, load, mount, serviceRegistry } from "./dom.mjs";

export const DEFAULT_USER = {
  id: "PH-0001",
  role: "owner",
  displayName: "Carlos",
  username: "carlos",
  account: { status: "active", tokenVersion: 1 },
  statistics: { activityTrend: [], reportsHandled: 0, ticketsHandled: 0, moderations: 0 },
  standingScore: 100,
  standing: "excellent",
  status: "active",
  staffSince: "2024-01-01T00:00:00.000Z",
  modId: "PH-0001",
  email: "carlos@example.invalid",
  timezone: "UTC",
};

function authStub(options) {
  const can = options.can ?? (() => true);
  const canAny = options.canAny ?? ((permissions) => permissions.some((permission) => can(permission)));
  const user = options.user ?? DEFAULT_USER;
  const readOnly = options.readOnly ?? false;
  return {
    useAuth: () => ({
      can,
      canAny,
      readOnly,
      user,
      realUser: user,
      status: "authenticated",
      impersonating: readOnly ? { id: "PH-0014" } : null,
      overrides: [],
      reloadOverrides: async () => {},
      permissionCatalog: [],
    }),
    useCurrentUser: () => user,
  };
}

function navigationStub(url, params = {}) {
  const search = new URL(url).searchParams;
  const pathname = new URL(url).pathname;
  return {
    usePathname: () => pathname,
    useRouter: () => ({ push() {}, replace() {}, back() {}, prefetch() {}, refresh() {} }),
    useParams: () => params,
    useSearchParams: () => search,
  };
}

/** Loads a portal module graph with the portal's framework boundaries stubbed. */
export function portalLoader(options = {}) {
  const url = options.url ?? "https://portal.test/dashboard";
  const services = options.services ?? serviceRegistry().services;
  const stubs = {
    "next/link": ({ children, ...props }) => React.createElement("a", props, children),
    "next/navigation": navigationStub(url, options.params ?? {}),
    "lucide-react": iconStub(),
    "@/services": services,
    "@/providers/auth-provider": authStub(options),
    ...(options.extraStubs ?? {}),
  };
  return { load: load({ stubs }), services };
}

/** Mirrors the authenticated portal's appearance activation when the auth
 * context itself is stubbed by a page test. Public/login tests never use this. */
export function accountAppearance(theme, accountId, children) {
  function ActivateAppearance({ children: content }) {
    const { activateAppearance, deactivateAppearance } = theme.useTheme();
    React.useEffect(() => {
      activateAppearance(accountId);
      return () => deactivateAppearance();
    }, [activateAppearance, deactivateAppearance]);
    return content;
  }
  return React.createElement(ActivateAppearance, null, children);
}

/** Mounts a named export (or the default export) from a portal module. */
export async function renderPortalComponent(file, exportName, options = {}) {
  const dom = browserDom(options.url ?? "https://portal.test/dashboard");
  const graph = portalLoader(options);
  const theme = graph.load("src/providers/theme-provider.tsx");
  const toast = graph.load("src/components/ui/toast.tsx");
  const Component = exportName ? graph.load(file)[exportName] : graph.load(file).default;
  const rendered = await mount(
    React.createElement(theme.ThemeProvider, null, accountAppearance(theme, (options.user ?? DEFAULT_USER).id,
      React.createElement(toast.ToastProvider, null, React.createElement(Component, options.props ?? null)))),
    { settleMs: options.settleMs ?? 900, steps: options.steps ?? 8 },
  );
  return {
    ...rendered,
    dom,
    services: graph.services,
    load: graph.load,
    /** Remounts the same page (used to prove no state survives a navigation). */
    async remount() {
      await rendered.unmount();
      return renderPortalComponent(file, exportName, options);
    },
    async cleanup() {
      await rendered.unmount();
      dom.restore();
    },
  };
}

/** Convenience wrapper for route components: mounts their default export. */
export function renderPortalPage(file, options = {}) {
  return renderPortalComponent(file, null, options);
}

export function clickByText(rendered, tag, text) {
  return rendered.click(() => [...rendered.container.querySelectorAll(tag)].find((element) => (element.textContent ?? "").trim().includes(text)));
}
