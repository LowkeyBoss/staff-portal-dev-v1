import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

/**
 * The backend stores calendar days as MM-DD-YYYY strings (see
 * pride-portal-backend-v1 `src/lib/dates.ts`, DEFAULT_DATE_FORMAT). The frontend
 * speaks ISO YYYY-MM-DD internally. These tests lock the adapter-level
 * conversion in BOTH directions — a regression here once made every cadence
 * edit a 400 and every "due" comparison lexicographically wrong.
 */

const API_BASE = "https://api.example.test/api";

function client({ cookies = "ph_session=opaque; ph_csrf=token-123" } = {}) {
  const load = loader({
    env: { NODE_ENV: "production" },
    stubs: {
      "@/config/app.config": {
        APP_CONFIG: {
          api: { baseUrl: API_BASE, timeoutMs: 60_000 },
          auth: { csrfCookieName: "ph_csrf", csrfHeaderName: "X-CSRF-Token", sessionCookieName: "ph_session" },
          storage: { session: "session", impersonation: "impersonation", demoRole: "demo-role" },
        },
        IS_PRODUCTION: true,
      },
    },
  });
  const previous = globalThis.document;
  globalThis.document = { get cookie() { return cookies; } };
  return {
    teams: load("src/services/api/teams.ts"),
    restore: () => { if (previous === undefined) delete globalThis.document; else globalThis.document = previous; },
  };
}

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const scheduleRow = {
  id: "esch_1",
  staffId: "staff-1",
  cadenceDays: 90,
  nextDueAt: "01-15-2027", // backend wire format: MM-DD-YYYY
  lastCompletedAt: null,
  assigneeId: null,
  createdAt: "2026-10-01T00:00:00.000Z",
  updatedAt: "2026-10-01T00:00:00.000Z",
};

test("listSchedules normalizes the backend's MM-DD-YYYY days to ISO", async () => {
  const { teams, restore } = client();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => json({ items: [scheduleRow], nextCursor: null });
  try {
    const out = await teams.apiTeamService.listSchedules();
    assert.equal(out.length, 1);
    assert.equal(out[0].nextDueAt, "2027-01-15");
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test("upsertSchedule sends nextDueAt in the backend's MM-DD-YYYY wire format", async () => {
  const { teams, restore } = client();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return json(scheduleRow, 201);
  };
  try {
    const out = await teams.apiTeamService.upsertSchedule({ staffId: "staff-1", cadenceDays: 60, nextDueAt: "2027-01-15" }, "actor");
    assert.equal(out.nextDueAt, "2027-01-15", "returned value is normalized back to ISO");
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.nextDueAt, "01-15-2027", "the backend only accepts MM-DD-YYYY calendar days");
    assert.equal(body.cadenceDays, 60);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test("updateSchedule converts the ISO date from <input type=date> to MM-DD-YYYY", async () => {
  const { teams, restore } = client();
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return json({ ...scheduleRow, cadenceDays: 30, nextDueAt: "12-31-2026" });
  };
  try {
    const out = await teams.apiTeamService.updateSchedule("esch_1", { cadenceDays: 30, nextDueAt: "2026-12-31" }, "actor");
    assert.equal(out.nextDueAt, "2026-12-31");
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.nextDueAt, "12-31-2026");
    assert.equal(body.id, "esch_1");
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});

test("a malformed nextDueAt on the wire fails closed with a 502, not a silent bad compare", async () => {
  const { teams, restore } = client();
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => json({ items: [{ ...scheduleRow, nextDueAt: "15.01.2027" }], nextCursor: null });
  try {
    await assert.rejects(teams.apiTeamService.listSchedules(), (error) => error?.status === 502);
  } finally {
    globalThis.fetch = originalFetch;
    restore();
  }
});
