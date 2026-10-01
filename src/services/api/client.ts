import { APP_CONFIG, IS_PRODUCTION } from "@/config/app.config";

/**
 * State-changing methods. The live backend enforces a same-origin/CSRF policy on
 * these: a request whose `Origin` is not allowlisted is rejected with
 * `403 {"code":"forbidden"}` *before* routing, and the allowlisted
 * `X-CSRF-Token` header must carry the value of the backend-issued `ph_csrf`
 * cookie (a JS-readable, `Secure`, `SameSite=None` double-submit cookie).
 * Verified against https://pride-portal-backend-v1-eta.vercel.app on 2026-10-01.
 */
const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface ApiErrorPayload {
  code?: string;
  error?: string;
  message?: string;
  reason?: string | null;
  since?: string | null;
}

/** A normalized HTTP, transport, timeout, or configuration failure. */
export class ApiError extends Error {
  readonly name = "ApiError";

  constructor(
    readonly status: number,
    message: string,
    readonly code = "request_failed",
    readonly retryAfterSeconds: number | null = null,
    options?: ErrorOptions,
    readonly reason: string | null = null,
    readonly since: string | null = null,
  ) {
    super(message, options);
  }
}

const STATUS_MESSAGES: Readonly<Record<number, string>> = {
  400: "The request was not accepted. Check the entered information and try again.",
  401: "Your session is no longer valid. Sign in again to continue.",
  403: "You do not have permission to do that.",
  404: "The requested item could not be found.",
  409: "This change conflicts with newer data. Refresh and try again.",
  422: "Some information needs attention. Review the form and try again.",
  429: "Too many requests. Wait a moment before trying again.",
  500: "The service encountered an error. Please try again later.",
  502: "The service is temporarily unavailable. Please try again later.",
  503: "The service is temporarily unavailable. Please try again later.",
  504: "The service took too long to respond. Please try again.",
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalidApiResponse(service: string): ApiError {
  return new ApiError(502, `${service} returned an unexpected response. Refresh and try again.`, "invalid_response");
}

/** Runtime envelope checks for candidate adapters. These validate the frontend's
 * expected envelope and fail closed; they do not establish the external API contract. */
export function requireApiArray<T>(payload: unknown, key: string, service: string): T[] {
  if (!isRecord(payload) || !Array.isArray(payload[key])) throw invalidApiResponse(service);
  return payload[key] as T[];
}

export function requireApiEntity<T>(payload: unknown, key: string, service: string): T {
  if (!isRecord(payload) || !isRecord(payload[key]) || typeof payload[key].id !== "string" || !payload[key].id.trim()) {
    throw invalidApiResponse(service);
  }
  return payload[key] as T;
}

export function requireApiNullableEntity<T>(payload: unknown, key: string, service: string): T | null {
  if (!isRecord(payload)) throw invalidApiResponse(service);
  if (payload[key] === null) return null;
  const value = payload[key];
  if (!isRecord(value) || typeof value.id !== "string" || !value.id.trim()) throw invalidApiResponse(service);
  return value as T;
}

export function requireApiEntityArray<T>(payload: unknown, key: string, service: string): T[] {
  const values = requireApiArray<unknown>(payload, key, service);
  if (values.some((value) => !isRecord(value) || typeof value.id !== "string" || !value.id.trim())) {
    throw invalidApiResponse(service);
  }
  return values as T[];
}

export function requireApiStringArray(payload: unknown, key: string, service: string): string[] {
  const values = requireApiArray<unknown>(payload, key, service);
  if (values.some((value) => typeof value !== "string")) throw invalidApiResponse(service);
  return values as string[];
}

export function requireApiObject(payload: unknown, service: string): Record<string, unknown> {
  if (!isRecord(payload)) throw invalidApiResponse(service);
  return payload;
}

export function requireApiObjectField(payload: unknown, key: string, service: string): Record<string, unknown> {
  if (!isRecord(payload) || !isRecord(payload[key])) throw invalidApiResponse(service);
  return payload[key];
}

export function requireApiNullableObjectField(payload: unknown, key: string, service: string): Record<string, unknown> | null {
  if (!isRecord(payload) || !(payload[key] === null || isRecord(payload[key]))) throw invalidApiResponse(service);
  return payload[key] as Record<string, unknown> | null;
}

function safeBackendMessage(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const message = value.trim();
  if (!message || message.length > 240) return null;
  // Never relay a stack trace, driver error, filesystem path or raw infrastructure detail.
  if (/\b(stack trace|traceback|node_modules|mongodb|postgres|sqlstate|at\s+\S+\s*\(|internal server error)\b/i.test(message)) return null;
  return message;
}

function defaultMessage(status: number, code: string): string {
  if (code === "not_implemented") return "This feature is not enabled by the production service yet.";
  if (code === "network_error") return "Could not reach the Pride Haven service. Check your connection and try again.";
  if (code === "timeout") return "The Pride Haven service took too long to respond. Please try again.";
  if (code === "api_not_configured") return "The production API URL is not configured. Contact the portal administrator.";
  if (code === "invalid_response") return "The service returned an unexpected response. Please try again later.";
  if (code === "invalid_credentials") return "Incorrect username or password.";
  if (code === "unauthorized") return STATUS_MESSAGES[401]!;
  if (code === "forbidden") return STATUS_MESSAGES[403]!;
  return STATUS_MESSAGES[status] ?? "The request could not be completed. Please try again.";
}

function errorFromResponse(status: number, payload: unknown, retryAfter: string | null): ApiError {
  const body = isRecord(payload) ? payload : {};
  const code = typeof body.code === "string" && body.code.length <= 80 ? body.code : "request_failed";
  const backendMessage = safeBackendMessage(body.error) ?? safeBackendMessage(body.message);
  const message = status >= 500 ? defaultMessage(status, code) : backendMessage ?? defaultMessage(status, code);
  const parsedRetry = retryAfter ? Number(retryAfter) : Number.NaN;
  return new ApiError(
    status,
    message,
    code,
    Number.isFinite(parsedRetry) && parsedRetry > 0 ? parsedRetry : null,
    undefined,
    safeBackendMessage(body.reason),
    typeof body.since === "string" && body.since.length <= 80 ? body.since : null,
  );
}

async function readResponse(response: Response): Promise<unknown> {
  if (response.status === 204) return undefined;
  const text = await response.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return response.ok ? text : { error: text };
  }
}

/**
 * Reads the backend's CSRF cookie. The cookie is deliberately readable by this
 * origin (it is not HttpOnly) so the double-submit value can be echoed in the
 * `X-CSRF-Token` header; the session cookie itself is never read.
 */
export function readCsrfToken(): string | null {
  if (typeof document === "undefined") return null;
  const name = APP_CONFIG.auth.csrfCookieName;
  const pattern = new RegExp(`(?:^|;\\s*)${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}=([^;]*)`);
  const match = pattern.exec(document.cookie);
  if (!match?.[1]) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function notifySessionExpired(path: string, status: number): void {
  if (status !== 401 || typeof window === "undefined") return;
  if (/\/auth\/(?:login|discord)(?:\/|\?|$)/.test(path) || /\/auth\/session(?:\/|\?|$)/.test(path)) return;
  window.dispatchEvent(new CustomEvent("ph:session-expired"));
}

function requestSignal(parent: AbortSignal | null | undefined, timeoutMs: number): { signal: AbortSignal; cleanup(): void } {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(new Error("API request timed out")), timeoutMs);
  const forwardAbort = () => controller.abort(parent?.reason);
  if (parent?.aborted) forwardAbort();
  else parent?.addEventListener("abort", forwardAbort, { once: true });
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timeout);
      parent?.removeEventListener("abort", forwardAbort);
    },
  };
}

