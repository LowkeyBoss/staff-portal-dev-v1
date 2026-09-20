/** Never substitute browser-local sample records for real production data.
 * These methods become real API adapters in subsequent approved Phase 4 slices. */
export function unavailableService<T extends object>(name: string): T {
  return new Proxy({} as T, {
    get(_target, property) {
      if (property === "then") return undefined;
      if (property === "isConfigured") return () => false;
      return async () => { throw new Error(`${name} is not yet available in production. This workflow is awaiting its Phase 4 persistence integration.`); };
    },
  });
}
