import { NextResponse } from "next/server";
import { PERMISSION_CATALOG } from "@/config/permissions.catalog";
import { authorize, impersonatedUser, protectedEndpoint } from "@/server/authorization";
import { publicUser } from "@/server/auth";

export const dynamic = "force-dynamic";
/** Passive: no token changes, renewal or lastActiveAt update. */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { passive: true });
  const catalog = PERMISSION_CATALOG.map((group) => ({ ...group, items: group.items.filter((p) => p.id !== "view:ip_details" || auth.permissions.includes(p.id)) }));
  return NextResponse.json({
    user: publicUser(auth.actor, { sessionId: auth.session?.id, sessionExpiresAt: auth.session?.expiresAt, tokenExpiresAt: auth.claims ? new Date(auth.claims.exp * 1000) : null }),
    impersonating: impersonatedUser(auth),
    invalidImpersonation: auth.invalidImpersonation,
    permissions: auth.permissions, revision: auth.revision, catalog,
  });
});
