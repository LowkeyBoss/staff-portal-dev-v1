import assert from "node:assert/strict";
import test from "node:test";
import React, { act } from "react";
import { randomUUID } from "node:crypto";
import { accountAppearance, portalLoader, renderPortalComponent } from "./helpers/portal-harness.mjs";
import { browserDom, mount, serviceRegistry } from "./helpers/dom.mjs";

const image = "https://example.org/works/colourful.png";
function setup() {
  const { load, services } = serviceRegistry();
  const { DEFAULT_APPEARANCE } = load("src/lib/types.ts");
  const { backgroundEffectsFrom } = load("src/lib/background-presets.ts");
  const effects = backgroundEffectsFrom(DEFAULT_APPEARANCE);
  const seeded = [
    { id: randomUUID(), name: "Working sky", kind: "image", mediaUrl: image, fit: "contain", position: "0% 50%", effects,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    { id: randomUUID(), name: "Broken sky", kind: "image", mediaUrl: "https://bad.example/art/no.png", fit: "cover", position: "50% 50%", effects,
      createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
  ];
  const records = [...seeded];
  const writes = [];
  const calls = [];
  const backgroundsService = {
    list: async () => [...records],
    create: async (input) => {
      calls.push(["create", input]);
      const result = { ...input, id: randomUUID(), createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
      records.unshift(result);
      return result;
    },
    update: async (id, patch) => {
      calls.push(["update", id, patch]);
      const idx = records.findIndex((bg) => bg.id === id);
      records[idx] = { ...records[idx], ...patch };
      return { background: records[idx], appearance: undefined };
    },
    remove: async (id) => {
      calls.push(["remove", id]);
      records.splice(records.findIndex((bg) => bg.id === id), 1);
      return { appearance: null };
    },
  };
  const settingsService = {
    ...services.settingsService,
    load: async () => null,
    saveAppearance: async (next) => { writes.push(next); },
  };
  return { records, seeded, writes, calls, defaults: DEFAULT_APPEARANCE, library: load("src/config/backgrounds.ts").LIBRARY_BACKGROUNDS,
    services: { ...services, backgroundsService, settingsService, backgroundUploadService: { ...services.backgroundUploadService, useUrl: async (url) => url.trim() } } };
}
const button = (r, text) => [...r.body().querySelectorAll("button")].find((el) => el.textContent.trim() === text);
const tab = (r, key) => r.container.querySelector(`#background-collections-tab-${key}`);
const editor = (r) => r.body().querySelector('[role="dialog"]') ?? r.container.querySelector('#background-collection-panel');

/** Render real settings/UI and theme provider. Fake services only replace the
 * network boundary so clicks, picker state, modal behavior and saves are real. */
test("Background library UI: all collections, independently broken art, create/apply/edit/delete and effects", async () => {
  const s = setup();
  const r = await renderPortalComponent("src/components/domain/background-settings.tsx", "BackgroundSection", { services: s.services, settleMs: 250, steps: 3 });
  try {
    assert.deepEqual(r.errors, []);
    assert.equal(r.container.querySelectorAll('[role="tablist"][aria-label="Background collections"] [role="tab"]').length, 4);
    assert.match(tab(r, "library").textContent, /Library16/);
    assert.match(tab(r, "mine").textContent, /My Backgrounds2/);
    await r.click(() => tab(r, "library"));
    assert.match(r.text(), /The curated library/);
    const target = s.library[0];
    assert.equal(Object.hasOwn(target, "description"), false);
    assert.equal([...r.container.querySelectorAll(".group")].filter((card) => card.querySelector("img")).length, 16);
    // One broken remote image must not blank the whole grid or other art.
    const second = s.library[1];
    const secondCard = [...r.container.querySelectorAll(".group")].find((el) => el.querySelector("img")?.getAttribute("src") === second.image);
    assert.ok(secondCard, "the second image has its own preview");
    await act(async () => secondCard.querySelector("img").dispatchEvent(new r.dom.window.Event("error")));
    assert.match(secondCard.textContent, /Image unavailable/);
    assert.equal(secondCard.querySelector("button").disabled, true);
    assert.ok(r.text().includes(target.label), "the first image stays available");
    const firstCard = [...r.container.querySelectorAll(".group")].find((el) => el.querySelector("img")?.getAttribute("src") === target.image);
    assert.deepEqual([...firstCard.querySelectorAll("p")].map((p) => p.textContent), [target.label], "curated cards show no captions");
    await r.click(() => firstCard.querySelector("button"));
    assert.equal(s.writes.at(-1).backgroundId, target.id);
    assert.equal(s.writes.at(-1).selectedBackgroundId, null);
    assert.equal(r.container.querySelector("#background-collection-panel img")?.getAttribute("src"), target.image);
    assert.deepEqual(r.errors, []);
    const search = r.container.querySelector('input[aria-label="Search library backgrounds"]');
    await r.type(search, "Skywatchers");
    assert.deepEqual([...r.container.querySelectorAll(".group p")].map((p) => p.textContent), ["Skywatchers"],
      "search uses the new canonical names even when a preview failed independently");
    await r.type(search, "Anime Cat Wallpaper");
    assert.match(r.text(), /No matching artwork/, "original labels are no longer searchable or displayed");

    await r.click(() => tab(r, "mine"));
    const brokenCard = [...r.container.querySelectorAll(".group")].find((el) => el.querySelector("img")?.getAttribute("src") === s.seeded[1].mediaUrl);
    await act(async () => brokenCard.querySelector("img").dispatchEvent(new r.dom.window.Event("error")));
    assert.match(brokenCard.textContent, /Unavailable/);
    assert.match(r.text(), /Working sky/, "a different saved card is unaffected");

    // Direct URL -> preview loads -> save as reusable snapshot -> apply normal appearance.
    await r.type(editor(r).querySelector('input[aria-label="Image URL"]'), "https://example.org/works/own.png");
    await r.click(() => button(r, "Preview URL"));
    const preview = await r.waitFor(() => editor(r).querySelector('img[src="https://example.org/works/own.png"]'));
    assert.ok(preview, "media is previewed before becoming available to apply");
    await act(async () => editor(r).querySelector('img[src="https://example.org/works/own.png"]').dispatchEvent(new r.dom.window.Event("load")));
    await r.type(editor(r).querySelector('input[aria-label="Background name"]'), "Mine forever");
    assert.equal(button(r, "Save & apply").disabled, false);
    await r.click(() => button(r, "Save & apply"));
    assert.equal(s.calls.at(-1)[0], "create");
    assert.equal(s.writes.at(-1).backgroundImage, "https://example.org/works/own.png");
    assert.equal(s.writes.at(-1).selectedBackgroundId, s.records[0].id);
    assert.match(r.text(), /Mine forever/);

    await r.click(() => r.body().querySelector('button[aria-label="Edit Mine forever"]'));
    assert.match(r.body().textContent, /Edit Mine forever/);
    await r.type(editor(r).querySelector('input[aria-label="Background name"]'), "Retitled sky");
    await r.click(() => editor(r).querySelector('button[aria-label="Set focal point Top left"]'));
    await r.click(() => editor(r).querySelector('button[aria-label="Save changes"]') ?? button(r, "Save changes"));
    assert.equal(s.records[0].name, "Retitled sky");
    assert.equal(s.records[0].position, "0% 0%");
    await r.click(() => r.body().querySelector('button[aria-label="Delete Retitled sky"]'));
    assert.match(r.body().textContent, /Delete Retitled sky\?/);
    assert.equal(s.records.length, 3, "confirmation must happen before deletion");
    await r.click(() => button(r, "Delete background"));
    assert.equal(s.records.length, 2);
    assert.ok(!r.container.textContent.includes("Retitled sky"));
    assert.deepEqual(r.errors, []);
  } finally {
    await r.cleanup();
  }
});

test("Background library hides animated controls without permission and respects read-only state", async () => {
  const s = setup();
  const noMotion = await renderPortalComponent("src/components/domain/background-settings.tsx", "BackgroundSection", { services: s.services, can: (p) => p !== "manage:animated_backgrounds", settleMs: 250, steps: 3 });
  try {
    assert.deepEqual(noMotion.errors, []);
    assert.equal(tab(noMotion, "animated"), null);
    assert.ok(tab(noMotion, "mine"));
  } finally { await noMotion.cleanup(); }

  const readOnly = await renderPortalComponent("src/components/domain/background-settings.tsx", "BackgroundSection", { services: s.services, readOnly: true, settleMs: 250, steps: 3 });
  try {
    await readOnly.click(() => tab(readOnly, "mine"));
    assert.equal(readOnly.container.querySelector('button[aria-label="Edit Working sky"]').disabled, true);
    assert.equal(readOnly.container.querySelector('button[aria-label="Delete Working sky"]').disabled, true);
    assert.equal(button(readOnly, "Save & apply").disabled, true);
    assert.deepEqual(readOnly.errors, []);
  } finally { await readOnly.cleanup(); }
});

test("demo saved presets persist for the signed-in account, not another account", async () => {
  const { restore, window } = browserDom();
  try {
    window.localStorage.setItem("ph.session", JSON.stringify({ userId: "PH-0001" }));
    const { services, load } = serviceRegistry();
    const { backgroundEffectsFrom } = load("src/lib/background-presets.ts");
    const defaults = load("src/lib/types.ts").DEFAULT_APPEARANCE;
    const made = await services.backgroundsService.create({ name: "Demo scene", kind: "image", mediaUrl: image, fit: "cover", position: "50% 50%", effects: backgroundEffectsFrom(defaults) });
    assert.equal((await services.backgroundsService.list()).some((bg) => bg.id === made.id), true);
    window.localStorage.setItem("ph.session", JSON.stringify({ userId: "PH-0002" }));
    assert.equal((await services.backgroundsService.list()).some((bg) => bg.id === made.id), false);
    await assert.rejects(services.backgroundsService.update(made.id, { name: "Not mine" }), /not found|your library/i);
    window.localStorage.setItem("ph.session", JSON.stringify({ userId: "PH-0001" }));
    assert.equal((await services.backgroundsService.list()).find((bg) => bg.id === made.id).name, "Demo scene");
  } finally { restore(); }
});

test("reduced motion keeps GIFs hidden while still allowing named animated presets to be saved", async () => {
  const s = setup();
  s.services.settingsService.load = async () => ({ appearance: { ...s.defaults, reduceMotion: true } });
  s.records.unshift({ ...s.seeded[0], id: randomUUID(), name: "Existing loop", kind: "gif", mediaUrl: "https://example.org/loop.gif" });
  const r = await renderPortalComponent("src/components/domain/background-settings.tsx", "BackgroundSection", { services: s.services, settleMs: 250, steps: 3 });
  try {
    await r.click(() => tab(r, "animated"));
    assert.match(r.text(), /GIF hidden for reduced motion/);
    assert.match(r.text(), /Reduced motion is on/);
    await r.type(editor(r).querySelector('input[aria-label="Media URL"]'), "https://example.org/new-loop.gif");
    await r.click(() => button(r, "Preview URL"));
    await r.type(editor(r).querySelector('input[aria-label="Background name"]'), "Gentle loop");
    assert.equal(button(r, "Save & apply").disabled, false,
      "saving a GIF is possible even when the animation cannot be previewed under reduced motion");
    await r.click(() => button(r, "Save & apply"));
    assert.equal(s.records[0].name, "Gentle loop");
    assert.equal(s.writes.at(-1).animatedBackground.mediaUrl, "https://example.org/new-loop.gif");
    assert.equal(s.writes.at(-1).reduceMotion, true);
    assert.deepEqual(r.errors, []);
  } finally { await r.cleanup(); }
});

test("video background pauses when reduced motion turns on and preserves contain/focal fit", async () => {
  const dom = browserDom();
  const prototype = dom.window.HTMLMediaElement.prototype;
  const oldPlay = prototype.play;
  const oldPause = prototype.pause;
  const called = { play: 0, pause: 0 };
  prototype.play = () => { called.play += 1; return Promise.resolve(); };
  prototype.pause = () => { called.pause += 1; };
  const BackgroundMedia = serviceRegistry().load("src/components/ui/media.tsx").BackgroundMedia;
  function MediaHarness() {
    const [reduced, setReduced] = React.useState(false);
    return React.createElement("div", null,
      React.createElement("button", { onClick: () => setReduced(true) }, "Reduce motion"),
      React.createElement(BackgroundMedia, { src: "https://example.org/clip.mp4", video: true, fit: "contain", position: "25% 75%", autoPlay: !reduced }));
  }
  const r = await mount(React.createElement(MediaHarness), { settleMs: 100, steps: 1 });
  try {
    assert.equal(called.play, 1);
    const video = r.container.querySelector("video");
    assert.match(video.className, /object-contain/);
    assert.equal(video.style.objectPosition, "25% 75%");
    assert.equal(video.muted, true);
    assert.equal(video.loop, true);
    assert.equal(video.autoplay, true);
    await r.click(() => r.container.querySelector("button"));
    assert.equal(called.pause, 1);
    assert.equal(video.autoplay, false);
    assert.deepEqual(r.errors, []);
  } finally {
    await r.unmount();
    prototype.play = oldPlay;
    prototype.pause = oldPause;
    dom.restore();
  }
});

test("missing animated storage offers a session-only preview and never persists its blob URL", async () => {
  const dom = browserDom();
  const originalCreate = URL.createObjectURL;
  const originalRevoke = URL.revokeObjectURL;
  const revoked = [];
  URL.createObjectURL = () => "blob:https://portal.test/session-gif";
  URL.revokeObjectURL = (src) => { revoked.push(src); };
  dom.window.localStorage.setItem("ph.session", JSON.stringify({ userId: "PH-0001" }));
  const { load: serviceLoad, services } = serviceRegistry();
  const { load } = portalLoader({ services, extraStubs: { "@/lib/background-presets": serviceLoad("src/lib/background-presets.ts") } });
  const theme = load("src/providers/theme-provider.tsx");
  const { ThemeProvider } = theme;
  const { ToastProvider } = load("src/components/ui/toast.tsx");
  const { BackgroundSection } = load("src/components/domain/background-settings.tsx");
  const session = load("src/lib/media-session.ts");
  let r;
  try {
    r = await mount(React.createElement(ThemeProvider, null, accountAppearance(theme, "PH-0001",
      React.createElement(ToastProvider, null, React.createElement(BackgroundSection)))), { settleMs: 250, steps: 3 });
    await r.click(() => tab(r, "animated"));
    await r.click(() => button(r, "Upload"));
    const input = r.container.querySelector('input[type="file"][aria-label="Choose GIF"]');
    const file = new dom.window.File(["GIF89a"], "loop.gif", { type: "image/gif" });
    Object.defineProperty(input, "files", { configurable: true, value: [file] });
    await act(async () => {
      input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    assert.ok(await r.waitFor(() => r.text().includes("Session-only preview")));
    assert.ok(!button(r, "Save & apply"), "session-only media cannot be saved as a reusable preset");
    const blob = r.container.querySelector('img[src="blob:https://portal.test/session-gif"]');
    assert.ok(blob);
    await act(async () => blob.dispatchEvent(new dom.window.Event("load")));
    assert.equal(button(r, "Preview this session").disabled, false);
    await r.click(() => button(r, "Preview this session"));
    assert.equal(session.getSessionMedia(), "blob:https://portal.test/session-gif");
    const appearance = JSON.parse(dom.window.localStorage.getItem("ph.user-settings"))["PH-0001"].appearance;
    assert.equal(appearance.animatedBackground.enabled, true);
    assert.equal(appearance.animatedBackground.mediaUrl, null);
    assert.equal(dom.window.localStorage.getItem("ph.appearance").includes("blob:"), false);
    assert.deepEqual(r.errors, []);
  } finally {
    session.setSessionMedia(null);
    if (r) await r.unmount();
    URL.createObjectURL = originalCreate;
    URL.revokeObjectURL = originalRevoke;
    dom.restore();
  }
  assert.ok(revoked.includes("blob:https://portal.test/session-gif"), "the session's object URL is released");
});

test("public hydration ignores even an owned cached image; portal restores it only after authentication", async () => {
  const { renderToString } = await import("react-dom/server");
  const { hydrateRoot } = await import("react-dom/client");
  const { services } = serviceRegistry();
  let loads = 0;
  const graph = portalLoader({ services: {
    ...services, settingsService: { ...services.settingsService, load: async () => { loads++; return null; } },
  } });
  const theme = graph.load("src/providers/theme-provider.tsx");
  const { ThemeProvider, useTheme } = theme;
  function Readout() { return React.createElement("span", null, useTheme().appearance.backgroundId); }
  const publicElement = React.createElement(ThemeProvider, null, React.createElement(Readout));
  const serverMarkup = renderToString(publicElement);
  assert.match(serverMarkup, /aurora/);
  const dom = browserDom();
  const rootElement = dom.document.querySelector("#root");
  rootElement.innerHTML = serverMarkup;
  dom.window.localStorage.setItem("ph.appearance", JSON.stringify({ backgroundId: "custom", backgroundImage: image }));
  dom.window.localStorage.setItem("ph.appearance-owner", "PH-0001");
  const errors = [];
  const previousError = console.error;
  console.error = (...args) => { errors.push(args.map(String).join(" ")); };
  let root;
  try {
    await act(async () => { root = hydrateRoot(rootElement, publicElement); });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 100)));
    dom.window.dispatchEvent(new dom.window.Event("focus"));
    assert.equal(rootElement.textContent, "aurora", "public route never restores ph.appearance");
    assert.equal(loads, 0, "public route never fetches authenticated settings");
    await act(async () => { root.render(React.createElement(ThemeProvider, null, accountAppearance(theme, "PH-0001", React.createElement(Readout)))); });
    assert.equal(rootElement.textContent, "custom", "only the authenticated account may restore its cached choice");
    assert.equal(loads, 1);
    await act(async () => { root.render(publicElement); });
    assert.equal(rootElement.textContent, "aurora", "returning to public route clears the rendered account appearance");
    assert.equal(dom.window.localStorage.getItem("ph.appearance-owner"), "PH-0001", "the saved cache remains intact");
    assert.equal(errors.some((error) => /Hydration failed|server rendered HTML didn't match/.test(error)), false,
      "the server and first client paint must have the same background");
  } finally {
    if (root) await act(async () => root.unmount());
    console.error = previousError;
    dom.restore();
  }
});

test("demo permission revocation permits ordinary edits and stopping old motion, but not restarting it", async () => {
  const { restore, window } = browserDom();
  try {
    window.localStorage.setItem("ph.session", JSON.stringify({ userId: "PH-0001" }));
    const { services, load } = serviceRegistry();
    const defaults = load("src/lib/types.ts").DEFAULT_APPEARANCE;
    const { backgroundEffectsFrom, appearanceForSavedBackground } = load("src/lib/background-presets.ts");
    const saved = await services.backgroundsService.create({ name: "Old GIF", kind: "gif", mediaUrl: "https://example.org/old.gif",
      fit: "cover", position: "50% 50%", effects: backgroundEffectsFrom(defaults) });
    const selected = { ...defaults, ...appearanceForSavedBackground(saved, defaults) };
    await services.settingsService.saveAppearance(selected);
    window.localStorage.setItem("ph.demo-role", "moderator");
    assert.equal((await services.backgroundsService.list()).some((entry) => entry.id === saved.id), false);
    await services.settingsService.saveAppearance({ ...selected, opacity: 82 });
    await services.settingsService.saveAppearance({ ...selected, opacity: 82, selectedBackgroundId: null,
      animatedBackground: { ...selected.animatedBackground, enabled: false } });
    await assert.rejects(services.settingsService.saveAppearance({ ...selected, opacity: 82 }), /permission/i);
  } finally { restore(); }
});
