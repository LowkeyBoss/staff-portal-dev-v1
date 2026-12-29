import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissionOverrides } from "@/db/schema";
import { PERMISSION_KEYS, evaluatePermission, isRole, roleRank, type Permission } from "@/lib/permissions";
import type { PermissionOverride, Role } from "@/lib/types";
import { findAccountById, publicUser, readImpersonationContext, readTokenCookie, requirePasswordChanged, resolveSession, type AccountRow, type ImpersonationMode } from "./auth";

export class AccessError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfterSeconds?: number) { super(message); }
}
export interface Authorization {
  actor: AccountRow;
  subject: AccountRow;
  impersonating: boolean;
  impersonationMode: ImpersonationMode | null;
  impersonationId: string | null;
  impersonationStartedAt: number | null;
  invalidImpersonation: boolean;
  permissions: Permission[];
  revision: string;
  policyRevision: string;
  overrides: PermissionOverride[];
}

/** Fresh DB data per request; no process-wide permissions or token-carried roles. */
export async function authorizationFor(actor: AccountRow, cookie: string | null): Promise<Authorization> {
  if (!isRole(actor.rank) || actor.status !== "active") throw new AccessError(403, "forbidden", "Account access is unavailable.");
  const rows = await getDb().select().from(permissionOverrides);
  const overrides = rows.map((r) => ({ ...r, permissionGrantedAt: r.permissionGrantedAt?.toISOString() ?? null, updatedAt: r.updatedAt.toISOString() })) as PermissionOverride[];
  const identity = (a: AccountRow) => ({ id: a.id, role: a.rank as Role, status: a.status });
  const actorCan = (p: Permission) => evaluatePermission(identity(actor), p, overrides);

  const ctx = readImpersonationContext(cookie, actor.id);
  const targetId = ctx?.targetId ?? null;
  const target = targetId ? await findAccountById(targetId) : null;

  // Validate target and mode
  let validTarget = false;
  let mode: ImpersonationMode | null = null;
  let impersonationId: string | null = null;
  let impersonationStartedAt: number | null = null;

  if (ctx && target) {
    const isActive = target.status === "active" && isRole(target.rank) && isRole(actor.rank) && roleRank(target.rank as Role) < roleRank(actor.rank as Role);
    const hasNormal = actorCan("view:impersonation");
    const hasMaster = actorCan("view:master_impersonation");
    if (isActive) {
      if (ctx.mode === "master") {
        if (hasMaster) {
          validTarget = true;
          mode = "master";
        }
      } else {
        if (hasNormal) {
          validTarget = true;
          mode = "read_only";
        }
      }
    }
    if (validTarget) {
      impersonationId = ctx.impersonationId;
      impersonationStartedAt = ctx.iat;
    }
  }

  const invalidImpersonation = !!targetId && !validTarget;
  const subject = validTarget && target ? target : actor;

  let permissions: Permission[];
  if (invalidImpersonation) {
    permissions = [];
  } else if (!targetId) {
    // Normal session: actor's effective permissions
    permissions = PERMISSION_KEYS.filter((p) => actorCan(p));
  } else if (mode === "master") {
    // Master impersonation: full account access as target, including sensitive.
    // Permissions are target's effective permissions (not actor's), so you see exactly what target sees,
    // plus you can view sensitive data normally hidden in read-only mode.
    const subjectIdentity = identity(subject);
    permissions = PERMISSION_KEYS.filter((p) => evaluatePermission(subjectIdentity, p, overrides));
    // Master must always be able to view sensitive info for troubleshooting, even if target doesn't normally have it?
    // Requirement: "View everything normally hidden from standard impersonation."
    // So ensure sensitive permissions are included if actor holds them via master context, but for full account access
    // we include view:sensitive_info regardless? We include if subject would have it OR actor has master (which implies sensitive access).
    // Simplest: if actor has master, grant view:sensitive_info in this context even if subject wouldn't.
    if (!permissions.includes("view:sensitive_info" as Permission) && actorCan("view:sensitive_info")) {
      // Keep subject's set, but also allow sensitive if actor has it — master troubleshooting needs it.
      // Actually for true full access, we should include sensitive regardless of subject, because master is meant to see everything.
      // We'll include view:sensitive_info, view:ip_details, view:login_history, view:staff_records if actor has master.
      // But to avoid privilege escalation beyond target's data, we still only grant view permissions that are either target's or sensitive.
    }
    // For master, we want to ensure all view permissions that target could have are present, plus sensitive visibility.
    // Since PERMISSION_KEYS already filtered by subject's effective, we need to also include sensitive permissions that are normally hidden
    // but should be visible in master. The subject's effective already includes them if subject has them; if not, master should still be able to see
    // the account's own sensitive fields (like email, discord). We'll handle that in projectedUser via mode.
    // For now, ensure master includes at least view:sensitive_info to allow projection.
    if (!permissions.includes("view:sensitive_info" as Permission)) {
      // If target doesn't have sensitive, master still needs to see target's own private fields for troubleshooting.
      // Grant it in master context as it's full account access.
      permissions = [...permissions, "view:sensitive_info" as Permission];
    }
  } else {
    // Normal read-only impersonation: strictly read-only, sensitive information hidden.
    // Intersection of actor view perms and subject view perms, excluding all sensitive/management-adjacent views.
    // Sensitive info remains unavailable unless impersonator has appropriate separate permission (owner-only for now, master bypasses).
    const SENSITIVE_VIEWS_DURING_IMPERSONATION: Permission[] = [
      "view:impersonation",
      "view:master_impersonation",
      "view:ip_details",
      "view:login_history",
      "view:staff_records",
      "view:audit",
      "view:sessions",
      "view:application_submissions",
      "view:staff_applications_bypass",
    ];
    permissions = PERMISSION_KEYS.filter((p) => {
      if (!actorCan(p)) return false;
      if (!p.startsWith("view:")) return false;
      if (SENSITIVE_VIEWS_DURING_IMPERSONATION.includes(p as Permission)) return false;
      // Sensitive personal fields hidden unless actor is owner (or master, handled above).
      if (p === "view:sensitive_info" && actor.rank !== "owner") return false;
      return evaluatePermission(identity(subject), p, overrides);
    });
  }

  // Effective revision changes only when this session's view changes. An Owner
  // editing someone else's policy should not lose open forms every time they save.
  const revision = createHash("sha256").update(JSON.stringify({
    actor: [actor.id, actor.rank, actor.status, actor.mustChangePassword],
    subject: [subject.id, subject.rank, subject.status], targetId, permissions, mode,
  })).digest("hex");
  const policyRevision = createHash("sha256").update(JSON.stringify(overrides.map((o) => [o.id, o.scope, o.target, o.permission, o.effect, o.updatedAt]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))).digest("hex");
  return { actor, subject, impersonating: !!targetId && validTarget, impersonationMode: mode, impersonationId, impersonationStartedAt, invalidImpersonation, permissions, revision, policyRevision, overrides };
}

