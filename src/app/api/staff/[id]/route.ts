import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { audit, loadAccount, requirePermission, safeImage, boundedText, MMDD_RE } from "@/server/staff-service";
import { toStaffMember } from "@/server/staff";
import { isRole } from "@/lib/permissions";

export const dynamic = "force-dynamic";

function pathId(request: Request): string {
  const parts = new URL(request.url).pathname.split("/").filter(Boolean);
  return decodeURIComponent(parts[parts.length - 1] ?? "");
}

/** GET /api/staff/[id] — one persistent staff profile (permission-projected). */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:directory");
  requirePermission(auth, "view:directory");
  const account = await loadAccount(pathId(request));
  if (!isRole(account.rank)) throw new AccessError(503, "server_error", "This account has an unrecognized rank configuration.");
  const sensitive = auth.permissions.includes("view:sensitive_info");
  const staff = toStaffMember(account, { self: account.id === auth.subject.id, sensitive });
  return NextResponse.json({ staff });
});

/**
 * PATCH /api/staff/[id] — profile edits.
 * The member edits their own profile; manage:staff holders edit others within the
 * rank ceiling. Provided fields only: nothing is invented.
 */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:directory");
  const account = await loadAccount(pathId(request));
  // During master impersonation, "self" is the impersonated subject, so editing own profile as that user is allowed.
  const effectiveSelfId = auth.impersonating ? auth.subject.id : auth.actor.id;
  const self = account.id === effectiveSelfId;
  if (!self) {
    requirePermission(auth, "manage:staff");
    const { assertCeiling } = await import("@/server/staff-service");
    assertCeiling(auth, account, "edit the profile of");
  }
  const body = await jsonObject(request);
  const patch: Partial<typeof staffAccounts.$inferInsert> = { updatedAt: new Date() };
  let changed = 0;
  const displayName = boundedText(body.displayName, 64);
  if (displayName !== undefined && displayName !== null) { patch.displayName = displayName; changed += 1; }
  if (body.displayName === null) throw new AccessError(400, "invalid_input", "Display name is required.");
  const bio = boundedText(body.bio, 1000);
  if (bio !== undefined) { patch.bio = bio; changed += 1; }
  const pronouns = boundedText(body.pronouns, 40);
  if (pronouns !== undefined) { patch.pronouns = pronouns; changed += 1; }
  const timezone = boundedText(body.timezone, 64);
  if (timezone !== undefined) { patch.timezone = timezone; changed += 1; }
  if (body.birthday !== undefined) {
    if (body.birthday !== null && (typeof body.birthday !== "string" || !MMDD_RE.test(body.birthday))) throw new AccessError(400, "invalid_input", "Birthday must be in MM-DD format.");
    patch.birthday = (body.birthday as string | null) ?? null; changed += 1;
  }
  if (body.birthdayVisible !== undefined) {
    if (typeof body.birthdayVisible !== "boolean") throw new AccessError(400, "invalid_input", "Invalid birthday visibility.");
    patch.birthdayVisible = body.birthdayVisible; changed += 1;
  }
  const avatar = safeImage(body.avatar);
  if (avatar !== undefined) { patch.avatarUrl = avatar; changed += 1; }
  const banner = safeImage(body.banner);
  if (banner !== undefined) { patch.bannerUrl = banner; changed += 1; }
  if (!changed) throw new AccessError(400, "invalid_input", "Provide at least one profile field to update.");

  const [updated] = await getDb().update(staffAccounts).set(patch).where(eq(staffAccounts.id, account.id)).returning();
  await audit(auth, "staff.updated", `${self ? "Updated their own profile" : `Updated the profile of ${account.displayName}`}`, { id: account.id, displayName: account.displayName });
  return NextResponse.json({ staff: toStaffMember(updated!, { self, sensitive: auth.permissions.includes("view:sensitive_info") }) });
});
