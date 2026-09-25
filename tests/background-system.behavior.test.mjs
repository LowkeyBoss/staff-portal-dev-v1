import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { loader } from "./helpers/load-ts.mjs";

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
