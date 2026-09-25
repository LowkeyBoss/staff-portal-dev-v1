import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

const source = (file) => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");

test("toast progress and dismissal share a pauseable remaining-time clock", (t) => {
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: 1_000 });
  const { ToastClock } = loader()("src/lib/toast-clock.ts");
  const dismissed = [];
  const clock = new ToastClock((id) => dismissed.push(id));
  clock.start("first", 4_000);
  t.mock.timers.tick(1_550);
  clock.pause("first");
  t.mock.timers.tick(12_000);
  assert.deepEqual(dismissed, []);
  clock.resume("first");
  t.mock.timers.tick(2_449);
  assert.deepEqual(dismissed, []);
  t.mock.timers.tick(1);
  assert.deepEqual(dismissed, ["first"]);
  clock.start("second", 1_000);
  clock.cancel("second");
  clock.start("third", 3_000);
  clock.clear();
  t.mock.timers.tick(5_000);
  assert.deepEqual(dismissed, ["first"], "manual removal and provider teardown cancel their timers");

  const component = source("src/components/ui/toast.tsx");
  const css = source("src/app/globals.css");
  assert.match(component, /onMouseEnter=\{\(\) => clock\.pause\(t\.id\)\}/);
  assert.match(component, /onFocus=\{\(\) => clock\.pause\(t\.id\)\}/);
  assert.match(component, /onMouseLeave=.*clock\.resume\(t\.id\)/);
  assert.match(component, /style=\{\{ animationDuration: `\$\{t\.duration\}ms` \}\}/);
  assert.match(css, /\.toast-card:hover \.toast-progress,[\s\S]*?\.toast-card:focus-within \.toast-progress \{ animation-play-state: paused; \}/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\.toast-progress \{ display: none; \}/);
  assert.match(css, /html\[data-reduce-motion="true"\] \.toast-progress/);
});

function browserDom() {
  const dom = new JSDOM("<!doctype html><html><body><button id='launch'>Open</button><div id='root'></div></body></html>", { url: "https://portal.test" });
  const globals = ["window", "document", "HTMLElement", "Node", "MutationObserver", "Event", "KeyboardEvent", "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT"];
  const old = Object.fromEntries(globals.map((key) => [key, globalThis[key]]));
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.Event = dom.window.Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (timer) => clearTimeout(timer);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {} });
  dom.window.document.documentElement.dataset.reduceMotion = "true";
  return { dom, restore() { for (const key of globals) if (old[key] === undefined) delete globalThis[key]; else globalThis[key] = old[key]; dom.window.close(); } };
}

async function frame() { await act(() => new Promise((resolve) => setTimeout(resolve, 15))); }

test("managed modals trap focus, handle only the topmost Escape, restore focus and allow a responsive drawer", async () => {
  const env = browserDom();
  const { createRoot } = await import("react-dom/client");
  const load = loader();
  const { Modal } = load("src/components/ui/modal.tsx");
  const root = createRoot(document.getElementById("root"));
  const external = document.getElementById("launch");
  const closed = [];
  let setFirst, setSecond;
  function Example() {
    const [first, firstSetter] = React.useState(true);
    const [second, secondSetter] = React.useState(false);
    setFirst = firstSetter;
    setSecond = secondSetter;
    return React.createElement(React.Fragment, null,
      React.createElement(Modal, { open: first, onClose: () => { closed.push("first"); firstSetter(false); }, title: "First dialog", placement: "drawer-left" }, React.createElement("input", { "aria-label": "First input" })),
      React.createElement(Modal, { open: second, onClose: () => { closed.push("second"); secondSetter(false); }, title: "Second dialog", footer: React.createElement("button", { id: "last-stop" }, "Continue") }, React.createElement("input", { "aria-label": "Second input" })),
    );
  }
  try {
    external.focus();
    await act(async () => root.render(React.createElement(Example)));
    await frame();
    assert.equal(document.activeElement.getAttribute("aria-label"), "First input");
    await act(async () => setSecond(true));
    await frame();
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 2);
    const [drawer, top] = document.querySelectorAll('[role="dialog"]');
    assert.equal(drawer.closest('[data-placement="drawer-left"]') !== null, true);
    assert.ok(drawer.querySelector('button[aria-label="Close dialog"]'), "drawer has the same explicit top-right X");
    assert.equal(top.querySelector('h2').textContent, "Second dialog");
    assert.equal(document.activeElement.getAttribute("aria-label"), "Second input");
    assert.equal(document.body.style.overflow, "hidden");
    const last = document.getElementById("last-stop");
    last.focus();
    await act(async () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })));
    assert.equal(document.activeElement, top.querySelector('button[aria-label="Close dialog"]'), "Tab from last wraps to first control");
    await act(async () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    assert.deepEqual(closed, ["second"], "the lower dialog must not handle the same Escape");
    await frame();
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
    await frame();
    assert.equal(document.activeElement.getAttribute("aria-label"), "First input", "closing a nested layer restores parent focus");
    assert.equal(document.body.style.overflow, "hidden", "nested close does not unlock the page");
    await act(async () => drawer.querySelector('button[aria-label="Close dialog"]').click());
    assert.deepEqual(closed, ["second", "first"]);
    await frame();
    await frame();
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 0);
    assert.equal(document.activeElement, external, "closing the final dialog restores its trigger");
    assert.equal(document.body.style.overflow, "");
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

