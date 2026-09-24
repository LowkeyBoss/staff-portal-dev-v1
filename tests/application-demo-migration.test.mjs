import test from "node:test";
import assert from "node:assert/strict";
import { loader } from "./helpers/load-ts.mjs";

function makeStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key),
    clear: () => values.clear(),
  };
}

test("application-fixture migration preserves manual work and explicit opt-outs while adding synthetic histories", () => {
  globalThis.window = { localStorage: makeStorage(), sessionStorage: makeStorage() };
  const seedLoad = loader();
  const seedStore = seedLoad("src/services/mock/store.ts");
  const { APP_CONFIG } = seedLoad("src/config/app.config.ts");
  seedStore.resetState();
  const prior = structuredClone(seedStore.getState());
  prior.applicationSeedVersion = 1;
  prior.applicationForms = [
    { id: "DEMO-APP-FORM-02", createdBy: "DEMO-SYSTEM" },
    { id: "STAFF-CUSTOM-FORM", createdBy: "PH-0001" },
  ];
  prior.applicationSubmissions = [
    { id: "DEMO-APP-SUB-001" },
    { id: "STAFF-CUSTOM-SUBMISSION" },
  ];
  prior.applicationStatusHistory = [
    { id: "DEMO-APP-EVENT-01" },
    { id: "STAFF-CUSTOM-EVENT" },
  ];
  prior.applications.activeFormId = "DEMO-APP-FORM-02";
  prior.applicationPrivacy = { "PH-0009": false };
  window.localStorage.setItem(APP_CONFIG.storage.mockStore, JSON.stringify(prior));

  const migratedStore = loader()("src/services/mock/store.ts");
  const migrated = migratedStore.getState();
  assert.equal(migrated.applicationSeedVersion, 3);
  assert.deepEqual(migrated.applicationForms.filter((form) => form.createdBy === "DEMO-SYSTEM").map((form) => form.id), [
    "DEMO-APP-SEED-FORM-OPS-14", "DEMO-APP-SEED-FORM-EVENTS-12", "DEMO-APP-SEED-FORM-KNOWLEDGE-20", "DEMO-APP-SEED-FORM-QA-09",
  ]);
  assert.ok(migrated.applicationForms.some((form) => form.id === "STAFF-CUSTOM-FORM"));
  assert.ok(!migrated.applicationForms.some((form) => form.id === "DEMO-APP-FORM-02"));
  assert.ok(migrated.applicationSubmissions.some((submission) => submission.id === "STAFF-CUSTOM-SUBMISSION"));
  assert.ok(!migrated.applicationSubmissions.some((submission) => submission.id === "DEMO-APP-SUB-001"));
  assert.ok(migrated.applicationStatusHistory.some((event) => event.id === "STAFF-CUSTOM-EVENT"));
  assert.equal(migrated.applications.activeFormId, "DEMO-APP-SEED-FORM-OPS-14");
  assert.equal(migrated.applicationPrivacy["PH-0009"], false, "an explicit prior opt-out is never overwritten");
  assert.equal(migrated.applicationPrivacy["PH-0011"], true, "seeded synthetic linked profiles default to opt-in only where the migration has no prior choice");
});
