import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { loader } from "./helpers/load-ts.mjs";

test("retired link-preview values normalize identically on first load and refresh", () => {
  const load = loader();
  const { normalizeAppearance } = load("src/lib/appearance.ts");
  const firstLoad = normalizeAppearance(null);
  const legacyOff = normalizeAppearance({ sidebarOrientation: "right", linkPreview: false });
  const legacyOn = normalizeAppearance({ sidebarOrientation: "right", linkPreview: true });
  const legacyBehavior = normalizeAppearance({ sidebarOrientation: "right", linkPreviewBehavior: "hover" });

  assert.deepEqual(legacyOff, legacyOn);
  assert.equal(Object.hasOwn(firstLoad, "linkPreview"), false);
  assert.equal(Object.hasOwn(legacyOff, "linkPreview"), false);
  assert.equal(Object.hasOwn(firstLoad, "linkPreviewBehavior"), false);
  assert.equal(Object.hasOwn(legacyBehavior, "linkPreviewBehavior"), false);
  assert.equal(legacyOff.sidebarOrientation, "right");
  const settingsRoute = readFileSync(new URL("../src/app/api/settings/route.ts", import.meta.url), "utf8");
  assert.match(settingsRoute, /delete input\.linkPreview/);
  assert.match(settingsRoute, /linkPreviewBehavior/);
});

test("shell navigation preserves ordinary anchor and browser-native destination behavior", () => {
  const Link = ({ href, children, ...props }) => React.createElement("a", { href, ...props }, children);
  const load = loader({ stubs: { "next/link": Link } });
  const { ShellLink } = load("src/components/layout/shell-link.tsx");
  const markup = renderToStaticMarkup(React.createElement(ShellLink, { href: "/dashboard/forms" }, "Forms"));
  const signOutDestination = renderToStaticMarkup(React.createElement(ShellLink, { href: "/" }, "Sign in"));

  assert.match(markup, /^<a href="\/dashboard\/forms"/);
  assert.match(markup, />Forms<\/a>$/);
  assert.match(signOutDestination, /^<a href="\/"/);
  assert.match(signOutDestination, />Sign in<\/a>$/);
  assert.doesNotMatch(markup, /data-(?:shell-)?(?:link-)?preview|onMouseEnter/);
  const source = readFileSync(new URL("../src/components/layout/shell-link.tsx", import.meta.url), "utf8");
  assert.match(source, /Native destination previews\/status-bar UI belong to the browser/);
});

test("account settings tabs expose tab-panel relationships and preserve keyboard navigation", () => {
  const load = loader();
  const { Tabs } = load("src/components/ui/tabs.tsx");
  const markup = renderToStaticMarkup(React.createElement(Tabs, {
    items: [{ value: "profile", label: "Profile" }],
    value: "profile", onChange() {}, ariaLabel: "Account settings sections", idPrefix: "account-settings", panelId: "account-settings-panel",
  }));
  assert.match(markup, /role="tablist" aria-label="Account settings sections"/);
  const source = readFileSync(new URL("../src/components/ui/tabs.tsx", import.meta.url), "utf8");
  assert.match(source, /e\.key === "ArrowRight"/);
  assert.match(source, /e\.key === "ArrowLeft"/);
  assert.match(source, /e\.key === "Home"/);
  assert.match(source, /e\.key === "End"/);
  const settings = readFileSync(new URL("../src/app/(portal)/dashboard/settings/page.tsx", import.meta.url), "utf8");
  // Account now contains only Profile — Privacy moved to Privacy & Security
  assert.doesNotMatch(settings, /accountTab/);
  assert.match(settings, /AccountProfileSection/);
  assert.match(settings, /AccountPrivacySection/);
});

test("impersonation frame portals to the viewport root above managed overlays without catching input", () => {
  let mounted = false;
  let effect;
  const reactStub = {
    useState: () => [mounted, (value) => { mounted = typeof value === "function" ? value(mounted) : value; }],
    useEffect: (callback) => { effect = callback; },
  };
  const body = { id: "document-body" };
  const previousDocument = globalThis.document;
  globalThis.document = { body };
  try {
    const load = loader({ stubs: {
      react: reactStub,
      "react-dom": { createPortal: (element, target) => ({ element, target }) },
      "@/components/ui/overlay-manager": { IMPERSONATION_INDICATOR_Z_INDEX: 2_147_483_647 },
    } });
    const { ImpersonationViewportIndicator } = load("src/components/layout/impersonation-viewport-indicator.tsx");

    assert.equal(ImpersonationViewportIndicator({ active: true }), null, "must not portal before client mount");
    effect();
    const portal = ImpersonationViewportIndicator({ active: true });
    assert.equal(portal.target, body);
    assert.equal(portal.element.props.style.zIndex, 2_147_483_647);
    assert.equal(portal.element.props["aria-hidden"], "true");
    assert.equal(ImpersonationViewportIndicator({ active: false }), null);

    const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
    const frame = css.match(/\.impersonation-viewport-indicator\s*\{([^}]+)\}/)?.[1] ?? "";
    assert.match(frame, /position:\s*fixed/);
    assert.match(frame, /inset:\s*0/);
    assert.match(frame, /pointer-events:\s*none/);
    assert.match(css, /@media \(max-width:\s*640px\)/);
    const policy = readFileSync(new URL("../src/components/ui/overlay-manager.tsx", import.meta.url), "utf8");
    assert.match(policy, /const zIndex = computeOverlayZIndex\(/);
    assert.match(css, /html\[data-permission-check="true"\] body \[data-impersonation-viewport-indicator="true"\] \{ visibility: visible !important; \}/);
    assert.match(css, /prefers-reduced-motion/);
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});

test("overlay layer calculation stays below the reserved viewport indicator", () => {
  const load = loader();
  const { computeOverlayZIndex, MAX_INTERACTIVE_OVERLAY_Z_INDEX, IMPERSONATION_INDICATOR_Z_INDEX } = load("src/components/ui/overlay-manager.tsx");
  const rootDialog = computeOverlayZIndex(2, 0, 4);
  const nestedPopover = computeOverlayZIndex(2, 1, 5);
  const secondRoot = computeOverlayZIndex(3, 0, 1);

  assert.ok(nestedPopover > rootDialog);
  assert.ok(secondRoot > nestedPopover);
  assert.ok(computeOverlayZIndex(100, 100, 100, 9_999_999_999) <= MAX_INTERACTIVE_OVERLAY_Z_INDEX);
  assert.ok(IMPERSONATION_INDICATOR_Z_INDEX > MAX_INTERACTIVE_OVERLAY_Z_INDEX);
});