function requestUrl(path: string): string {
  const base = APP_CONFIG.api.baseUrl;
  if (!base) throw new ApiError(0, defaultMessage(0, "api_not_configured"), "api_not_configured");
  if (!path.startsWith("/") || path.startsWith("//") || /^[a-z][a-z\d+.-]*:/i.test(path)) {
    throw new ApiError(0, "Invalid API request path.", "invalid_request");
  }
  return `${base}${path}`;
}

/**
 * One browser-facing API transport. It includes browser credentials (the
 * candidate integration expects a backend-owned HttpOnly cookie), never reads
 * or writes an auth token in Web Storage, disables caching, normalizes failures,
 * and applies a bounded timeout. Cross-origin cookies require credentialed CORS;
 * neither cookie nor CORS behavior has been live-verified.
 */
export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  let url: string;
  try {
    url = requestUrl(path);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError(0, defaultMessage(0, "api_not_configured"), "api_not_configured", null, { cause: error });
  }

  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  if (init.body !== undefined && !(init.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const method = (init.method ?? "GET").toUpperCase();
  if (MUTATING_METHODS.has(method)) {
    // Both headers are on the backend's allowlist; the CSRF cookie value is the
    // double-submit proof the backend validates for cookie-authenticated writes.
    headers.set("X-Requested-With", "XMLHttpRequest");
    if (!headers.has(APP_CONFIG.auth.csrfHeaderName)) {
      const csrf = readCsrfToken();
      if (csrf) headers.set(APP_CONFIG.auth.csrfHeaderName, csrf);
    }
  }

  const timeout = requestSignal(init.signal, APP_CONFIG.api.timeoutMs);
  try {
    const response = await fetch(url, {
      ...init,
      headers,
      credentials: "include",
      cache: "no-store",
      signal: timeout.signal,
    });
    const payload = await readResponse(response);
    if (!response.ok) {
      const error = errorFromResponse(response.status, payload, response.headers.get("Retry-After"));
      notifySessionExpired(path, error.status);
      if (!IS_PRODUCTION) console.error("[api] request failed", { path, status: error.status, code: error.code });
      throw error;
    }
    // Some APIs signal a failed operation in a 2xx body. Never let adapters
    // interpret `{ ok: false }` as a successful mutation.
    if (isRecord(payload) && payload.ok === false) {
      throw errorFromResponse(409, payload, response.headers.get("Retry-After"));
    }
    return payload as T;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (init.signal?.aborted) throw error;
    const timedOut = timeout.signal.aborted;
    const code = timedOut ? "timeout" : "network_error";
    const normalized = new ApiError(0, defaultMessage(0, code), code, null, { cause: error });
    if (!IS_PRODUCTION) console.error("[api] transport failed", { path, code, cause: error });
    throw normalized;
  } finally {
    timeout.cleanup();
  }
}

/** For callers that need to distinguish backend-declared feature gaps. */
export function isApiError(value: unknown): value is ApiError {
  return value instanceof ApiError;
}

/** A 2xx status is not enough for mutation operations that promise `{ ok: true }`. */
export async function apiRequestOk(path: string, init: RequestInit = {}): Promise<void> {
  const payload = await apiRequest<unknown>(path, init);
  if (!isRecord(payload) || payload.ok !== true) {
    throw new ApiError(502, "The backend did not confirm this change. Refresh before continuing.", "invalid_response");
  }
}