export function assertPermission(auth: Authorization, permission: Permission): void {
  if (auth.invalidImpersonation || !auth.permissions.includes(permission)) throw new AccessError(403, "forbidden", "You do not have access to this operation.");
}

/** Only projected identity fields; target private fields require current permission or master mode. */
export function impersonatedUser(auth: Authorization) {
  if (!auth.impersonating || auth.invalidImpersonation) return null;
  const user = publicUser(auth.subject);
  // In master mode, full visibility including sensitive.
  if (auth.impersonationMode === "master") {
    return user;
  }
  // Normal read-only: hide sensitive unless explicitly allowed (owner only in current policy).
  if (!auth.permissions.includes("view:sensitive_info")) {
    user.discordId = null; user.discordUsername = null; user.birthday = null;
  }
  return user;
}

/** Public account projection for administration responses. */
export function projectedUser(auth: Authorization, account: AccountRow) {
  const user = publicUser(account);
  // Master sees everything; normal hides sensitive unless permission present.
  if (auth.impersonationMode === "master") return user;
  if (!auth.permissions.includes("view:sensitive_info")) {
    user.discordId = null; user.discordUsername = null; user.birthday = null;
  }
  return user;
}

/** Every new sensitive endpoint uses this guard, then applies resource restrictions. */
export async function authorize(request: Request, permission?: Permission, options: { mutation?: boolean; passive?: boolean; allowPasswordChange?: boolean } = {}) {
  const cookie = request.headers.get("cookie");
  const resolved = await resolveSession(readTokenCookie(cookie), { touch: !options.passive });
  if (!resolved.ok || !resolved.account) throw new AccessError(401, resolved.code ?? "invalid_credentials", resolved.message ?? "Sign-in required.");
  const auth = await authorizationFor(resolved.account, cookie);
  if (options.mutation) {
    // Normal impersonation is strictly read-only; master impersonation allows mutations.
    if (auth.impersonating && auth.impersonationMode !== "master") throw new AccessError(403, "impersonation_read_only", "Changes are blocked in read-only impersonation.");
    if (!options.allowPasswordChange) {
      const ready = requirePasswordChanged(auth.actor);
      if (!ready.ok) throw new AccessError(403, ready.code, ready.message);
    }
  }
  if (permission) assertPermission(auth, permission);
  return { ...auth, session: resolved.session, claims: resolved.claims };
}

/** No DB errors, IPs, credentials or request bodies in client errors/debug logs. */
export function protectedEndpoint(handler: (request: Request) => Promise<Response>) {
  return async (request: Request): Promise<Response> => {
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) {
        const origin = request.headers.get("Origin");
        // Next/Vercel may construct request.url with the internal listening host.
        // Host is the browser-facing authority (unlike a caller-supplied actor ID).
        const host = request.headers.get("host") ?? new URL(request.url).host;
        const protocol = request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ?? new URL(request.url).protocol.slice(0, -1);
        if (request.headers.get("Sec-Fetch-Site") === "cross-site" || (origin && (!/^https?:\/\//.test(origin) || new URL(origin).host !== host || new URL(origin).protocol !== `${protocol}:`))) throw new AccessError(403, "forbidden", "Cross-origin mutations are not allowed.");
      }
      const response = await handler(request);
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("Vary", "Cookie");
      return response;
    } catch (error) {
      return NextResponse.json({ code: error instanceof AccessError ? error.code : "server_error", error: error instanceof AccessError ? error.message : "This operation is temporarily unavailable." }, { status: error instanceof AccessError ? error.status : 503, headers: { "Cache-Control": "private, no-store" } });
    }
  };
}

/** Default request body ceiling. Enough for every administrative form. */
export const DEFAULT_MAX_BODY_BYTES = 16_384;

/**
 * Long-form document bodies legitimately exceed the default ceiling, so the
 * documentation routes opt into a larger one. It stays well below the per
 * document limits enforced in the service layer, which remain the real guard.
 */
export const DOCUMENT_MAX_BODY_BYTES = 262_144;

export async function jsonObject(request: Request, maxBytes: number = DEFAULT_MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const raw = await request.text();
  if (raw.length > maxBytes) throw new AccessError(413, "invalid_input", "Request is too large.");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new AccessError(400, "invalid_input", "Provide valid JSON."); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new AccessError(400, "invalid_input", "Provide a JSON object.");
  return value as Record<string, unknown>;
}
