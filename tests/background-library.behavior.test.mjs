import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID, createHash } from "node:crypto";
import { newDb } from "pg-mem";
import { drizzle } from "drizzle-orm/node-postgres";
import { eq } from "drizzle-orm";
import { generateDrizzleJson, generateMigration } from "drizzle-kit/api";
import { loader } from "./helpers/load-ts.mjs";

/** Exercise the shipping routes + authorization + schema, without a local Postgres service.
 * Only pg-mem's unsupported driver options are adapted, as in staff-governance. */
async function harness() {
  const memory = newDb();
  const { Pool, Client } = memory.adapters.createPg();
  for (const Driver of [Pool, Client]) {
    const query = Driver.prototype.query;
    Driver.prototype.query = async function (config, values, callback) {
      if (typeof config !== "object" || (!config.types && !config.rowMode)) return query.call(this, config, values, callback);
      const { types: _types, rowMode, ...options } = config;
      const result = await query.call(this, options, values, callback);
      if (rowMode === "array") result.rows = result.rows.map((row) => Object.values(row));
      return result;
    };
  }
  const pool = new Pool();
  const db = drizzle(pool);
  const load = loader({
    env: { NEXT_PUBLIC_APP_ENV: "production", AUTH_SECRET: `background-tests-${randomUUID()}-${randomUUID()}`,
      CLOUDINARY_CLOUD_NAME: "test-cloud", CLOUDINARY_API_KEY: "test-key", CLOUDINARY_API_SECRET: "test-secret",
      CLOUDINARY_BACKGROUND_IMAGE_PRESET: "signed-stills", CLOUDINARY_BACKGROUND_GIF_PRESET: "signed-gifs", CLOUDINARY_BACKGROUND_VIDEO_PRESET: "signed-videos" },
    stubs: { "@/db": { getDb: () => db } },
  });
  const schema = load("src/db/schema.ts");
  for (const ddl of await generateMigration(generateDrizzleJson({}), generateDrizzleJson(schema))) await pool.query(ddl);
  const auth = load("src/server/auth.ts");
  const defaults = load("src/lib/i18n.ts").DEFAULT_APPEARANCE;
  const routes = {
    collection: load("src/app/api/backgrounds/route.ts"),
    item: load("src/app/api/backgrounds/[id]/route.ts"),
    upload: load("src/app/api/backgrounds/upload/route.ts"),
    settings: load("src/app/api/settings/route.ts"),
  };
  const tokens = {};
  for (const rank of ["owner", "moderator"]) {
    const [account] = await db.insert(schema.staffAccounts).values({
      id: rank, modId: `TEST-${rank}`, username: `background-${rank}`, displayName: `Test ${rank}`,
      rank, passwordHash: auth.hashPassword("TestOnlyPassword123!"),
    }).returning();
    tokens[rank] = (await auth.createSession(account, { device: "Test", location: "Test", ip: "192.0.2.99" })).token;
  }
  function request(rank, path, method = "GET", body, extras = {}) {
    return new Request(`https://portal.test${path}`, {
      method,
      headers: {
        ...(rank ? { Cookie: `ph_token=${tokens[rank]}` } : {}),
        ...(body ? { "Content-Type": "application/json" } : {}), ...extras,
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  }
  async function response(route, method, rank, path, body, extras) {
    const res = await route[method](request(rank, path, method, body, extras),
      { params: Promise.resolve({ id: decodeURIComponent(path.split("/").pop()) }) });
    return { status: res.status, data: await res.json() };
  }
  async function close() { await pool.end(); }
  return { load, db, schema, routes, defaults, auth, tokens, request, response, close };
}

const image = "https://example.org/art/glowing-sky.png";
const gif = "https://example.org/sky/animated.gif";
const video = "https://example.org/sky/animated.mp4";
function input(h, kind = "image", mediaUrl = image) {
  const { backgroundEffectsFrom } = h.load("src/lib/background-presets.ts");
  return { name: "My sky", kind, mediaUrl, fit: "contain", position: "25% 75%",
    effects: { ...backgroundEffectsFrom(h.defaults), blur: 12, opacity: 87, saturation: 114, scrim: 71 } };
}

test("saved backgrounds: real owner-scoped API, selection, active edits, deletion, animation permission and signed uploads", async (t) => {
  const h = await harness();
  const { db, schema, routes: r, defaults: d, response: call } = h;
  const { appearanceForSavedBackground } = h.load("src/lib/background-presets.ts");
  const path = (id) => `/api/backgrounds/${id}`;
  let saved;
  try {
    await t.test("authentication, validation, and per-account collection isolation", async () => {
      assert.equal((await call(r.collection, "GET", null, "/api/backgrounds")).status, 401);
      assert.deepEqual((await call(r.collection, "GET", "owner", "/api/backgrounds")).data.backgrounds, []);
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), mediaUrl: "http://insecure.test/photo.png" })).status, 400);
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), mediaUrl: gif })).status, 400);
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), fit: "stretch" })).status, 400);
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), position: "url(javascript:alert(1))" })).status, 400);
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), effects: { ...input(h).effects, blur: 9999 } })).status, 400);
      const result = await call(r.collection, "POST", "owner", "/api/backgrounds", input(h));
      assert.equal(result.status, 201);
      saved = result.data.background;
      assert.equal(saved.name, "My sky");
      assert.equal(saved.fit, "contain");
      assert.equal(saved.position, "25% 75%");
      assert.equal(saved.effects.blur, 12);
      assert.equal((await call(r.collection, "GET", "moderator", "/api/backgrounds")).data.backgrounds.length, 0);
      assert.equal((await call(r.item, "PATCH", "moderator", path(saved.id), { name: "Stolen" })).status, 404);
      assert.equal((await call(r.item, "DELETE", "moderator", path(saved.id))).status, 404);
      assert.equal((await call(r.item, "PATCH", "owner", path(saved.id), { userId: "moderator" })).status, 400);
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { selectedBackgroundId: saved.id } })).status, 409);
    });

    await t.test("a saved image applies through existing appearance fields; edit updates active snapshot; delete restores the default", async () => {
      const applied = appearanceForSavedBackground(saved, d);
      assert.equal(applied.backgroundId, "custom");
      assert.equal(applied.backgroundImage, image);
      assert.equal(applied.reduceMotion, undefined, "personal effects never override accessibility preference");
      const selected = await call(r.settings, "PUT", "owner", "/api/settings", { appearance: applied });
      assert.equal(selected.status, 200);
      assert.equal(selected.data.appearance.selectedBackgroundId, saved.id);
      assert.equal(selected.data.appearance.backgroundPosition, "25% 75%");
      assert.equal(selected.data.appearance.blur, 12);
      const edit = await call(r.item, "PATCH", "owner", path(saved.id), { name: "Renamed sky", position: "75% 25%", effects: { ...saved.effects, saturation: 88 } });
      assert.equal(edit.status, 200);
      assert.equal(edit.data.background.name, "Renamed sky");
      assert.equal(edit.data.appearance.backgroundPosition, "75% 25%", "the active canvas changes immediately");
      assert.equal(edit.data.appearance.saturation, 88);
      const removed = await call(r.item, "DELETE", "owner", path(saved.id));
      assert.equal(removed.status, 200);
      assert.equal(removed.data.appearance.selectedBackgroundId, null);
      assert.equal(removed.data.appearance.backgroundId, "aurora");
      assert.equal(removed.data.appearance.backgroundImage, null);
      assert.equal((await call(r.collection, "GET", "owner", "/api/backgrounds")).data.backgrounds.length, 0);
      assert.equal((await call(r.item, "DELETE", "owner", path(saved.id))).status, 404);
    });

    await t.test("an existing inline image remains valid for appearance and can be a persistent still preset", async () => {
      const dataUrl = `data:image/png;base64,${"A".repeat(24_000)}`; // exceeds the old 16 KB settings request cap
      const legacy = await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { backgroundId: "custom", backgroundImage: dataUrl } });
      assert.equal(legacy.status, 200);
      assert.equal(legacy.data.appearance.backgroundImage, dataUrl);
      const created = await call(r.collection, "POST", "moderator", "/api/backgrounds", input(h, "image", dataUrl));
      assert.equal(created.status, 201);
      assert.equal(created.data.background.mediaUrl, dataUrl);
      const stillSelected = await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { selectedBackgroundId: created.data.background.id } });
      assert.equal(stillSelected.status, 200);
      const others = await call(r.collection, "GET", "owner", "/api/backgrounds");
      assert.equal(others.data.backgrounds.length, 0);
    });

    await t.test("animated writes and uploads are server-gated by the authoritative permission; ordinary edits remain allowed", async () => {
      const denied = await call(r.collection, "POST", "moderator", "/api/backgrounds", input(h, "gif", gif));
      assert.equal(denied.status, 403);
      assert.equal((await call(r.upload, "POST", "moderator", "/api/backgrounds/upload", { kind: "video", size: 1024, mime: "video/mp4" })).status, 403);
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { animatedBackground: { enabled: true, source: "gif", mediaUrl: gif } } })).status, 403);
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { backgroundId: "custom", backgroundImage: gif } })).status, 403);
      // A user-level grant through the same effective permission model as the Global Permissions Manager.
      const overrideId = randomUUID();
      await db.insert(schema.permissionOverrides).values({ id: overrideId, scope: "user", target: "moderator", permission: "manage:animated_backgrounds", effect: "allow" });
      const result = await call(r.collection, "POST", "moderator", "/api/backgrounds", input(h, "gif", gif));
      assert.equal(result.status, 201);
      const animated = result.data.background;
      const active = await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: appearanceForSavedBackground(animated, d) });
      assert.equal(active.status, 200);
      assert.equal(active.data.appearance.animatedBackground.enabled, true);
      assert.equal(active.data.appearance.animatedBackground.fit, "contain");
      const clip = await call(r.collection, "POST", "owner", "/api/backgrounds", input(h, "video", video));
      assert.equal(clip.status, 201);
      await db.update(schema.permissionOverrides).set({ effect: "deny" }).where(eq(schema.permissionOverrides.id, overrideId));
      assert.equal((await call(r.collection, "GET", "moderator", "/api/backgrounds")).data.backgrounds.every((b) => b.kind === "image"), true);
      assert.equal((await call(r.item, "PATCH", "moderator", path(animated.id), { name: "Bypass" })).status, 403);
      assert.equal((await call(r.item, "DELETE", "moderator", path(animated.id))).status, 403);
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { opacity: 91 } })).status, 200,
        "revoking animated access does not block ordinary settings edits when legacy media is unchanged");
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { selectedBackgroundId: null, animatedBackground: { enabled: false } } })).status, 200,
        "a revoked member must be able to stop using their old animated background");
      assert.equal((await call(r.settings, "PUT", "moderator", "/api/settings", { appearance: { selectedBackgroundId: animated.id } })).status, 403,
        "the removed grant must prevent re-selecting animated media");
    });

    await t.test("signed uploads constrain kind, MIME, declared bytes, account folder and original-quality parameters", async () => {
      assert.equal((await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "image", size: 4_000_001, mime: "image/png" })).status, 400);
      assert.equal((await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "image", size: 1000, mime: "image/gif" })).status, 400);
      assert.equal((await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "gif", size: 25_000_001, mime: "image/gif" })).status, 400);
      const sign = await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "image", size: 1000, mime: "image/png" });
      assert.equal(sign.status, 200);
      assert.equal(sign.data.fields.allowed_formats, "jpg,jpeg,png,webp,avif");
      assert.equal(sign.data.fields.upload_preset, "signed-stills");
      assert.match(sign.data.fields.folder, /backgrounds\/owner$/);
      assert.equal(sign.data.url, "https://api.cloudinary.com/v1_1/test-cloud/image/upload");
      assert.equal(sign.data.fields.api_key, "test-key");
      assert.equal(sign.data.fields.quality, undefined, "never sign a downscale/transcode");
      assert.equal(sign.data.fields.eager, undefined);
      const unsigned = Object.entries(sign.data.fields).filter(([key]) => key !== "api_key" && key !== "signature")
        .sort(([a], [b]) => a.localeCompare(b)).map(([key, val]) => `${key}=${val}`).join("&");
      assert.equal(sign.data.fields.signature, createHash("sha1").update(unsigned + "test-secret").digest("hex"));
      const animatedSign = await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "gif", size: 1000, mime: "image/gif" });
      assert.equal(animatedSign.data.fields.allowed_formats, "gif");
      assert.equal(animatedSign.data.fields.upload_preset, "signed-gifs");
      const videoSign = await call(r.upload, "POST", "owner", "/api/backgrounds/upload", { kind: "video", size: 1000, mime: "video/mp4" });
      assert.equal(videoSign.data.fields.allowed_formats, "mp4");
      assert.equal(videoSign.data.fields.upload_preset, "signed-videos");
      assert.match(videoSign.data.url, /\/video\/upload$/);
    });

    await t.test("read-only impersonation cannot write another person's library; master scopes to the target", async () => {
      const impersonation = h.auth.impersonationCookie("moderator", "owner");
      const readOnly = { Cookie: `ph_token=${h.tokens.owner}; ${impersonation.split(";")[0]}` };
      assert.equal((await call(r.collection, "POST", "owner", "/api/backgrounds", input(h), readOnly)).status, 403);
      assert.equal((await call(r.collection, "GET", "owner", "/api/backgrounds", undefined, readOnly)).data.backgrounds.length, 1);
      const masterCookie = h.auth.impersonationCookie("moderator", "owner", "master");
      const master = { Cookie: `ph_token=${h.tokens.owner}; ${masterCookie.split(";")[0]}` };
      const created = await call(r.collection, "POST", "owner", "/api/backgrounds", { ...input(h), name: "For moderator" }, master);
      assert.equal(created.status, 201);
      assert.equal((await call(r.collection, "GET", "moderator", "/api/backgrounds")).data.backgrounds.length, 2);
      assert.equal((await call(r.collection, "GET", "owner", "/api/backgrounds")).data.backgrounds.length, 1);
    });
  } finally {
    await h.close();
  }
});

