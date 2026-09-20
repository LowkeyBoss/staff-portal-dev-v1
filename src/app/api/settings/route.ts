import { eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { userSettings } from "@/db/schema";
import { DEFAULT_APPEARANCE, SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { ACCENTS } from "@/config/accents";
import { PALETTES } from "@/config/themes";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { requirePermission, safeImage } from "@/server/staff-service";
import { writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

function sanitizeAppearance(value: unknown): typeof DEFAULT_APPEARANCE | null {
  if (value === undefined) return null;
  if (!value || typeof value !== "object") throw new AccessError(400, "invalid_input", "Invalid appearance settings.");
  const input = value as Record<string, unknown>;
  const clean = { ...DEFAULT_APPEARANCE };
  if (typeof input.reduceMotion === "boolean") clean.reduceMotion = input.reduceMotion;
  if (input.effects === "enabled" || input.effects === "reduced" || input.effects === "disabled") clean.effects = input.effects;
  if (input.sidebarOrientation === "left" || input.sidebarOrientation === "right" || input.sidebarOrientation === "top" || input.sidebarOrientation === "bottom") clean.sidebarOrientation = input.sidebarOrientation;
  if (input.density === "comfortable" || input.density === "compact") clean.density = input.density;
  if (input.scrollbars === "hidden" || input.scrollbars === "default" || input.scrollbars === "accent") clean.scrollbars = input.scrollbars;
  if (typeof input.urlBar === "boolean") clean.urlBar = input.urlBar;
  if (typeof input.confirmDestructive === "boolean") clean.confirmDestructive = input.confirmDestructive;
  if (typeof input.compactTables === "boolean") clean.compactTables = input.compactTables;
  if (typeof input.autoMarkAnnouncementsRead === "boolean") clean.autoMarkAnnouncementsRead = input.autoMarkAnnouncementsRead;
  if (typeof input.vignette === "boolean") clean.vignette = input.vignette;
  if (typeof input.parallax === "boolean") clean.parallax = input.parallax;
  for (const numeric of ["blur", "opacity", "saturation", "speed", "scrim"] as const) {
    if (typeof input[numeric] === "number" && Number.isFinite(input[numeric])) clean[numeric] = Math.min(200, Math.max(0, Math.round(input[numeric])));
  }
  if (input.timeFormat === "12h" || input.timeFormat === "24h") clean.timeFormat = input.timeFormat;
  if (input.weekStartsOn === "sunday" || input.weekStartsOn === "monday") clean.weekStartsOn = input.weekStartsOn;
  if (input.avatarShape === "circle" || input.avatarShape === "rounded" || input.avatarShape === "squircle" || input.avatarShape === "square" || input.avatarShape === "hex") clean.avatarShape = input.avatarShape;
  if (typeof input.backgroundId === "string") clean.backgroundId = input.backgroundId.slice(0, 64) || "aurora";
  if (input.backgroundImage === null) clean.backgroundImage = null;
  else if (typeof input.backgroundImage === "string") {
    const image = safeImage(input.backgroundImage);
    if (image === undefined) throw new AccessError(400, "invalid_input", "Custom background must be an https URL or a small data image.");
    clean.backgroundImage = image;
  }
  if (input.backToTop && typeof input.backToTop === "object") {
    const btt = input.backToTop as Record<string, unknown>;
    if (typeof btt.enabled === "boolean") clean.backToTop.enabled = btt.enabled;
    if (btt.position === "bottom-right" || btt.position === "bottom-left" || btt.position === "bottom-center") clean.backToTop.position = btt.position;
    if (btt.icon === "arrow" || btt.icon === "chevron" || btt.icon === "rocket" || btt.icon === "caret") clean.backToTop.icon = btt.icon;
    if (btt.shape === "circle" || btt.shape === "rounded" || btt.shape === "square" || btt.shape === "pill") clean.backToTop.shape = btt.shape;
  }
  return clean;
}

function sanitizeLanguage(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !SUPPORTED_LANGUAGES.some((l) => l.code === value)) throw new AccessError(400, "invalid_input", "Unsupported language.");
  return value;
}

function sanitizeTheme(value: unknown): string | null {
  if (value === undefined) return null;
  if (typeof value !== "string" || !["dark", "light", "system"].includes(value)) throw new AccessError(400, "invalid_input", "Unknown theme.");
  return value;
}
function sanitizeAccent(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value !== "string" || !ACCENTS.some((a) => a.id === value)) throw new AccessError(400, "invalid_input", "Unknown accent.");
  return value;
}
function sanitizePalette(value: unknown): string | null {
  if (value === undefined) return null;
  if (value === null) return null;
  if (typeof value !== "string" || !PALETTES.some((p) => p.id === value)) throw new AccessError(400, "invalid_input", "Unknown palette.");
  return value;
}

function rowToSettings(row: typeof userSettings.$inferSelect | undefined) {
  return {
    language: row?.language ?? "en",
    theme: row?.theme ?? null,
    accentId: row?.accentId ?? null,
    accentCustom: row?.accentCustom ?? null,
    paletteId: row?.paletteId ?? null,
    paletteCustom: row?.paletteCustom ?? null,
    appearance: row?.appearance ?? DEFAULT_APPEARANCE,
    notifications: row?.notifications ?? {},
    updatedAt: row?.updatedAt?.toISOString() ?? null,
  };
}

/** GET /api/settings — the caller's persisted settings (or defaults). */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request);
  const [row] = await getDb().select().from(userSettings).where(eq(userSettings.userId, auth.actor.id)).limit(1);
  return NextResponse.json(rowToSettings(row));
});

