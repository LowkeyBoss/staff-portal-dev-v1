import { ApiError } from "./api/client";

/** Never substitute browser-local sample records for real production data. */
export function unavailableService<T extends object>(name: string, detail?: string): T {
  const reason = detail ?? "The external backend route and response contract have not been verified.";
  return new Proxy({} as T, {
    get(_target, property) {
      if (property === "then") return undefined;
      if (property === "isConfigured") return () => false;
      return async () => { throw new ApiError(501, `${name} is not yet available in production. ${reason}`, "not_implemented"); };
    },
  });
}