test("production upload adapter keeps original bytes with persistent API data-URL fallback, never fakes animated persistence", async () => {
  const { browserDom } = await import("./helpers/dom.mjs");
  const dom = browserDom();
  const originalReader = globalThis.FileReader;
  globalThis.FileReader = dom.window.FileReader;
  const calls = [];
  class ApiError extends Error { constructor(code) { super(code); this.code = code; } }
  const load = loader({ stubs: { "./permissions": {
    ApiError,
    governanceRequest: async (path, init) => {
      calls.push([path, JSON.parse(init.body)]);
      throw new ApiError("media_storage_unavailable");
    },
  } } });
  try {
    const service = load("src/services/api/backgrounds.ts").apiBackgroundUploadService;
    const imageBytes = "unmodified-image-bytes";
    const imageFile = new dom.window.File([imageBytes], "source.png", { type: "image/png" });
    const inline = await service.uploadImage(imageFile);
    assert.equal(inline, `data:image/png;base64,${Buffer.from(imageBytes).toString("base64")}`);
    assert.deepEqual(calls[0], ["/backgrounds/upload", { kind: "image", size: imageFile.size, mime: "image/png" }]);
    await assert.rejects(service.uploadMedia(new dom.window.File(["GIF89a"], "loop.gif", { type: "image/gif" })),
      (err) => err.name === "MediaStorageUnavailableError", "a missing media provider must not claim to save a GIF");
    assert.equal(await service.useUrl(" https://example.org/sky.png "), "https://example.org/sky.png");
    await assert.rejects(service.useUrl("http://unsafe.example/sky.png"), /https/i);
  } finally {
    if (originalReader === undefined) delete globalThis.FileReader; else globalThis.FileReader = originalReader;
    dom.restore();
  }
});
