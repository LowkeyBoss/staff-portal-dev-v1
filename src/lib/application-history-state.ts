import type { ApplicationProfileHistoryItem } from "./applications";

export type ApplicationHistoryViewState =
  | { kind: "pending" }
  | { kind: "records"; items: ApplicationProfileHistoryItem[] }
  | { kind: "empty" }
  | { kind: "privacy-denied" }
  | { kind: "permission-denied" }
  | { kind: "impersonation-blocked" }
  | { kind: "error"; message: string };

/**
 * Explicit presentation state for the profile history request. In particular,
 * pending is never interpreted as empty, and failed refreshes never leave
 * potentially stale response data visible while access cannot be confirmed.
 */
export function classifyApplicationHistory(input: {
  data: ApplicationProfileHistoryItem[] | null;
  loading: boolean;
  error: string | null;
  errorCode?: string | null;
  errorStatus?: number | null;
}): ApplicationHistoryViewState {
  if (input.errorCode === "privacy_restricted") return { kind: "privacy-denied" };
  if (input.errorCode === "impersonation_read_only") return { kind: "impersonation-blocked" };
  if (
    input.errorCode === "forbidden" ||
    input.errorCode === "permission_denied" ||
    input.errorStatus === 401 ||
    input.errorStatus === 403
  ) return { kind: "permission-denied" };
  if (input.error) return { kind: "error", message: input.error };
  if (input.loading) return { kind: "pending" };
  if (input.data !== null) return input.data.length ? { kind: "records", items: input.data } : { kind: "empty" };
  return { kind: "error", message: "Application history could not be loaded. Try again." };
}
