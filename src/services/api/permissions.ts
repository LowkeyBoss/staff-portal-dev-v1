import { APP_CONFIG } from "@/config/app.config";
import type { PermissionGroup } from "@/config/permissions.catalog";
import type { Permission } from "@/lib/permissions";
import type { PermissionOverride, Role } from "@/lib/types";
import type { ApiUser } from "./auth";
import type { PermissionsService } from "../types";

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
export class ApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); this.name = "ApiError"; }
}
export async function governanceRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${APP_CONFIG.api.baseUrl}${path}`, { ...init, credentials: "same-origin", cache: "no-store", headers: { "Content-Type": "application/json", ...init?.headers } });
  const data = await response.json();
  if (!response.ok) throw new ApiError(response.status, data.error ?? "Request failed.", data.code);
  return data as T;
}
let revision: string | null = null;
async function overrides(init?: RequestInit) {
  const data = await governanceRequest<{ overrides: PermissionOverride[]; revision: string }>("/permissions", init);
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
  return governanceRequest<PermissionSnapshot>("/permissions/effective", { signal });
}
export function loadPermissionTargets() {
  return governanceRequest<{ accounts: { id: string; modId: string; displayName: string; role: Role }[] }>("/permissions/targets").then((data) => data.accounts);
}
