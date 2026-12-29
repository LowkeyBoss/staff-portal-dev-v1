import assert from "node:assert/strict";
import test from "node:test";
import React from "react";
import { browserDom, iconStub, mount } from "./helpers/dom.mjs";
import { loader } from "./helpers/load-ts.mjs";

const origin = "https://api.example.test";
const env = { NODE_ENV: "production", NEXT_PUBLIC_API_URL: origin };
const json = (body, status = 200) => Response.json(body, { status });
const expiresAt = "2099-01-01T00:00:00.000Z";
const id = "staff_test";
const identity = { id, rank: "moderator", accountStatus: "active", tokenVersion: 1, mustChangePassword: true };
const pending = { authenticated: true, user: identity, expiresAt, mustChangePassword: true, permissions: [] };
const profile = {
  id, modId: "PH-0004", username: "test.moderator", displayName: "Test Moderator", role: identity.rank,
  discordId: null, discordUsername: null, email: "", avatar: null, banner: null, pronouns: "they/them",
  status: "active", staffSince: "02-29-2024", birthday: "02-29", birthYear: null, birthdayVisible: false,
  timezone: "UTC", bio: "", standing: "good", standingScore: null, standingHistory: [], trainingProgress: 0,
  statistics: {
    reportsHandled: 0, ticketsHandled: 0, moderations: 0, messages30d: 0, voiceHours30d: 0, activityScore: 0,
    avgResponseMinutes: 0, activityTrend: [], hourly: [], actionMix: { warnings: 0, mutes: 0, kicks: 0, bans: 0 },
  },
  account: { status: "active", statusReason: null, statusSince: null, tokenVersion: 2, mustChangePassword: false },
  createdAt: "2024-02-29T00:00:00Z", updatedAt: "2024-02-29T00:00:00Z",
};
const signedOut = { authenticated: false, user: null };
const full = { authenticated: true, user: profile, expiresAt, tokenVersion: 2, mustChangePassword: false };
const snapshot = {
  user: { id, rank: profile.role, accountStatus: "active", tokenVersion: 2 },
  impersonating: null, impersonationMode: null, impersonationId: null, invalidImpersonation: false,
  revision: "test", catalog: [], permissions: ["view:dashboard"],
};

// Mount the real production auth adapter, provider, password form and notifications.
// Only routing, icons and the network boundary are substituted.
async function render(t, respond, loginPage = false) {
  const dom = browserDom(loginPage ? "https://portal.example.test/" : "https://portal.example.test/dashboard");
  const oldFetch = globalThis.fetch;
  const oldCustomEvent = globalThis.CustomEvent;
  globalThis.CustomEvent = dom.window.CustomEvent;
  const calls = [];
  const navigation = [];
  const router = { replace: (path) => navigation.push(path) };
  globalThis.fetch = async (url, init) => {
    assert.ok(url.startsWith(`${origin}/api/`));
    const path = url.slice(`${origin}/api`.length);
    calls.push(path);
    if (path === "/notifications") return json({ notifications: [] });
    return respond(path, init);
  };
  let page;
  t.after(async () => { await page?.unmount(); globalThis.fetch = oldFetch; globalThis.CustomEvent = oldCustomEvent; dom.restore(); });
  const services = {};
  const load = loader({ env, stubs: {
    "@/services": services, "lucide-react": iconStub(),
    "next/navigation": { useRouter: () => router, useSearchParams: () => new URLSearchParams() },
    "next/link": ({ children, ...props }) => React.createElement("a", props, children),
  } });
  Object.assign(services, load("src/services/index.ts"));
  const { AuthProvider, useAuth } = load("src/providers/auth-provider.tsx");
  const { ThemeProvider } = load("src/providers/theme-provider.tsx");
  const { NotificationsProvider } = load("src/providers/notifications-provider.tsx");
  const { ToastProvider } = load("src/components/ui/toast.tsx");
  const { LoginClient } = load("src/app/login-client.tsx");
  function Protected() {
    const { can, user, status } = useAuth();
    return status === "authenticated" && user && can("view:dashboard") ? React.createElement("main", null, "Staff dashboard") : null;
  }
  const el = React.createElement;
  const child = loginPage ? el(LoginClient) : el(NotificationsProvider, null, el(Protected));
  page = await mount(el(ThemeProvider, null, el(ToastProvider, null, el(AuthProvider, { dashboardAppearance: !loginPage }, child))),
    { settleMs: 120, steps: 2 });
  assert.deepEqual(page.errors, []);
  const field = (selector) => page.container.querySelector(selector);
  const password = load("src/lib/new-staff.ts").generateTemporaryPassword;
  return { page, field, password, calls, navigation, services };
}

