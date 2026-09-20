import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { staffAccounts } from "@/db/schema";
import { assignableRoles, isRole } from "@/lib/permissions";
import type { Role } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { hashPassword } from "@/server/auth";
import { assertCeiling, audit, loadDirectory, nextStaffNumber, newId, recordHistory, requirePermission, USERNAME_RE, boundedText, MMDD_RE, safeImage } from "@/server/staff-service";

export const dynamic = "force-dynamic";

/** GET /api/staff — persistent staff directory (permission-projected). */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:directory");
  return NextResponse.json({ staff: await loadDirectory(auth) });
});

/** POST /api/staff — create a staff account with a one-time temporary password. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "manage:staff", { mutation: true });
  requirePermission(auth, "manage:staff");
  const body = await jsonObject(request);
  const displayName = boundedText(body.displayName, 64);
  const username = typeof body.username === "string" ? body.username.trim().toLowerCase() : "";
  const rank = body.role;
  if (!displayName || !USERNAME_RE.test(username)) throw new AccessError(400, "invalid_input", "Provide a display name and a lowercase username (letters, digits, dots, dashes).");
  if (typeof rank !== "string" || !isRole(rank) || !assignableRoles(auth.actor.rank as Role).includes(rank)) throw new AccessError(400, "invalid_input", "Choose an assignable rank.");
  const pronouns = boundedText(body.pronouns, 40) ?? null;
  const timezone = boundedText(body.timezone, 64) ?? null;
  const discordId = boundedText(body.discordId, 32);
  const email = boundedText(body.email, 200);
  const avatar = safeImage(body.avatar);
  const banner = safeImage(body.banner);
  const birthday = typeof body.birthday === "string" && MMDD_RE.test(body.birthday) ? body.birthday : null;
  const tempPassword = typeof body.tempPassword === "string" && body.tempPassword.length >= 10 && body.tempPassword.length <= 128 ? body.tempPassword : null;
  if (!tempPassword) throw new AccessError(400, "invalid_input", "Provide a temporary password of at least 10 characters.");

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const clash = await tx.select({ username: staffAccounts.username, discordId: staffAccounts.discordId }).from(staffAccounts);
    if (clash.some((row) => row.username === username)) throw new AccessError(409, "conflict", "That username is already in use.");
    if (discordId && clash.some((row) => row.discordId === discordId)) throw new AccessError(409, "conflict", "That Discord ID is already linked to an account.");
    const id = await nextStaffNumber(tx, rank);
    const [created] = await tx.insert(staffAccounts).values({
      id,
      modId: id,
      username,
      displayName,
      email,
      discordId,
      discordUsername: boundedText(body.discordUsername, 64) ?? username,
      avatarUrl: avatar ?? null,
      bannerUrl: banner ?? null,
      rank,
      birthday,
      pronouns,
      timezone,
      status: "active",
      passwordHash: hashPassword(tempPassword),
      mustChangePassword: true,
      staffSince: typeof body.staffSince === "string" && !Number.isNaN(new Date(body.staffSince).getTime()) ? new Date(body.staffSince) : new Date(),
    }).returning();
    await recordHistory(tx, id, "added", null, rank, `Joined the staff team as ${rank.replace("_", " ")}.`, auth.actor.id);
    await audit(auth, "staff.added", `Added ${displayName} (${id}) as ${rank.replace("_", " ")}`, created);
    return created;
  });
  // The temporary password is returned exactly once and never stored in clear text.
  return NextResponse.json({ staff: result.id, modId: result.modId, tempPassword });
});
