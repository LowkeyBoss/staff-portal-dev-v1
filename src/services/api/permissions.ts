import type { PermissionGroup } from "@/config/permissions.catalog";
import type { Permission } from "@/lib/permissions";
import type { PermissionOverride, Role } from "@/lib/types";
import type { ApiUser } from "./auth";
import type { PermissionsService } from "../types";
import { apiRequest, ApiError, requireApiEntityArray, requireApiObject } from "./client";
import { AuthError } from "@/lib/auth-error";

export { ApiError };
export const governanceRequest = apiRequest;

export interface PermissionSnapshot {
  user: ApiUser;
  impersonating: ApiUser | null;
  impersonationMode: "read_only" | "master" | null;
  impersonationId: string | null;
  invalidImpersonation: boolean;
  permissions: Permission[];
  revision: string;
  catalog: PermissionGroup[];
}

let revision: string | null = null;
async function overrides(init?: RequestInit): Promise<PermissionOverride[]> {
  const payload = await apiRequest<unknown>("/permissions", init);
  const data = requireApiObject(payload, "Permissions service");
  if (typeof data.revision !== "string" || !data.revision.trim()) {
    throw new ApiError(502, "The permissions service did not return a revision token.", "invalid_response");
  }
  const values = requireApiEntityArray<PermissionOverride>(data, "overrides", "Permissions service");
  revision = data.revision;
  return values;
}
async function mutate(method: string, body: unknown) {
  if (!revision) await overrides();
  return overrides({ method, headers: { "If-Match": revision! }, body: JSON.stringify(body) });
}

export const apiPermissionsService: PermissionsService = {
  list: () => overrides(),
  setOverride: (input) => mutate("PUT", input),
  removeOverride: (id) => mutate("DELETE", { id }),
  reset: () => mutate("DELETE", { reset: true, confirm: "reset-permissions" }),
};

function parsePermissionSnapshot(payload: unknown): PermissionSnapshot {
  const data = requireApiObject(payload, "Effective-permissions service");
  if (!data.user || typeof data.user !== "object" || Array.isArray(data.user)
    || !(data.impersonating === null || (typeof data.impersonating === "object" && !Array.isArray(data.impersonating)))
    || !(data.impersonationMode === null || data.impersonationMode === "read_only" || data.impersonationMode === "master")
    || !(data.impersonationId === null || typeof data.impersonationId === "string")
    || typeof data.invalidImpersonation !== "boolean"
    || !Array.isArray(data.permissions) || data.permissions.some((p) => typeof p !== "string")
    || typeof data.revision !== "string"
    || !Array.isArray(data.catalog)) {
    throw new ApiError(502, "The effective-permissions service returned an unexpected response.", "invalid_response");
  }
  return data as unknown as PermissionSnapshot;
}

/**
 * True only for a backend's clear "not allowed" answer for THIS session: HTTP 401/403, a
 * password-change restriction, or a disabled/terminated account. Anything else (transport
 * failure, timeout, 5xx, an unreadable envelope, an aborted poll) is indistinguishable from a
 * blip and must not hide the portal.
 */
export function isDefinitiveAccessFailure(error: unknown): boolean {
  if (error instanceof AuthError) {
    return error.code === "account_disabled" || error.code === "account_terminated" || error.code === "password_change_required";
  }
  if (error instanceof ApiError) {
    if (error.code === "password_change_required") return true;
    return error.status === 401 || error.status === 403;
  }
  return false;
}

export async function loadPermissionSnapshot(signal?: AbortSignal): Promise<PermissionSnapshot> {
  return parsePermissionSnapshot(await apiRequest<unknown>("/permissions/effective", { signal }));
}

export async function loadPermissionTargets(): Promise<{ id: string; modId: string; displayName: string; role: Role }[]> {
  const payload = requireApiObject(await apiRequest<unknown>("/permissions/targets"), "Permission-target service");
  if (!Array.isArray(payload.accounts) || payload.accounts.some((account) =>
    typeof account !== "object" || account === null || Array.isArray(account)
    || typeof (account as Record<string, unknown>).id !== "string"
    || typeof (account as Record<string, unknown>).modId !== "string"
    || typeof (account as Record<string, unknown>).displayName !== "string"
    || typeof (account as Record<string, unknown>).role !== "string")) {
    throw new ApiError(502, "The permission-target service returned an unexpected response.", "invalid_response");
  }
  return payload.accounts as { id: string; modId: string; displayName: string; role: Role }[];
}
