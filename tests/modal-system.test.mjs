import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { execSync } from "node:child_process";
import { loader } from "./helpers/load-ts.mjs";

const load = loader();
const source = readFileSync(new URL("../src/components/ui/modal.tsx", import.meta.url), "utf8");
const css = readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf8");
const manager = load("src/components/ui/overlay-manager.tsx");

/* ------------------------------------------------------------------ */
/*  Layering                                                           */
/* ------------------------------------------------------------------ */

test("managed overlays stay below the reserved viewport frame", () => {
  const root = manager.computeOverlayZIndex(1, 0, 1);
  const nested = manager.computeOverlayZIndex(1, 1, 2);
  const laterRoot = manager.computeOverlayZIndex(2, 0, 3);
  assert.ok(nested > root, "a popover opens above the dialog that owns it");
  assert.ok(laterRoot > nested, "a newer root stack sits above an older one");
  assert.ok(laterRoot <= manager.MAX_INTERACTIVE_OVERLAY_Z_INDEX);
  assert.ok(manager.IMPERSONATION_INDICATOR_Z_INDEX > manager.MAX_INTERACTIVE_OVERLAY_Z_INDEX);
});

test("the toast viewport is documented, above dialogs and below the frame", () => {
  assert.ok(manager.TOAST_Z_INDEX > manager.MAX_INTERACTIVE_OVERLAY_Z_INDEX);
  assert.ok(manager.TOAST_Z_INDEX < manager.IMPERSONATION_INDICATOR_Z_INDEX);
  const docs = readFileSync(new URL("../docs/layering.md", import.meta.url), "utf8");
  assert.match(docs, /Toast viewport/);
  assert.match(docs, /Never/);
  const toastSource = readFileSync(new URL("../src/components/ui/toast.tsx", import.meta.url), "utf8");
  assert.match(toastSource, /TOAST_Z_INDEX/);
});

test("no modal invents a raw z-index", () => {
  assert.doesNotMatch(source, /z-\[\d+\]/);
  assert.match(source, /style=\{\{ zIndex: zIndex \|\| 200 \}\}/, "the layer comes from the manager");
});

/* ------------------------------------------------------------------ */
/*  Structure and accessibility                                        */
/* ------------------------------------------------------------------ */

test("every modal renders a labelled close button in the header", () => {
  assert.match(source, /aria-label="Close dialog"/);
  assert.match(source, /data-modal-close=""/);
  assert.match(source, /showCloseButton = true/, "the close button is on by default");
  // Touch target + hover/focus states.
  assert.match(source, /h-10 w-10 shrink-0/);
  assert.match(source, /hover:bg-surface-3 hover:text-fg/);
  assert.match(source, /focus-visible:ring-2 focus-visible:ring-accent\/60/);
  // Explicit Cancel/Close actions are still supported.
  assert.match(source, /footer\?/);
});