test("username login validates the cookie first and presents only the change form; sign-out needs no permissions", async (t) => {
  let state = signedOut;
  let sentUsername = false;
  const { page, calls, navigation, field, password } = await render(t, (path, init) => {
    if (path === "/auth/session") return json(state);
    if (path === "/auth/login") {
      const body = JSON.parse(init.body);
      sentUsername = body.username === profile.username && !("email" in body) && init.credentials === "include";
      state = pending;
      return json({ user: identity, mustChangePassword: true });
    }
    if (path === "/auth/logout") { state = signedOut; return json({ ok: true }); }
    return json({}, 403);
  }, true);
  assert.equal(field('label[for="identifier"]').textContent.includes("Username"), true);
  assert.doesNotMatch(field("#identifier").placeholder, /email/i);
  await page.type(field("#identifier"), ` ${profile.username} `);
  await page.type(field("#password"), password());
  await page.submit(field("form"));
  assert.ok(sentUsername);
  assert.ok(field("#gate-current"));
  assert.equal(field("#identifier"), null);
  assert.deepEqual(calls, ["/auth/session", "/auth/login", "/auth/session"]);
  assert.deepEqual(navigation, []);
  await page.click(() => [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Sign out")));
  assert.ok(field("#identifier"));
  assert.deepEqual(calls.slice(3), ["/auth/logout", "/auth/session"]);
});

test("direct portal access: no profile, permission, theme or notifications until successful rotation and session recheck", async (t) => {
  let state = pending;
  let expected;
  const { page, calls, field, password, services } = await render(t, (path, init) => {
    if (path === "/auth/session") return json(state);
    if (path === "/auth/password") {
      if (JSON.parse(init.body).current !== expected) return json({ code: "forbidden", error: "Current password is incorrect." }, 403);
      state = full;
      return json({ ok: true });
    }
    if (path === "/permissions/effective") return json(snapshot);
    return json({}, 503);
  });
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event("online"));
  await page.settle(120, 2);
  assert.deepEqual(calls, ["/auth/session"]);
  assert.ok(field("#gate-current"));
  assert.equal(field("main"), null);
  expected = password();
  const next = password();
  await page.type(field("#gate-current"), password());
  await page.type(field("#gate-next"), next);
  await page.type(field("#gate-confirm"), password());
  await page.submit(field("form"));
  assert.match(page.text(), /don't match/);
  assert.deepEqual(calls, ["/auth/session"]);
  await page.type(field("#gate-confirm"), next);
  await page.submit(field("form"));
  assert.match(page.text(), /incorrect/);
  assert.deepEqual(calls, ["/auth/session", "/auth/password"]);
  await page.type(field("#gate-current"), expected);
  await page.submit(field("form"));
  assert.ok(await page.waitFor(() => field("main") && calls.includes("/notifications")));
  assert.deepEqual(calls.slice(2, 6), ["/auth/password", "/auth/session", "/permissions/effective", "/auth/session"]);
  assert.ok(calls.indexOf("/settings") > 5);
  assert.ok(calls.indexOf("/notifications") > 5);
  assert.equal(services.authService.getSession()?.tokenVersion, 2);
  assert.equal(field("#gate-current"), null);
  assert.deepEqual(page.errors, []);
});

test("a successful POST alone never authorizes access; retry rechecks the session without resubmitting secrets", async (t) => {
  let state = pending;
  const { page, field, password, calls } = await render(t, (path) => {
    if (path === "/auth/session") return json(state);
    if (path === "/auth/password") return json({ ok: true });
    return json({}, 503);
  });
  const next = password();
  await page.type(field("#gate-current"), password());
  await page.type(field("#gate-next"), next);
  await page.type(field("#gate-confirm"), next);
  await page.submit(field("form"));
  assert.match(page.text(), /Retry session check/);
  assert.equal(field("input"), null);
  assert.deepEqual(calls, ["/auth/session", "/auth/password", "/auth/session"]);
  state = full;
  await page.submit(field("form"));
  assert.ok(await page.waitFor(() => page.text().includes("Access could not be verified")));
  assert.equal(field("main"), null);
  assert.deepEqual(calls.slice(3), ["/auth/session", "/permissions/effective"]);
});

test("an invalid rank or inactive pending account fails closed without profile fallback", async (t) => {
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  const auth = loader({ env })("src/services/api/auth.ts").apiAuthService;
  for (const patch of [{ rank: "invalid" }, { accountStatus: "disabled" }, { id: "" }]) {
    const paths = [];
    globalThis.fetch = async (url) => { paths.push(new URL(url).pathname); return json({ ...pending, user: { ...identity, ...patch } }); };
    await assert.rejects(() => auth.getCurrentUser(), { code: "invalid_response" });
    assert.deepEqual(paths, ["/api/auth/session"]);
  }
});

test("a changed session cannot carry another staff identity into the portal", async (t) => {
  let state = pending;
  const { page, field, password, calls } = await render(t, (path) => {
    if (path === "/auth/session") return json(state);
    if (path === "/auth/password") { state = { ...full, user: { ...profile, id: "different_staff" } }; return json({ ok: true }); }
    return json(snapshot);
  });
  const next = password();
  await page.type(field("#gate-current"), password());
  await page.type(field("#gate-next"), next);
  await page.type(field("#gate-confirm"), next);
  await page.submit(field("form"));
  assert.equal(field("main"), null);
  assert.deepEqual(calls, ["/auth/session", "/auth/password", "/auth/session"]);
});

test("a stale permission snapshot never activates account settings, notifications or a protected page", async (t) => {
  const { page, field, calls } = await render(t, (path) => path === "/auth/session" ? json(full)
    : json({ ...snapshot, user: { ...snapshot.user, tokenVersion: 1 } }));
  assert.equal(field("main"), null);
  assert.deepEqual(calls, ["/auth/session", "/permissions/effective", "/auth/session"]);
  assert.deepEqual(page.errors, []);
});
