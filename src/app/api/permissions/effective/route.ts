import { NextResponse } from "next/server";
import { PERMISSION_CATALOG } from "@/config/permissions.catalog";
import { SENSITIVE_PERMISSIONS } from "@/lib/permissions";
import { authorize, impersonatedUser, protectedEndpoint } from "@/server/authorization";
import { publicUser } from "@/server/auth";

export const dynamic = "force-dynamic";
/** Passive: no token changes, renewal or lastActiveAt update. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { passive: true });
  // Sensitive permissions (IP visibility, login history, master impersonation) are not even listed
  // to callers who do not already hold them.
  const catalog = PERMISSION_CATALOG.map((group) => ({ ...group, items: group.items.filter((p) => !SENSITIVE_PERMISSIONS.includes(p.id) || auth.permissions.includes(p.id)) })).filter((group) => group.items.length > 0);
  return NextResponse.json({
    user: publicUser(auth.actor, { sessionId: auth.session?.id, sessionExpiresAt: auth.session?.expiresAt, tokenExpiresAt: auth.claims ? new Date(auth.claims.exp * 1000) : null }),
    impersonating: impersonatedUser(auth),
    impersonationMode: auth.impersonationMode ?? null,
    impersonationId: auth.impersonationId ?? null,
    invalidImpersonation: auth.invalidImpersonation,
    permissions: auth.permissions, revision: auth.revision, catalog,
  });
});
