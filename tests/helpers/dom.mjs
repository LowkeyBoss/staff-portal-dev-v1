/**
 * Shared jsdom + React mounting helpers for behavioral UI tests.
 *
 * Behavioral tests must render the real components against the real service
 * layer (the demo/mock registry) so a regression in either is caught. Only
 * framework-level boundaries (routing, icon glyphs, the authenticated session)
 * are stubbed; everything else is the shipping code.
 */
import React, { act } from "react";
import { JSDOM } from "jsdom";
import { loader } from "./load-ts.mjs";

/** Re-exported so harnesses can build their own module graphs with the same loader. */
export const load = loader;

const GLOBALS = [
  "window", "document", "Node", "Element", "HTMLElement", "HTMLAnchorElement", "MutationObserver", "Event", "KeyboardEvent", "MouseEvent",
  "requestAnimationFrame", "cancelAnimationFrame", "IS_REACT_ACT_ENVIRONMENT", "localStorage", "sessionStorage",
  "getComputedStyle", "ResizeObserver", "IntersectionObserver",
];

class NoopObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() { return []; }
}

/** Installs a browser-like global environment. Call `restore()` when finished. */
export function browserDom(url = "https://portal.test/dashboard") {
  const dom = new JSDOM("<!doctype html><html><body><div id='root'></div></body></html>", { url, pretendToBeVisual: false });
  const previous = Object.fromEntries(GLOBALS.map((key) => [key, globalThis[key]]));
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  globalThis.Element = dom.window.Element;
  globalThis.HTMLElement = dom.window.HTMLElement;
  globalThis.HTMLAnchorElement = dom.window.HTMLAnchorElement;
  globalThis.Node = dom.window.Node;
  globalThis.MutationObserver = dom.window.MutationObserver;
  globalThis.Event = dom.window.Event;
  globalThis.KeyboardEvent = dom.window.KeyboardEvent;
  globalThis.MouseEvent = dom.window.MouseEvent;
  globalThis.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
  globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(0), 0);
  globalThis.cancelAnimationFrame = (timer) => clearTimeout(timer);
  globalThis.ResizeObserver = NoopObserver;
  globalThis.IntersectionObserver = NoopObserver;
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  globalThis.localStorage = dom.window.localStorage;
  globalThis.sessionStorage = dom.window.sessionStorage;
  dom.window.matchMedia = () => ({ matches: false, media: "", onchange: null, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false });
  return {
    dom,
    window: dom.window,
    document: dom.window.document,
    restore() {
      dom.window.close();
      for (const key of GLOBALS) {
        if (previous[key] === undefined) delete globalThis[key];
        else globalThis[key] = previous[key];
      }
    },
  };
}

/** Every `lucide-react` icon becomes an inert span; glyph rendering is not under test. */
export function iconStub() {
  const Icon = function StubIcon({ children, ...props }) { return React.createElement("span", props, children); };
  return new Proxy({}, { get: (_target, name) => (typeof name === "string" ? Icon : undefined) });
}

/** Loads the real demo service registry (`src/services/index.ts`). */
export function serviceRegistry(stubs = {}) {
  const load = loader({ stubs: { ...stubs } });
  return { load, services: load("src/services/index.ts") };
}

/** Wraps a service object so calls can be counted without changing behaviour. */
export function counting(name, target, counts) {
  return new Proxy(target, {
    get(object, property) {
      const value = object[property];
      if (typeof value !== "function") return value;
      return (...args) => {
        const key = `${name}.${String(property)}`;
        counts[key] = (counts[key] ?? 0) + 1;
        return value.apply(object, args);
      };
    },
  });
}

export function createBoundary(onError) {
  class Boundary extends React.Component {
    constructor(props) { super(props); this.state = { error: null }; }
    static getDerivedStateFromError(error) { return { error }; }
    componentDidCatch(error) { onError.push(error instanceof Error ? error.message : String(error)); }
    render() { return this.state.error ? React.createElement("div", { "data-render-error": "true" }, `ERR: ${String(this.state.error.message ?? this.state.error)}`) : this.props.children; }
  }
  return Boundary;
}

/**
 * Mounts `element` into `#root` inside `act`, waits for `settleMs`, and returns
 * inspection helpers. Kept synchronous with React's act environment so effects,
 * promises and state updates flush before assertions run.
 */
export async function mount(element, { settleMs = 900, steps = 6 } = {}) {
  const { createRoot } = await import("react-dom/client");
  const container = document.getElementById("root");
  const errors = [];
  const root = createRoot(container);
  await act(async () => { root.render(React.createElement(createBoundary(errors), null, element)); });
  for (let step = 0; step < steps; step += 1) {
    await act(() => new Promise((resolve) => setTimeout(resolve, Math.max(40, Math.round(settleMs / steps)))));
  }
  return {
    container,
    errors,
    html: () => container.innerHTML,
    text: () => container.textContent ?? "",
    /** Dialogs and popovers are portalled into `document.body`. */
    body: () => document.body,
    bodyText: () => document.body.textContent ?? "",
    /** Query across both the page tree and every managed portal. */
    queryAll: (selector) => [...container.querySelectorAll(selector), ...document.body.querySelectorAll(selector)],
    /**
     * Flushes pending work until `predicate` is true. Demo services carry
     * randomised latency, so fixed sleeps make tests flaky.
     */
    async waitFor(predicate, { timeoutMs = 8000, stepMs = 120 } = {}) {
      const deadline = Date.now() + timeoutMs;
      let ok = Boolean(predicate());
      while (!ok && Date.now() < deadline) {
        await act(() => new Promise((resolve) => setTimeout(resolve, stepMs)));
        ok = Boolean(predicate());
      }
      return ok;
    },
    /** Runs `ms` of additional flushing without remounting. */
    async settle(ms = 600, steps = 3) {
      for (let step = 0; step < steps; step += 1) {
        await act(() => new Promise((resolve) => setTimeout(resolve, Math.max(40, Math.round(ms / steps)))));
      }
    },
    async click(finder) {
      const element = finder();
      if (!element) throw new Error("click target not found");
      await act(async () => {
        element.dispatchEvent(new globalThis.MouseEvent("click", { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 60));
      });
      return element;
    },
    async type(element, value) {
      await act(async () => {
        const setter = Object.getOwnPropertyDescriptor(globalThis.window.HTMLInputElement.prototype, "value")?.set;
        const proto = element.tagName === "TEXTAREA" ? globalThis.window.HTMLTextAreaElement.prototype : globalThis.window.HTMLInputElement.prototype;
        setter.call(element, value);
        element.dispatchEvent(new globalThis.Event("input", { bubbles: true }));
        void proto;
        await new Promise((resolve) => setTimeout(resolve, 30));
      });
    },
    async submit(form) {
      await act(async () => {
        form.dispatchEvent(new globalThis.Event("submit", { bubbles: true, cancelable: true }));
        await new Promise((resolve) => setTimeout(resolve, 120));
      });
    },
    unmount: async () => { await act(async () => { root.unmount(); }); },
  };
}

/** All `<a>` elements whose text matches, for navigation assertions. */
export function linksByText(container, text) {
  return [...container.querySelectorAll("a")].filter((anchor) => (anchor.textContent ?? "").trim().includes(text));
}