/** PUT /api/settings — persist the caller's preferences. */
export const PUT = protectedEndpoint(async (request) => {
  const auth = await authorize(request, undefined, { mutation: true });
  requirePermission(auth, "view:directory");
  const body = await jsonObject(request);
  const patch: Partial<typeof userSettings.$inferInsert> = { updatedAt: new Date() };
  const language = sanitizeLanguage(body.language);
  if (language) patch.language = language;
  const theme = sanitizeTheme(body.theme);
  if (theme) patch.theme = theme;
  const accentId = sanitizeAccent(body.accentId);
  if (body.accentId === null) patch.accentId = null; else if (accentId) patch.accentId = accentId;
  const paletteId = sanitizePalette(body.paletteId);
  if (body.paletteId === null) patch.paletteId = null; else if (paletteId) patch.paletteId = paletteId;
  if (body.accentCustom !== undefined) {
    if (body.accentCustom !== null && (typeof body.accentCustom !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.accentCustom))) throw new AccessError(400, "invalid_input", "Custom accent must be a hex color.");
    patch.accentCustom = body.accentCustom;
  }
  if (body.paletteCustom !== undefined) {
    if (body.paletteCustom !== null && (typeof body.paletteCustom !== "string" || !/^#[0-9a-fA-F]{6}$/.test(body.paletteCustom))) throw new AccessError(400, "invalid_input", "Custom palette color must be a hex color.");
    patch.paletteCustom = body.paletteCustom;
  }
  const appearance = sanitizeAppearance(body.appearance);
  if (appearance) patch.appearance = appearance;
  if (body.notifications !== undefined) {
    if (!body.notifications || typeof body.notifications !== "object") throw new AccessError(400, "invalid_input", "Invalid notification settings.");
    const input = body.notifications as Record<string, unknown>;
    const clean: Record<string, boolean> = {};
    for (const key of Object.keys(input).slice(0, 32)) {
      if (typeof input[key] !== "boolean") throw new AccessError(400, "invalid_input", "Notification preferences must be boolean.");
      clean[key.replace(/[^a-z0-9_]/gi, "").slice(0, 40)] = input[key] as boolean;
    }
    patch.notifications = clean;
  }
  const db = getDb();
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.userId, auth.actor.id)).limit(1);
  let row: typeof userSettings.$inferSelect;
  if (existing) {
    [row] = await db.update(userSettings).set(patch).where(eq(userSettings.userId, auth.actor.id)).returning();
  } else {
    [row] = await db.insert(userSettings).values({ userId: auth.actor.id, ...patch }).returning();
  }
  if (language && existing && existing.language !== language) {
    await writeAudit({ actorId: auth.actor.id, actorName: auth.actor.displayName, impersonating: auth.impersonating ? auth.subject.id : null, action: "settings.updated", severity: "info", summary: `Changed interface language`, detail: null, targetType: "self", targetId: null, targetName: null });
  }
  return NextResponse.json(rowToSettings(row));
});
