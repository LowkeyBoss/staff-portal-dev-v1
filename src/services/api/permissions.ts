import type { PermissionGroup } from "@/config/permissions.catalog";
import type { Permission } from "@/lib/permissions";
import type { PermissionOverride, Role } from "@/lib/types";
import type { ApiUser } from "./auth";
import type { PermissionsService } from "../types";
import { apiRequest, ApiError } from "./client";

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
async function overrides(init?: RequestInit) {
  const data = await apiRequest<{ overrides: PermissionOverride[]; revision: string }>("/permissions", init);
  revision = data.revision;
  return data.overrides;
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

export function loadPermissionSnapshot(signal?: AbortSignal) {
  return apiRequest<PermissionSnapshot>("/permissions/effective", { signal });
}
export function loadPermissionTargets() {
  return apiRequest<{ accounts: { id: string; modId: string; displayName: string; role: Role }[] }>("/permissions/targets").then((data) => data.accounts);
}
