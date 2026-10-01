import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

const API_BASE = "https://api.example.test/api";
const PROFILE = {
  id: "PH-0012",
  modId: "PH-0012",
  username: "bea",
  discordId: "discord-12",
  discordUsername: "bea",
  displayName: "Bea Example",
  email: "bea@example.test",
  avatar: null,
  banner: null,
  pronouns: "she/her",
  role: "moderator",
  status: "active",
  staffSince: "2023-06-01",
  birthday: "04-12",
  birthYear: null,
  birthdayVisible: false,
  timezone: "UTC",
  bio: "",
  standing: "good",
  standingScore: 80,
  standingHistory: [],
  statistics: {
    reportsHandled: 1,
    ticketsHandled: 2,
    moderations: 3,
    messages30d: 4,
    voiceHours30d: 5,
    activityScore: 6,
    activityTrend: [1, 2],
    actionMix: { warnings: 1, mutes: 0, kicks: 0, bans: 0 },
    avgResponseMinutes: 7,
    hourly: [0, 1, 0],
  },
  trainingProgress: 50,
  account: { status: "active", statusReason: null, statusSince: null, tokenVersion: 4, mustChangePassword: false },
  createdAt: "2023-06-01T00:00:00.000Z",
  updatedAt: "2026-09-30T00:00:00.000Z",
};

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
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  return load("src/services/api/auth.ts").apiAuthService;
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

test("an empty login response is accepted only when the follow-up session identifies the user", async () => {
  const auth = services();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === `${API_BASE}/auth/login`) return new Response(null, { status: 204 });
    if (url === `${API_BASE}/auth/session`) return json({ authenticated: true, user: PROFILE, expiresAt: "2099-01-01T00:00:00.000Z" });
    throw new Error(`Unexpected request: ${url}`);
  };
  try {
    assert.deepEqual(await auth.login(" bea ", "not-logged", false), PROFILE);
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.credentials, "include");
    assert.deepEqual(JSON.parse(calls[0].init.body), { username: "bea", password: "not-logged", remember: false });
    assert.deepEqual(calls.map((call) => call.url), [`${API_BASE}/auth/login`, `${API_BASE}/auth/session`]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("a 2xx login with no session is not treated as authenticated", async () => {
  const auth = services();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => url === `${API_BASE}/auth/login`
    ? new Response(null, { status: 204 })
    : json({ authenticated: false, user: null });
  try {
    await assert.rejects(auth.login("bea", "not-logged", false), (error) => error.code === "server_error");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
