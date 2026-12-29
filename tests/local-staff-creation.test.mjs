import assert from "node:assert/strict";
import test from "node:test";
import { loader } from "./helpers/load-ts.mjs";
import { DEFAULT_USER, renderPortalPage } from "./helpers/portal-harness.mjs";

const env = { NODE_ENV: "production", NEXT_PUBLIC_API_URL: "https://api.example.test" };
const load = loader({ env });
const { newStaffForm, prepareNewStaff, generateTemporaryPassword } = load("src/lib/new-staff.ts");
const allowed = ["junior_mod", "moderator", "senior_mod"];
const now = new Date("2024-02-29T23:59:59Z");
const form = () => ({ ...newStaffForm(now), username: " Test.Junior_Moderator ", displayName: "Test Junior Moderator", birthday: "02-29-2000" });
const prepare = (changes) => prepareNewStaff({ ...form(), ...changes }, allowed, now);

test("calendar dates keep their exact wire format; the separate birth year is derived from a full leap birthday", () => {
  const { input } = prepare({});
  assert.ok(input);
  assert.equal(input.username, "test.junior_moderator");
  assert.equal(input.birthday, "02-29-2000");
  assert.equal(input.staffSince, "02-29-2024");
  assert.equal(input.birthYear, 2000);
  assert.equal("discordId" in input || "discordUsername" in input || "email" in input, false);
  assert.equal(prepare({ birthYear: "2000" }).input.birthYear, 2000);
  assert.equal(prepare({ staffSince: "12-31-2023" }).input.staffSince, "12-31-2023");
  assert.equal(prepare({ birthday: "01-01-2000" }).input.birthday, "01-01-2000");
  assert.equal(newStaffForm(new Date("2025-01-01T00:00:00Z")).staffSince, "01-01-2025");
});

test("malformed, missing and non-calendar dates, unsafe ranks, invalid profiles and partial links are refused", () => {
  for (const [field, values] of Object.entries({
    birthday: ["02-29", "02-29-1900", "04-31-2000", "", "00-01", "04-31", "02-30", "2-29", "2024-02-29", "13-01", "01-00"],
    staffSince: ["", "2-29-2024", "2024-02-29", "02-29-2023", "03-01-2024", "04-31-2020", "13-12-2019"],
    birthYear: ["1900", "2023", "2025", "2.5", "2000x", "1896"],
    username: ["", "a", "x".repeat(41), "has spaces", "name@example.invalid"],
    displayName: [" ", "x".repeat(81)], role: ["admin", "owner"], pronouns: ["  "], timezone: ["not/a-zone"],
    tempPassword: ["", generateTemporaryPassword().slice(0, 9), generateTemporaryPassword().replace(/\d/g, "x")],
  })) {
    for (const value of values) {
      const result = prepare({ [field]: value });
      assert.ok(result.errors[field], field);
      assert.ok(result.input === null);
    }
  }
  assert.ok(prepare({ discordUsername: "unpaired" }).errors.discordId);
  assert.ok(prepare({ discordId: "100000000000000001" }).errors.discordUsername);
  assert.ok(prepare({ discordId: "not-an-id", discordUsername: "invalid" }).errors.discordId);
});

test("five independent generated credentials contain letters and numbers", () => {
  const values = Array.from({ length: 5 }, generateTemporaryPassword);
  assert.equal(new Set(values).size, values.length);
  assert.ok(values.every((v) => v.length === 24 && /\d/.test(v) && /[A-Za-z]/.test(v)));
});

test("creation sends dates unchanged for local and linked staff, never caches or requires a password echo", async (t) => {
  const api = load("src/services/api/staff.ts").apiStaffService;
  const previous = globalThis.fetch;
  t.after(() => { globalThis.fetch = previous; });
  for (const linked of [false, true]) {
    const { input } = prepare(linked ? { discordId: "100000000000000001", discordUsername: "verified" } : {});
    const paths = [];
    let sent;
    globalThis.fetch = async (url, init) => {
      paths.push(`${init.method} ${new URL(url).pathname}`);
      const { tempPassword, ...body } = JSON.parse(init.body);
      assert.ok(tempPassword === input.tempPassword);
      sent = body;
      return Response.json({ staff: "staff_test", modId: "PH-0005" }, { status: 201 });
    };
    const receipt = await api.add(input, "issuer");
    assert.deepEqual(receipt, { id: "staff_test", modId: "PH-0005" });
    assert.deepEqual(paths, ["POST /api/staff"]);
    assert.equal(sent.staffSince, "02-29-2024");
    assert.equal(sent.birthday, "02-29-2000");
    assert.equal("discordId" in sent, linked);
    assert.equal("discordUsername" in sent, linked);
    assert.equal("actorId" in sent, false);
  }
});

const management = "src/app/(portal)/dashboard/management/page.tsx";
const button = (text) => [...document.querySelectorAll("button")].find((b) => b.textContent.includes(text));
const options = (grants) => ({
  user: { ...DEFAULT_USER, role: "admin", effectivePermissions: grants },
  extraStubs: { "@/config/app.config": load("src/config/app.config.ts") },
  settleMs: 100, steps: 2,
});

test("management alone does not grant staff creation in production", async () => {
  const page = await renderPortalPage(management, options(["manage:staff"]));
  try { assert.ok(button("Add staff member").disabled); }
  finally { await page.cleanup(); }
});

test("the add modal holds the one-time password privately, confirms creation and discards it on close", async () => {
  const page = await renderPortalPage(management, options(["create:staff"]));
  const field = (id) => document.getElementById(id);
  let passwordSent = false;
  try {
    await page.click(() => button("Add staff member"));
    assert.ok(await page.waitFor(() => field("add-pw")));
    const temporary = field("add-pw").value;
    assert.equal(field("add-pw").type, "password");
    assert.ok(temporary.length >= 20);
    page.services.staffService.add = async (input) => {
      passwordSent = input.tempPassword === temporary && !("discordId" in input);
      return { id: "staff_test", modId: "PH-0005" };
    };
    await page.type(field("add-username"), "test.junior_moderator");
    await page.type(field("add-display"), "Test Junior Moderator");
    await page.type(field("add-bday"), "02-30");
    await page.click(() => button("Create account"));
    assert.equal(field("add-bday").getAttribute("aria-invalid"), "true");
    assert.equal(passwordSent, false);
    await page.type(field("add-bday"), "02-29-2000");
    await page.click(() => button("Create account"));
    assert.ok(passwordSent);
    assert.ok(field("issued-password").value === "");
    await page.click(() => button("Reveal"));
    assert.ok(field("issued-password").value === temporary);
    await page.click(() => button("Done"));
    assert.equal(field("issued-password"), null);
    await page.click(() => button("Add staff member"));
    assert.ok(field("add-pw").value !== temporary);
    assert.ok(!JSON.stringify([localStorage, sessionStorage]).includes(temporary));
  } finally { await page.cleanup(); }
});
