import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const API_BASE = "https://api.example.test/api";
function services() {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: {
            csrfCookieName: "ph_csrf",
            csrfHeaderName: "X-CSRF-Token",
            sessionCookieName: "ph_session",
          },
        },
        IS_PRODUCTION: true,
      },
      "@/lib/i18n": { DEFAULT_APPEARANCE: { backgroundId: "aurora" } },
    },
  });
  return {
    notifications: load("src/services/api/notifications.ts").apiNotificationService,
    settings: load("src/services/api/settings.ts").apiSettingsService,
    client: load("src/services/api/client.ts"),
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

const notification = {
  id: "N-1",
  userId: "PH-0012",
  type: "security",
  title: "New sign-in",
  body: "A sign-in was recorded.",
  href: "/dashboard/settings?section=security",
  read: false,
  createdAt: "2026-10-01T12:00:00.000Z",
};

const settingsRow = {
  language: "en",
  appearance: {},
  notifications: { announcements: true, evaluations: true, training: true, birthdays: true, requests: true, security: true },
  theme: "dark",
  accentId: "violet",
  accentCustom: null,
  paletteId: "midnight",
  paletteCustom: null,
};

test("candidate collection/entity validators reject malformed envelopes instead of fabricating data", () => {
  const { client: { requireApiArray, requireApiEntity, requireApiEntityArray, ApiError } } = services();
  assert.deepEqual(requireApiArray({ items: [] }, "items", "Test service"), []);
  assert.throws(() => requireApiArray({ items: null }, "items", "Test service"), (error) => error instanceof ApiError && error.code === "invalid_response");
  assert.throws(() => requireApiEntity({ item: {} }, "item", "Test service"), (error) => error instanceof ApiError && error.code === "invalid_response");
  assert.throws(() => requireApiEntityArray({ items: [{ id: "" }] }, "items", "Test service"), (error) => error instanceof ApiError && error.code === "invalid_response");
});

test("notification reads require a valid server payload and use the credentialed API transport", async () => {
  const { notifications, client: { ApiError } } = services();
  const originalFetch = globalThis.fetch;
  const requests = [];
  globalThis.fetch = async (url, init) => {
    requests.push({ url, init });
    return json({ notifications: [notification] });
  };
  try {
    assert.deepEqual(await notifications.list("PH-0012"), [notification]);
    assert.equal(requests[0].url, `${API_BASE}/notifications`);
    assert.equal(requests[0].init.credentials, "include");

    globalThis.fetch = async () => json({ notifications: [{ ...notification, type: "unknown" }] });
    await assert.rejects(notifications.list("PH-0012"), (error) => error instanceof ApiError && error.code === "invalid_response");

    globalThis.fetch = async () => json({ items: [] });
    await assert.rejects(notifications.list("PH-0012"), (error) => error instanceof ApiError && error.code === "invalid_response");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("notification mutations require explicit backend acknowledgement; unconfirmed 2xx is not success", async () => {
  const { notifications, client: { ApiError } } = services();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => json({ message: "updated" });
    await assert.rejects(notifications.markRead("N-1"), (error) => error instanceof ApiError && error.code === "invalid_response");

    globalThis.fetch = async () => json({ ok: false, code: "conflict", error: "Conflict." });
    await assert.rejects(notifications.markAllRead("PH-0012"), (error) => error instanceof ApiError && error.status === 409);

    globalThis.fetch = async () => json({ ok: true });
    await assert.doesNotReject(notifications.markRead("N-1"));
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("settings reads reject incomplete payloads instead of silently substituting preference defaults", async () => {
  const { settings, client: { ApiError } } = services();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => json({});
    await assert.rejects(settings.load(), (error) => error instanceof ApiError && error.code === "invalid_response");

    globalThis.fetch = async () => json(settingsRow);
    const loaded = await settings.load();
    assert.equal(loaded.language, "en");
    assert.equal(loaded.notifications.security, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("settings mutations do not resolve successfully without explicit backend acknowledgement", async () => {
  const { settings, client: { ApiError } } = services();
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => new Response(null, { status: 204 });
    await assert.rejects(settings.saveNotifications(settingsRow.notifications), (error) => error instanceof ApiError && error.code === "invalid_response");

    globalThis.fetch = async () => json({ ok: true });
    await assert.doesNotReject(settings.saveNotifications(settingsRow.notifications));
  } finally {
    globalThis.fetch = originalFetch;
  }
});
