import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

test("curated library keeps every original ID and image URL with the canonical display names only", () => {
  const { LIBRARY_BACKGROUNDS } = loader()("src/config/backgrounds.ts");
  const expected = [
    ["library-anime-cat-wallpaper", "Blueprint Companions", "https://i.pinimg.com/1200x/bd/90/a6/bd90a6c8ea07dc7390e461b655a8b1c6.jpg"],
    ["library-cat-art", "Skywatchers", "https://i.pinimg.com/1200x/ae/b1/d2/aeb1d2d560705a8f7620b34c35966999.jpg"],
    ["library-amy", "Amy's Picnic Day", "https://i.pinimg.com/1200x/59/2a/55/592a5532986b30c081b0640764944518.jpg"],
    ["library-adventure-time", "Midnight Voyage", "https://i.pinimg.com/1200x/e3/d1/b5/e3d1b59477b20d63c0a75db5b0c24127.jpg"],
    ["library-adventure-time-sunset", "Golden Horizon", "https://i.pinimg.com/1200x/be/de/dc/bededc00fac939c0046488060d15d1e4.jpg"],
    ["library-sonic-shadow", "Rivalry Night", "https://i.pinimg.com/1200x/1c/02/2c/1c022cb5c0a35e7e8e9288b3a8fbbbde.jpg"],
    ["library-sleep-cuddles", "Dreamland Companions", "https://i.pinimg.com/1200x/bc/c9/f6/bcc9f6beb131c3d6a673d1663f4c3d4b.jpg"],
    ["library-sailor-moon", "Moonlit Reverie", "https://i.pinimg.com/1200x/24/20/33/242033c6394228a538ab6c6e73a4b714.jpg"],
    ["library-in-the-pool", "Reze's Summer Splash", "https://i.pinimg.com/1200x/52/f9/9c/52f99cd9821f3489b1b61649604fd947.jpg"],
    ["library-reze-tongue-out", "Playful Reze", "https://i.pinimg.com/736x/56/d1/ac/56d1acb2593616e93bc0887fc9c0ab95.jpg"],
    ["library-reze-flower-mirror", "Shattered Reflection", "https://i.pinimg.com/736x/03/41/55/034155da2c2c89482296959aad4583ad.jpg"],
    ["library-reze-guitar", "Reze After Dark", "https://i.pinimg.com/1200x/5d/90/35/5d9035fee91c755cfac6858530b87cba.jpg"],
    ["library-bakugou", "After the Battle", "https://i.pinimg.com/736x/18/9b/56/189b5631f265f73bae0265de0e0cb8ce.jpg"],
    ["library-bakugou-smile", "A Rare Smile", "https://i.pinimg.com/736x/14/02/59/140259e2d7ad7ac443c4474bda91375d.jpg"],
    ["library-chainsaw-man", "Chaos on the Road", "https://i.pinimg.com/1200x/7a/9a/22/7a9a22e584b8f787f384bbc3aee99dcc.jpg"],
    ["library-frieren", "A Quiet Memory", "https://i.pinimg.com/1200x/d8/bb/e6/d8bbe63666c32d46eef9a453fb01eab7.jpg"],
  ];
  assert.deepEqual(LIBRARY_BACKGROUNDS.map(({ id, label, image }) => [id, label, image]), expected);
  assert.ok(LIBRARY_BACKGROUNDS.every((entry) => !Object.hasOwn(entry, "description")));
});

test("background fit and position defaults and normalization", () => {
  const load = loader();
  const { DEFAULT_APPEARANCE } = load("src/lib/types.ts");
  const { normalizeAppearance } = load("src/lib/appearance.ts");

  assert.equal(DEFAULT_APPEARANCE.backgroundFit, "cover", "default fit must be cover");
  assert.equal(DEFAULT_APPEARANCE.backgroundPosition, "50% 50%", "default position must be 50% 50%");

  const normalized = normalizeAppearance({});
  assert.equal(normalized.backgroundFit, "cover");
  assert.equal(normalized.backgroundPosition, "50% 50%");

  const withContain = normalizeAppearance({ backgroundFit: "contain", backgroundPosition: "0% 0%" });
  assert.equal(withContain.backgroundFit, "contain");
  assert.equal(withContain.backgroundPosition, "0% 0%");

  const invalidFit = normalizeAppearance({ backgroundFit: "fill" });
  assert.equal(invalidFit.backgroundFit, "cover", "invalid fit should fallback to cover");

  const legacy = normalizeAppearance({ backgroundId: "aurora" });
  assert.equal(legacy.backgroundFit, "cover");
  assert.equal(legacy.backgroundPosition, "50% 50%");
});

