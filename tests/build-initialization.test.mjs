import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import ts from "typescript";

function transpile(relativePath) {
  return ts.transpileModule(readFileSync(new URL(relativePath, import.meta.url), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

const dbCode = transpile("../src/db/index.ts");
const drizzleConfigCode = transpile("../drizzle.config.ts");
const poolKey = "__arenaNextJsPostgresqlPool";

// Unit doubles only: never import a live driver, read local secrets, or connect.
// Production builds use the actual pg/Drizzle modules and bundled font files.
function loadDb(env = {}, sharedGlobal = {}) {
  const exports = {};
  const calls = { pools: 0, adapters: 0, connections: 0 };
  const context = {
    exports,
    globalThis: sharedGlobal,
    process: { env: { NODE_ENV: "production", ...env } },
    require(id) {
      if (id === "server-only") return {};
      if (id === "pg") {
        return {
          Pool: class {
            constructor(options) {
              calls.pools += 1;
              this.options = options;
            }
            connect() {
              calls.connections += 1;
              throw new Error("This test must not connect to PostgreSQL");
            }
          },
        };
      }
      if (id === "drizzle-orm/node-postgres") {
        return {
          drizzle(pool) {
            calls.adapters += 1;
            return { $client: pool };
          },
        };
      }
      throw new Error(`Unexpected dependency: ${id}`);
    },
  };
  vm.runInNewContext(dbCode, context, { filename: "src/db/index.ts" });
  return { getDb: exports.getDb, calls, env: context.process.env };
}

for (const environment of ["demo", "production"]) {
  test(`${environment}: importing the DB module requires no URL or connections`, () => {
    const loaded = loadDb({ NEXT_PUBLIC_APP_ENV: environment });
    assert.equal(typeof loaded.getDb, "function");
    assert.deepEqual(loaded.calls, { pools: 0, adapters: 0, connections: 0 });
  });

  test(`${environment}: actual DB access fails closed without DATABASE_URL`, () => {
    const loaded = loadDb({ NEXT_PUBLIC_APP_ENV: environment });
    assert.throws(() => loaded.getDb(), /DATABASE_URL is required/);
    assert.deepEqual(loaded.calls, { pools: 0, adapters: 0, connections: 0 });
  });
}

test("the first access initializes once; later accesses reuse the same adapter/pool", () => {
  const sharedGlobal = {};
  const url = "postgresql://database.invalid/unit-test-only";
  const loaded = loadDb({ DATABASE_URL: url }, sharedGlobal);
  assert.equal(loaded.calls.pools, 0);
  const first = loaded.getDb();
  assert.equal(loaded.getDb(), first);
  assert.equal(first.$client.options.connectionString, url);
  assert.deepEqual(loaded.calls, { pools: 1, adapters: 1, connections: 0 });
  assert.equal(sharedGlobal[poolKey], undefined, "production uses the module cache");
});

test("failed configuration validation is not cached as a mock or broken adapter", () => {
  const loaded = loadDb();
  assert.throws(() => loaded.getDb(), /DATABASE_URL is required/);
  loaded.env.DATABASE_URL = "postgresql://database.invalid/unit-test-only";
  assert.ok(loaded.getDb());
  assert.deepEqual(loaded.calls, { pools: 1, adapters: 1, connections: 0 });
});

test("development reloads reuse the existing global pool", () => {
  const sharedGlobal = {};
  const env = { NODE_ENV: "development", DATABASE_URL: "postgresql://database.invalid/unit-test-only" };
  const first = loadDb(env, sharedGlobal).getDb();
  const reloaded = loadDb(env, sharedGlobal);
  assert.equal(reloaded.getDb().$client, first.$client);
  assert.deepEqual(reloaded.calls, { pools: 0, adapters: 1, connections: 0 });
});

function loadDrizzleConfig(env) {
  const exports = {};
  vm.runInNewContext(drizzleConfigCode, {
    exports,
    process: { env },
    require(id) {
      // Do not read .env files or run any Drizzle command during these tests.
      if (id === "dotenv") return { config() {} };
      if (id === "drizzle-kit") return { defineConfig: (config) => config };
      throw new Error(`Unexpected dependency: ${id}`);
    },
  }, { filename: "drizzle.config.ts" });
  return exports.default;
}

test("Drizzle tooling rejects missing configuration instead of using localhost", () => {
  assert.throws(() => loadDrizzleConfig({}), /DATABASE_URL is required for Drizzle tooling/);
});

test("Drizzle tooling uses the explicitly configured database URL", () => {
  const url = "postgresql://database.invalid/unit-test-only";
  const config = loadDrizzleConfig({ DATABASE_URL: url });
  assert.equal(config.dialect, "postgresql");
  assert.equal(config.schema, "./src/db/schema.ts");
  assert.equal(config.dbCredentials.url, url);
});

for (const font of ["Inter", "Sora"]) {
  test(`${font}: a real WOFF2 asset and complete OFL license are bundled`, () => {
    const data = readFileSync(new URL(`../src/assets/fonts/${font}-Variable.woff2`, import.meta.url));
    assert.equal(data.subarray(0, 4).toString("ascii"), "wOF2");
    assert.equal(data.readUInt32BE(8), data.length, "WOFF2 declared length matches the asset");
    const license = readFileSync(new URL(`../src/assets/fonts/${font}-OFL.txt`, import.meta.url), "utf8");
    assert.match(license, /SIL OPEN FONT LICENSE Version 1\.1/);
    assert.match(license, /DISCLAIMER/);
  });
}
