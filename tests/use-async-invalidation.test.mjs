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

function hookRuntime() {
  const slots = [];
  let cursor = 0;
  let effects = [];
  const react = {
    useState(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = typeof initial === "function" ? initial() : initial;
      return [slots[index], (next) => {
        slots[index] = typeof next === "function" ? next(slots[index]) : next;
      }];
    },
    useRef(initial) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = { current: initial };
      return slots[index];
    },
    useCallback(callback) {
      const index = cursor++;
      if (!(index in slots)) slots[index] = callback;
      return slots[index];
    },
    useEffect(callback) {
      cursor++;
      effects.push(callback);
    },
  };
  return {
    react,
    render(renderHook) {
      cursor = 0;
      effects = [];
      const result = renderHook();
      return { result, effects: [...effects] };
    },
  };
}

const settleMicrotasks = async () => {
  await Promise.resolve();
  await Promise.resolve();
  await new Promise((resolve) => setImmediate(resolve));
};

test("audited demo profile read settles after its own commit invalidates the shared async cache", async () => {
  globalThis.window = { localStorage: makeStorage(), sessionStorage: makeStorage() };
  const serviceLoad = loader();
  const store = serviceLoad("src/services/mock/store.ts");
  const { mockApplicationsService } = serviceLoad("src/services/mock/applications.ts");
  store.resetState();

  const runtime = hookRuntime();
  const asyncLoad = loader({ stubs: { react: runtime.react } });
  const { useAsync, invalidateAsyncCache } = asyncLoad("src/hooks/use-async.ts");
  let invalidations = 0;
  const unsubscribe = store.subscribe(() => {
    invalidations++;
    invalidateAsyncCache();
  });

  try {
    const getHistory = () => mockApplicationsService.getProfileHistory("PH-0009");
    let rendered = runtime.render(() => useAsync(getHistory, ["PH-0009"]));
    assert.equal(rendered.result.loading, true);
    assert.equal(rendered.result.data, null);
    rendered.effects.forEach((effect) => effect());

    // The mock service delay is 50–140 ms. Its audited read commits during this
    // request, exactly as AppProviders' store subscriber invalidates the cache.
    await new Promise((resolve) => setTimeout(resolve, 180));
    rendered = runtime.render(() => useAsync(getHistory, ["PH-0009"]));

    assert.ok(invalidations >= 1, "the profile-history audit must invalidate the global cache");
    assert.equal(rendered.result.loading, false, "cache invalidation must not strand the request in pending state");
    assert.equal(rendered.result.error, null);
    assert.ok(Array.isArray(rendered.result.data) && rendered.result.data.length > 0);
    assert.ok(rendered.result.data.every((item) => item.isDemo));
  } finally {
    unsubscribe();
  }
});

test("useAsync distinguishes pending, error, retry, and success without manufacturing empty data", async () => {
  const runtime = hookRuntime();
  const load = loader({ stubs: { react: runtime.react } });
  const { useAsync, invalidateAsyncCache } = load("src/hooks/use-async.ts");
  let calls = 0;
  const request = () => {
    calls++;
    if (calls === 1) {
      invalidateAsyncCache();
      return Promise.reject(Object.assign(new Error("History is private."), { code: "privacy_restricted", status: 403 }));
    }
    return Promise.resolve([{ submissionId: "DEMO-APP-TEST", isDemo: true }]);
  };

  let rendered = runtime.render(() => useAsync(request));
  assert.equal(rendered.result.loading, true);
  assert.equal(rendered.result.data, null);
  rendered.effects.forEach((effect) => effect());
  await settleMicrotasks();

  rendered = runtime.render(() => useAsync(request));
  assert.equal(rendered.result.loading, false);
  assert.equal(rendered.result.data, null);
  assert.equal(rendered.result.error, "History is private.");
  assert.equal(rendered.result.errorCode, "privacy_restricted");
  assert.equal(rendered.result.errorStatus, 403);

  rendered.result.reload();
  rendered = runtime.render(() => useAsync(request));
  rendered.effects.forEach((effect) => effect());
  const retryPending = runtime.render(() => useAsync(request));
  assert.equal(retryPending.result.loading, true);
  await settleMicrotasks();
  rendered = runtime.render(() => useAsync(request));
  assert.equal(rendered.result.loading, false);
  assert.equal(rendered.result.error, null);
  assert.deepEqual(rendered.result.data, [{ submissionId: "DEMO-APP-TEST", isDemo: true }]);
  assert.equal(calls, 2);
});