test("settings API allowlist and validation includes fit/position", () => {
  const route = readFileSync(new URL("../src/app/api/settings/route.ts", import.meta.url), "utf8");
  assert.match(route, /APPEARANCE_KEYS.*backgroundFit/);
  assert.match(route, /APPEARANCE_KEYS.*backgroundPosition/);
  assert.match(route, /backgroundFit/);
  assert.match(route, /backgroundPosition/);
  assert.match(route, /cover.*contain/);
});

test("BackgroundMedia supports fit and position props", () => {
  const media = readFileSync(new URL("../src/components/ui/media.tsx", import.meta.url), "utf8");
  assert.match(media, /fit.*cover.*contain/);
  assert.match(media, /position/);
  assert.match(media, /object-cover/);
  assert.match(media, /object-contain/);
  assert.match(media, /objectPosition/);
});

test("AmbientBackground uses fit and position from appearance", () => {
  const logo = readFileSync(new URL("../src/components/domain/logo.tsx", import.meta.url), "utf8");
  assert.match(logo, /backgroundFit/);
  assert.match(logo, /backgroundPosition/);
  assert.match(logo, /fit.*appearance\.backgroundFit/);
  assert.match(logo, /position.*appearance\.backgroundPosition/);
});

test("Settings Background UI has fit, position, remove, preview, and quality warning", () => {
  const settings = readFileSync(new URL("../src/components/domain/background-settings.tsx", import.meta.url), "utf8");
  // Fit control
  assert.match(settings, /backgroundFit/);
  assert.match(settings, /Cover/);
  assert.match(settings, /Contain/);
  // Position control
  assert.match(settings, /backgroundPosition/);
  assert.match(settings, /Quick position/);
  assert.match(settings, /Center/);
  // Remove
  assert.match(settings, /Remove custom background/);
  // Live preview
  assert.match(settings, /Live preview/);
  assert.match(settings, /BackgroundMedia/);
  // Resolution warning
  assert.match(settings, /1920×1080/);
  assert.match(settings, /may appear soft/);
  // Cloudinary for custom uploads
  assert.match(settings, /backgroundUploadService\.uploadImage/);
  assert.match(settings, /original quality preserved/i);
});

test("custom background preserves quality – no resize/compress/thumbnail-as-bg", () => {
  const settings = readFileSync(new URL("../src/components/domain/background-settings.tsx", import.meta.url), "utf8");
  const media = readFileSync(new URL("../src/components/ui/media.tsx", import.meta.url), "utf8");
  const logo = readFileSync(new URL("../src/components/domain/logo.tsx", import.meta.url), "utf8");

  // No canvas processing for custom
  assert.doesNotMatch(settings, /createImageBitmap|OffscreenCanvas|canvas.*drawImage/);
  // No low-res preview used as background – same src for preview and actual
  assert.match(settings, /appearance\.backgroundImage/);
  // Media uses object-cover/contain, not object-fill for actual rendering (comment mentions object-fill as forbidden)
  // Check that BackgroundMedia does not return object-fill in JSX (only comment mentions it)
  const mediaWithoutComments = media.replace(/\/\*.*?\*\//gs, "").replace(/\/\/.*$/gm, "");
  assert.doesNotMatch(mediaWithoutComments, /object-fill/);
  assert.match(media, /object-cover/);
  // Logo comment about preserving quality
  assert.match(logo, /original quality|keeps.*sharp|preserves.*aspect/i);
});

test("existing backgrounds still supported – data URL, https URL, presets", () => {
  const load = loader();
  const { normalizeAppearance } = load("src/lib/appearance.ts");
  const { safeImage } = load("src/server/staff.ts");

  // Data URL
  const dataUrl = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=";
  const withData = normalizeAppearance({ backgroundId: "custom", backgroundImage: dataUrl });
  assert.equal(withData.backgroundImage, dataUrl);

  // HTTPS URL
  const httpsUrl = "https://example.com/bg.jpg";
  const withHttps = normalizeAppearance({ backgroundId: "custom", backgroundImage: httpsUrl });
  assert.equal(withHttps.backgroundImage, httpsUrl);

  // Preset
  const preset = normalizeAppearance({ backgroundId: "aurora" });
  assert.equal(preset.backgroundId, "aurora");
  assert.equal(preset.backgroundImage, null);

  // safeImage allows data URL up to 6M and https
  assert.equal(safeImage(dataUrl), dataUrl);
  assert.equal(safeImage(httpsUrl), httpsUrl);
});
