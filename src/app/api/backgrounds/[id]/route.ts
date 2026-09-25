import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { userBackgrounds, userSettings } from "@/db/schema";
import { appearanceForSavedBackground } from "@/lib/background-presets";
import { normalizeAppearance } from "@/lib/appearance";
import type { AppearanceSettings } from "@/lib/types";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { backgroundFromRow, sanitizeSavedBackground } from "@/server/backgrounds";

export const dynamic = "force-dynamic";

function pathId(request: Request): string {
  const id = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1) ?? "");
  if (!/^[a-f0-9-]{36}$/i.test(id)) throw new AccessError(400, "invalid_input", "Invalid background id.");
  return id;
}

/** Edit only the subject's own row. If currently selected, immediately update
 * the normal appearance record in the same transaction. */
export const PATCH = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { mutation: true });
  const id = pathId(request);
  const body = await jsonObject(request, 6_100_000);
  if (Object.keys(body).some((key) => !["name", "mediaUrl", "fit", "position", "effects"].includes(key))) throw new AccessError(400, "invalid_input", "Unsupported background change.");
  if (Object.keys(body).length === 0) throw new AccessError(400, "invalid_input", "Provide a change.");
  const result = await getDb().transaction(async (tx) => {
    const [existing] = await tx.select().from(userBackgrounds).where(and(eq(userBackgrounds.id, id), eq(userBackgrounds.userId, auth.subject.id))).limit(1);
    if (!existing) throw new AccessError(404, "not_found", "Background not found.");
    if (existing.kind !== "image" && !auth.permissions.includes("manage:animated_backgrounds")) throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
    const saved = backgroundFromRow(existing);
    const input = sanitizeSavedBackground({ name: saved.name, kind: saved.kind, mediaUrl: saved.mediaUrl, fit: saved.fit, position: saved.position, effects: saved.effects, ...body });
    const [row] = await tx.update(userBackgrounds).set({ ...input, updatedAt: new Date() }).where(and(eq(userBackgrounds.id, id), eq(userBackgrounds.userId, auth.subject.id))).returning();
    const background = backgroundFromRow(row);
    const [settings] = await tx.select().from(userSettings).where(eq(userSettings.userId, auth.subject.id)).limit(1);
    let appearance: AppearanceSettings | null = null;
    if (settings && normalizeAppearance(settings.appearance as Partial<AppearanceSettings>).selectedBackgroundId === id) {
      const current = normalizeAppearance(settings.appearance as Partial<AppearanceSettings>);
      appearance = normalizeAppearance({ ...current, ...appearanceForSavedBackground(background, current) });
      await tx.update(userSettings).set({ appearance, updatedAt: new Date() }).where(eq(userSettings.userId, auth.subject.id));
    }
    return { background, appearance };
  });
  return NextResponse.json(result);
});

/** Deleting a preset only unlinks the personal record; it does not delete
 * arbitrary remote media. If it is active, restore the original Aurora fallback
 * (or the existing static background for animated media) atomically. */
export const DELETE = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { mutation: true });
  const id = pathId(request);
  const result = await getDb().transaction(async (tx) => {
    const [existing] = await tx.select().from(userBackgrounds).where(and(eq(userBackgrounds.id, id), eq(userBackgrounds.userId, auth.subject.id))).limit(1);
    if (!existing) throw new AccessError(404, "not_found", "Background not found.");
    if (existing.kind !== "image" && !auth.permissions.includes("manage:animated_backgrounds")) throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
    const [settings] = await tx.select().from(userSettings).where(eq(userSettings.userId, auth.subject.id)).limit(1);
    let appearance: AppearanceSettings | null = null;
    if (settings && normalizeAppearance(settings.appearance as Partial<AppearanceSettings>).selectedBackgroundId === id) {
      const current = normalizeAppearance(settings.appearance as Partial<AppearanceSettings>);
      appearance = normalizeAppearance(existing.kind === "image"
        ? { ...current, backgroundId: "aurora", backgroundImage: null, backgroundFit: "cover", backgroundPosition: "50% 50%", selectedBackgroundId: null }
        : { ...current, animatedBackground: { ...current.animatedBackground, enabled: false, mediaUrl: null }, selectedBackgroundId: null });
      await tx.update(userSettings).set({ appearance, updatedAt: new Date() }).where(eq(userSettings.userId, auth.subject.id));
    }
    await tx.delete(userBackgrounds).where(and(eq(userBackgrounds.id, id), eq(userBackgrounds.userId, auth.subject.id)));
    return { deleted: true, appearance };
  });
  return NextResponse.json(result);
});