test("session guard keeps renewal failures inline, then closes its only warning on success without a toast", async () => {
  // Mount the real guard with controlled auth; no toast provider is present.
  const env = browserDom();
  let expiresAt = "2026-09-24T10:00:00.000Z";
  let secondsRemaining = 120;
  let called = 0;
  const load = loader({ stubs: {
    "@/providers/auth-provider": { useAuth: () => ({ status: "authenticated", secondsRemaining, sessionExpiresAt: expiresAt, async extendSession() { called++; if (called === 1) throw new Error("Network offline"); expiresAt = "2026-09-24T12:00:00.000Z"; secondsRemaining = 3600; }, async logout() {} }) },
    "next/navigation": { useRouter: () => ({ replace() { throw new Error("Should not redirect on renewal"); } }) },
  } });
  const { createRoot } = await import("react-dom/client");
  const { SessionGuard } = load("src/components/layout/session-guard.tsx");
  const root = createRoot(document.getElementById("root"));
  try {
    await act(async () => root.render(React.createElement(SessionGuard)));
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
    const button = [...document.querySelectorAll('button')].find((el) => el.textContent === "Extend Session");
    assert.ok(button);
    await act(async () => button.click());
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 1);
    assert.match(document.querySelector('[role="alert"]').textContent, /Network offline/);
    await act(async () => button.click());
    await frame();
    await act(async () => root.render(React.createElement(SessionGuard)));
    await frame();
    assert.equal(called, 2);
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 0, "server renewal's expiry resets the warning");
    assert.equal(document.querySelector('[role="status"]'), null, "no follow-up toast or popup");
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});

/** Animated (non-reduced-motion) browser environment: matchMedia reports
 * `matches: false` and no reduceMotion dataset, so the real 210 ms exit
 * window is observable — the freeze tests must NOT use browserDom(), which
 * forces reduced motion and would tear the dialog down instantly. */
function animatedDom() {
  const dom = new JSDOM("<!doctype html><html><body><button id='launch'>Open</button><div id='root'></div></body></html>", { url: "https://portal.test" });
  const globals = ["window", "document", "HTMLElement", "Node", "MutationObserver", "Event", "KeyboardEvent", "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT"];
  const old = Object.fromEntries(globals.map((key) => [key, globalThis[key]]));
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.Node = dom.window.Node;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.Event = dom.window.Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.requestAnimationFrame = (fn) => setTimeout(fn, 0);
  globalThis.cancelAnimationFrame = (timer) => clearTimeout(timer);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  dom.window.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  return { dom, restore() { for (const key of globals) if (old[key] === undefined) delete globalThis[key]; else globalThis[key] = old[key]; dom.window.close(); } };
}

test("closing freezes the last-open dialog behind pointer-events-none until the exit finishes, then Escape falls through", async () => {
  const env = animatedDom();
  const { createRoot } = await import("react-dom/client");
  const load = loader();
  const { Modal } = load("src/components/ui/modal.tsx");
  const root = createRoot(document.getElementById("root"));
  const closed = [];
  let setFirst, setSecond;
  function Example() {
    const [first, firstSetter] = React.useState(true);
    const [second, secondSetter] = React.useState(true);
    setFirst = firstSetter;
    setSecond = secondSetter;
    return React.createElement(React.Fragment, null,
      React.createElement(Modal, { open: first, onClose: () => { closed.push("first"); firstSetter(false); }, title: "Frozen record" }, React.createElement("p", null, "First body")),
      React.createElement(Modal, { open: second, onClose: () => { closed.push("second"); secondSetter(false); }, title: "Closing dialog" }, React.createElement("p", null, "Second body")),
    );
  }
  try {
    await act(async () => root.render(React.createElement(Example)));
    await frame();
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 2, "both dialogs mounted");
    // Escape closes only the top dialog.
    await act(async () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    assert.deepEqual(closed, ["second"]);
    // Inside the 210ms exit the last-open content stays visible but inert.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    const wrappers = [...document.querySelectorAll(".premium-modal")];
    const exitingWrapper = wrappers.find((el) => el.dataset.state === "closed");
    assert.ok(exitingWrapper, "the closing wrapper is marked data-state=closed");
    const exitingDialog = exitingWrapper.querySelector('[role="dialog"]');
    assert.ok(exitingDialog, "the closing dialog is still mounted during the exit");
    assert.match(exitingDialog.querySelector("h2").textContent, /Closing dialog/, "frozen snapshot still renders the last-open content");
    assert.equal(exitingWrapper.classList.contains("pointer-events-none"), true, "backdrop and panel ignore pointers during the exit");
    assert.equal(exitingDialog.querySelector('button[aria-label="Close dialog"]').disabled, true, "the close control is inert while exiting");
    assert.ok(wrappers.some((el) => el.dataset.state === "open"), "the dialog beneath stays interactive");
    // The exiting layer no longer owns Escape — it falls through to the dialog beneath.
    await act(async () => document.dispatchEvent(new window.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })));
    assert.deepEqual(closed, ["second", "first"], "Escape during the exit hits the dialog below instead of being swallowed");
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
    assert.equal(document.querySelectorAll('[role="dialog"]').length, 0, "both dialogs unmount after their exits");
    assert.equal(document.body.style.overflow, "", "the scroll lock releases after the animated exits");
  } finally {
    await act(async () => root.unmount());
    env.restore();
  }
});
