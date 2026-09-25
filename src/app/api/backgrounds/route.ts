import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { userBackgrounds } from "@/db/schema";
import { MAX_SAVED_BACKGROUNDS } from "@/lib/background-presets";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { backgroundFromRow, sanitizeSavedBackground } from "@/server/backgrounds";

export const dynamic = "force-dynamic";

/** Only the current account's rows. Without the animated permission, even the
 * animated library data stays private (not merely hidden in the UI). */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { passive: true });
  const rows = await getDb().select().from(userBackgrounds).where(eq(userBackgrounds.userId, auth.subject.id)).orderBy(desc(userBackgrounds.createdAt));
  return NextResponse.json({ backgrounds: rows.filter((row) => row.kind === "image" || auth.permissions.includes("manage:animated_backgrounds")).map(backgroundFromRow) });
});

export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { mutation: true });
  const body = await jsonObject(request, 6_100_000); // existing data-URL safeguard is 6M characters
  const input = sanitizeSavedBackground(body);
  if (input.kind !== "image" && !auth.permissions.includes("manage:animated_backgrounds")) throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
  const saved = await getDb().transaction(async (tx) => {
    const rows = await tx.select({ id: userBackgrounds.id }).from(userBackgrounds).where(eq(userBackgrounds.userId, auth.subject.id));
    if (rows.length >= MAX_SAVED_BACKGROUNDS) throw new AccessError(409, "limit_reached", `You can save up to ${MAX_SAVED_BACKGROUNDS} backgrounds.`);
    const [row] = await tx.insert(userBackgrounds).values({ id: randomUUID(), userId: auth.subject.id, ...input }).returning();
    return backgroundFromRow(row);
  });
  return NextResponse.json({ background: saved }, { status: 201 });
});
