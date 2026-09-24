import "server-only";
import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { permissionOverrides } from "@/db/schema";
import { PERMISSION_KEYS, evaluatePermission, isRole, roleRank, type Permission } from "@/lib/permissions";
import type { PermissionOverride, Role } from "@/lib/types";
import { findAccountById, publicUser, readImpersonationTarget, readTokenCookie, requirePasswordChanged, resolveSession, type AccountRow } from "./auth";

export class AccessError extends Error {
  constructor(public status: number, public code: string, message: string, public retryAfterSeconds?: number) { super(message); }
}
export interface Authorization {
  actor: AccountRow;
  subject: AccountRow;
  impersonating: boolean;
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
  const overrides = rows.map((r) => ({ ...r, updatedAt: r.updatedAt.toISOString() })) as PermissionOverride[];
  const identity = (a: AccountRow) => ({ id: a.id, role: a.rank as Role, status: a.status });
  const actorCan = (p: Permission) => evaluatePermission(identity(actor), p, overrides);
  const targetId = readImpersonationTarget(cookie, actor.id);
  const target = targetId ? await findAccountById(targetId) : null;
  const validTarget = !!target && target.status === "active" && isRole(target.rank) && isRole(actor.rank) && roleRank(target.rank) < roleRank(actor.rank) && actorCan("view:impersonation");
  const invalidImpersonation = !!targetId && !validTarget;
  const subject = validTarget && target ? target : actor;
  const permissions = invalidImpersonation ? [] : PERMISSION_KEYS.filter((p) => {
    if (!actorCan(p)) return false;
    if (!targetId) return true;
    // Read-only intersection: no mutation, administrative action or sensitive IP data.
    return p.startsWith("view:") && p !== "view:impersonation" && p !== "view:ip_details" && p !== "view:staff_records" && evaluatePermission(identity(subject), p, overrides);
  });
  // Effective revision changes only when this session's view changes. An Owner
  // editing someone else's policy should not lose open forms every time they save.
  const revision = createHash("sha256").update(JSON.stringify({
    actor: [actor.id, actor.rank, actor.status, actor.mustChangePassword],
    subject: [subject.id, subject.rank, subject.status], targetId, permissions,
  })).digest("hex");
  const policyRevision = createHash("sha256").update(JSON.stringify(overrides.map((o) => [o.id, o.scope, o.target, o.permission, o.effect, o.updatedAt]).sort((a, b) => String(a[0]).localeCompare(String(b[0]))))).digest("hex");
  return { actor, subject, impersonating: !!targetId, invalidImpersonation, permissions, revision, policyRevision, overrides };
}

export function assertPermission(auth: Authorization, permission: Permission): void {
  if (auth.invalidImpersonation || !auth.permissions.includes(permission)) throw new AccessError(403, "forbidden", "You do not have access to this operation.");
}

/** Only projected identity fields; target private fields require current permission. */
export function impersonatedUser(auth: Authorization) {
  if (!auth.impersonating || auth.invalidImpersonation) return null;
  const user = publicUser(auth.subject);
  if (!auth.permissions.includes("view:sensitive_info")) {
    user.discordId = null; user.discordUsername = null; user.birthday = null;
  }
  return user;
}

/** Public account projection for administration responses. */
export function projectedUser(auth: Authorization, account: AccountRow) {
  const user = publicUser(account);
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
    if (auth.impersonating) throw new AccessError(403, "impersonation_read_only", "Changes are blocked in read-only impersonation.");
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
