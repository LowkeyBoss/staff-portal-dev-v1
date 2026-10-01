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
  return {
    auth: load("src/services/api/auth.ts").apiAuthService,
    ApiError: load("src/services/api/client.ts").ApiError,
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { "Content-Type": "application/json" },
});

test("getCurrentUser treats the observed unauthenticated session response as signed out", async () => {
  const { auth } = services();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    assert.equal(url, `${API_BASE}/auth/session`);
    assert.equal(init.credentials, "include");
    return json({ authenticated: false, user: null });
  };
  try {
    assert.equal(await auth.getCurrentUser(), null);
    assert.equal(auth.getSession(), null);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getCurrentUser resolves identity from a persisted staff record, not fabricated profile defaults", async () => {
  const { auth } = services();
  const originalFetch = globalThis.fetch;
  const urls = [];
  globalThis.fetch = async (url, init) => {
    urls.push(url);
    assert.equal(init.credentials, "include");
    if (url === `${API_BASE}/auth/session`) {
      return json({ authenticated: true, user: { id: PROFILE.id, tokenVersion: 4 }, expiresAt: "2099-01-01T00:00:00.000Z" });
    }
    if (url === `${API_BASE}/staff/${PROFILE.id}`) return json({ staff: PROFILE });
    throw new Error(`Unexpected API request: ${url}`);
  };
  try {
    assert.deepEqual(await auth.getCurrentUser(), PROFILE);
    assert.deepEqual(urls, [`${API_BASE}/auth/session`, `${API_BASE}/staff/${PROFILE.id}`]);
    assert.deepEqual(auth.getSession(), {
      userId: PROFILE.id,
      token: null,
      issuedAt: null,
      expiresAt: "2099-01-01T00:00:00.000Z",
      tokenVersion: 4,
      remember: null,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getCurrentUser rejects malformed session responses instead of treating them as empty or authenticated", async () => {
  const { auth, ApiError } = services();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => json({ authenticated: true, user: { id: "PH-0012" } });
  try {
    await assert.rejects(auth.getCurrentUser(), (error) => error instanceof ApiError && error.code === "invalid_response");
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("getCurrentUser rejects an incomplete backend profile instead of fabricating zero-valued staff data", async () => {
  const { auth, ApiError } = services();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => url === `${API_BASE}/auth/session`
    ? json({ authenticated: true, user: { id: PROFILE.id } })
    : json({ staff: { id: PROFILE.id, displayName: "Bea Example" } });
  try {
    await assert.rejects(auth.getCurrentUser(), (error) => error instanceof ApiError && error.code === "invalid_response");
  } finally {
    globalThis.fetch = originalFetch;
  }
});