test("the dialog is a labelled, modal portal with a described body", () => {
  assert.match(source, /role="dialog"/);
  assert.match(source, /aria-modal="true"/);
  assert.match(source, /aria-labelledby=\{labelledBy\}/);
  assert.match(source, /aria-describedby=\{description \? descriptionId : undefined\}/);
  assert.match(source, /createPortal\(/);
});

test("the header and footer stay fixed while only the body scrolls", () => {
  assert.match(source, /flex max-h-\[92dvh\] w-full flex-col overflow-hidden/);
  assert.match(source, /shrink-0 items-start gap-3 border-b border-border/);
  assert.match(source, /modal-body min-h-0 flex-1 overflow-y-auto overscroll-contain/);
  assert.match(source, /modal-footer shrink-0 border-t border-border/);
});

test("sizing is dynamic: max widths plus a viewport-relative height, never fixed heights", () => {
  for (const size of ["sm", "md", "lg", "xl", "full"]) {
    assert.match(source, new RegExp(`${size}: "max-w-`));
  }
  assert.match(source, /max-h-\[92dvh\]/);
  assert.match(source, /sm:max-h-\[min\(88dvh,940px\)\]/);
  assert.doesNotMatch(source, /h-\[600px\]|h-\[80vh\]/);
});

test("focus moves into the panel and returns to the trigger on close", () => {
  assert.match(source, /const previous = document\.activeElement instanceof HTMLElement \? document\.activeElement : null;/);
  assert.match(source, /if \(previous\?\.isConnected\) requestAnimationFrame\(\(\) => previous\.focus\(\{ preventScroll: true \}\)\)/);
  assert.match(source, /trapTabInOverlay\(/);
  assert.match(source, /\[autofocus\], \[data-autofocus\]/);
});

test("escape and outside clicks follow the layer manager policy", () => {
  assert.match(source, /setOnEscape\(closeOnEscape \? \(\) => requestClose\(\) : undefined\)/);
  assert.match(source, /if \(closeOnBackdrop\) requestClose\(\)/);
  assert.match(source, /closeOnBackdrop = true/);
  assert.match(source, /closeOnEscape = true/);
});

test("body scrolling is locked while a dialog is open", () => {
  assert.match(source, /useLockBodyScroll\(true\)/);
  assert.match(source, /if \(!mounted \|\| !props\.open\) return null;/, "the surface is only mounted while open");
  const hooks = readFileSync(new URL("../src/hooks/use-misc.ts", import.meta.url), "utf8");
  assert.match(hooks, /scrollLockCount/, "locks are reference-counted across nested dialogs");
});

test("entry and exit animation are reduced-motion aware", () => {
  assert.match(source, /const animate = !appearance\.reduceMotion/);
  assert.match(source, /data-closing=\{closing \? "true" : "false"\}/);
  assert.match(css, /@keyframes modal-in/);
  assert.match(css, /@keyframes modal-out/);
  assert.match(css, /@keyframes modal-backdrop-in/);
  assert.match(css, /\.modal-panel\[data-closing="true"\] \{ animation: modal-out/);
  assert.match(css, /prefers-reduced-motion: reduce\) \{[\s\S]*?\.modal-panel \{ animation: none/);
});

test("the premium surface uses design tokens, so it works in light and dark mode", () => {
  assert.match(css, /\.modal-panel \{[\s\S]*?var\(--surface\)/);
  assert.match(css, /\.modal-backdrop \{[\s\S]*?var\(--accent\)/);
  assert.match(css, /\.dark \.modal-panel/);
  assert.doesNotMatch(css, /\.modal-panel \{[^}]*#[0-9a-f]{6}/i, "no hardcoded colours");
});

test("phone and landscape rules keep content reachable", () => {
  assert.match(css, /@media \(max-width: 640px\) \{\s*\.modal-panel \{ max-height: 92dvh/);
  assert.match(css, /@media \(max-height: 520px\) and \(orientation: landscape\)/);
  assert.match(source, /flex items-end justify-center p-0 sm:items-center sm:p-4 md:p-6/);
});

/* ------------------------------------------------------------------ */
/*  Rendered output                                                    */
/* ------------------------------------------------------------------ */

test("the rendered dialog exposes the close control and scrollable body", () => {
  const stubs = {
    "react-dom": { createPortal: (element) => element },
    "@/components/ui/overlay-manager": {
      OverlayParent: ({ children }) => children,
      trapTabInOverlay: () => false,
      useOverlayLayer: () => ({
        id: "layer", zIndex: 1200, activate: () => () => undefined,
        setElements: () => undefined, setOnEscape: () => undefined, setOnOutside: () => undefined, setOnTab: () => undefined,
      }),
      TOAST_Z_INDEX: 1_000_010_000,
    },
    "@/providers/theme-provider": { useTheme: () => ({ appearance: { reduceMotion: false, effects: "enabled" } }) },
    "@/hooks/use-misc": { useLockBodyScroll: () => undefined, useMounted: () => true },
    "@/components/ui/button": { Button: ({ children, ...rest }) => React.createElement("button", rest, children) },
  };
  const { Modal } = loader({ stubs })("src/components/ui/modal.tsx");
  // Minimal DOM double: the component only reads `activeElement` while mounting.
  const previousDocument = globalThis.document;
  globalThis.document = { activeElement: null, body: {} };
  let markup;
  try {
    markup = renderToStaticMarkup(
      React.createElement(Modal, { open: true, onClose: () => undefined, title: "Test dialog", description: "Body copy" }, React.createElement("p", null, "content")),
    );
  } finally {
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
  assert.match(markup, /aria-label="Close dialog"/);
  assert.match(markup, /data-modal-close=""/);
  assert.match(markup, /role="dialog"/);
  assert.match(markup, /aria-modal="true"/);
  assert.match(markup, /modal-body/);
  assert.match(markup, /Test dialog/);
  assert.match(markup, /content/);
  // No nested scroll container on the panel itself.
  assert.equal((markup.match(/overflow-y-auto/g) ?? []).length, 1);
});

test("every modal surface in the dashboard goes through the shared component", () => {
  const files = execSync("grep -rl '@/components/ui/modal' src --include=*.tsx", { cwd: new URL("..", import.meta.url).pathname, encoding: "utf8" })
    .split("\n")
    .filter(Boolean);
  assert.ok(files.length >= 20, `expected the modal to be used widely, saw ${files.length}`);
  for (const file of files) {
    const content = readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
    assert.match(content, /from "@\/components\/ui\/modal"/);
    // Nothing re-implements a dialog surface next to the shared one.
    assert.doesNotMatch(content, /role="dialog"/, `${file} must not define its own dialog`);
  }
});
