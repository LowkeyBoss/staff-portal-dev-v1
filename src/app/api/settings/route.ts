import { and, eq } from "drizzle-orm";
import { NextResponse } from "next/server";
import { getDb } from "@/db";
import { userBackgrounds, userSettings } from "@/db/schema";
import { DEFAULT_APPEARANCE, SUPPORTED_LANGUAGES } from "@/lib/i18n";
import { normalizeAppearance } from "@/lib/appearance";
import { isAnimatedImageUrl } from "@/lib/background-presets";
import { validBackgroundPosition } from "@/lib/background-validation";
import { ACCENTS } from "@/config/accents";
import { PALETTES } from "@/config/themes";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";
import { safeImage } from "@/server/staff-service";
import { writeAudit } from "@/server/auth";

export const dynamic = "force-dynamic";

const APPEARANCE_KEYS = new Set(["backgroundId", "backgroundImage", "backgroundFit", "backgroundPosition", "selectedBackgroundId", "blur", "opacity", "saturation", "speed", "scrim", "effectsIntensity", "vignette", "parallax", "sidebarOrientation", "animatedBackground", "effects", "scrollbars", "density", "urlBar", "reduceMotion", "confirmDestructive", "compactTables", "timeFormat", "weekStartsOn", "autoMarkAnnouncementsRead", "avatarShape", "backToTop"]);

function sanitizeAppearance(value: unknown, previous: typeof DEFAULT_APPEARANCE): typeof DEFAULT_APPEARANCE | null {
  if (value === undefined) return null;
  if (!value || typeof value !== "object") throw new AccessError(400, "invalid_input", "Invalid appearance settings.");
  const input = { ...(value as Record<string, unknown>) };
  // Retire the old fake browser-status toggle without breaking older clients.
  delete input.linkPreview;
  delete (input as any).linkPreviewBehavior;
  // Strict allowlist: unknown keys, wrong types and invalid enum values are
  // rejected outright so nothing is ever silently mutated.
  for (const key of Object.keys(input)) {
    if (!APPEARANCE_KEYS.has(key)) throw new AccessError(400, "invalid_input", `Unknown appearance setting: ${key}`);
  }
  // Full appearance PUTs retain their original behavior. A partial/older
  // client must not erase a previously saved animated or personal background.
  const clean = {
    ...previous,
    animatedBackground: { ...previous.animatedBackground },
    backToTop: { ...previous.backToTop },
  };
  const pickEnum = <T extends string>(key: string, allowed: readonly T[]): T | undefined => {
    if (!(key in input)) return undefined;
    const v = input[key];
    if (typeof v !== "string" || !allowed.includes(v as T)) throw new AccessError(400, "invalid_input", `Invalid value for ${key}.`);
    return v as T;
  };
  const pickBool = (key: string): boolean | undefined => {
    if (!(key in input)) return undefined;
    if (typeof input[key] !== "boolean") throw new AccessError(400, "invalid_input", `Invalid value for ${key}.`);
    return input[key] as boolean;
  };
  const pickNumber = (key: string, min: number, max: number): number | undefined => {
    if (!(key in input)) return undefined;
    const v = input[key];
    if (typeof v !== "number" || !Number.isFinite(v)) throw new AccessError(400, "invalid_input", `Invalid value for ${key}.`);
    return Math.min(max, Math.max(min, Math.round(v)));
  };
  const effects = pickEnum("effects", ["enabled", "reduced", "disabled"] as const);
  if (effects) clean.effects = effects;
  // Top/bottom orientations were removed; migrate any legacy value to "left".
  const sidebarRaw = pickEnum("sidebarOrientation", ["left", "right", "top", "bottom"] as const);
  if (sidebarRaw) clean.sidebarOrientation = sidebarRaw === "top" || sidebarRaw === "bottom" ? "left" : sidebarRaw;
  if ("animatedBackground" in input) {
    const ab = input.animatedBackground;
    if (!ab || typeof ab !== "object") throw new AccessError(400, "invalid_input", "Invalid animated background settings.");
    const a = ab as Record<string, unknown>;
    for (const key of Object.keys(a)) {
      if (!["enabled", "source", "mediaUrl", "fit", "position"].includes(key)) throw new AccessError(400, "invalid_input", `Unknown animated background setting: ${key}`);
    }
    if ("enabled" in a) {
      if (typeof a.enabled !== "boolean") throw new AccessError(400, "invalid_input", "Invalid animated background enabled.");
      clean.animatedBackground.enabled = a.enabled;
    }
    if ("source" in a) {
      if (a.source !== "gif" && a.source !== "video") throw new AccessError(400, "invalid_input", "Invalid animated background source.");
      clean.animatedBackground.source = a.source;
    }
    if ("mediaUrl" in a) {
      if (a.mediaUrl === null) clean.animatedBackground.mediaUrl = null;
      else if (typeof a.mediaUrl === "string") {
        const media = safeImage(a.mediaUrl);
        if (media === undefined) throw new AccessError(400, "invalid_input", "Animated background must be an https URL or a small data image.");
        clean.animatedBackground.mediaUrl = media;
      } else throw new AccessError(400, "invalid_input", "Invalid animated background media.");
    }
    if ("fit" in a) {
      if (a.fit !== "cover" && a.fit !== "contain") throw new AccessError(400, "invalid_input", "Invalid animated background fit.");
      clean.animatedBackground.fit = a.fit;
    }
    if ("position" in a) {
      if (!validBackgroundPosition(a.position)) throw new AccessError(400, "invalid_input", "Invalid animated background position.");
      clean.animatedBackground.position = a.position.trim();
    }
  }
  const density = pickEnum("density", ["comfortable", "compact"] as const);
  if (density) clean.density = density;
  const scrollbars = pickEnum("scrollbars", ["hidden", "default", "accent"] as const);
  if (scrollbars) clean.scrollbars = scrollbars;
  const timeFormat = pickEnum("timeFormat", ["12h", "24h"] as const);
  if (timeFormat) clean.timeFormat = timeFormat;
  const weekStartsOn = pickEnum("weekStartsOn", ["sunday", "monday"] as const);
  if (weekStartsOn) clean.weekStartsOn = weekStartsOn;
  const avatarShape = pickEnum("avatarShape", ["circle", "rounded", "squircle", "square", "hex"] as const);
  if (avatarShape) clean.avatarShape = avatarShape;
  const reduceMotion = pickBool("reduceMotion");
  if (reduceMotion !== undefined) clean.reduceMotion = reduceMotion;
  for (const [key, target] of [["urlBar", "urlBar"], ["confirmDestructive", "confirmDestructive"], ["compactTables", "compactTables"], ["autoMarkAnnouncementsRead", "autoMarkAnnouncementsRead"], ["vignette", "vignette"], ["parallax", "parallax"]] as const) {
    const v = pickBool(key);
    if (v !== undefined) clean[target] = v;
  }
  const blur = pickNumber("blur", 0, 200);
  if (blur !== undefined) clean.blur = blur;
  const opacity = pickNumber("opacity", 0, 200);
  if (opacity !== undefined) clean.opacity = opacity;
  const saturation = pickNumber("saturation", 0, 200);
  if (saturation !== undefined) clean.saturation = saturation;
  const speed = pickNumber("speed", 0, 200);
  if (speed !== undefined) clean.speed = speed;
  const scrim = pickNumber("scrim", 0, 200);
  if (scrim !== undefined) clean.scrim = scrim;
  if ("effectsIntensity" in input) {
    const v = input.effectsIntensity;
    if (typeof v !== "number" || !Number.isFinite(v)) throw new AccessError(400, "invalid_input", "Invalid effect intensity.");
    clean.effectsIntensity = Math.round(Math.min(1.4, Math.max(0.5, v)) * 100) / 100;
  }
  if ("backgroundId" in input) {
    if (typeof input.backgroundId !== "string" || input.backgroundId.length > 64) throw new AccessError(400, "invalid_input", "Invalid background.");
    clean.backgroundId = input.backgroundId || "aurora";
  }
  if ("backgroundImage" in input) {
    if (input.backgroundImage === null) clean.backgroundImage = null;
    else if (typeof input.backgroundImage === "string") {
      const image = safeImage(input.backgroundImage);
      if (image === undefined) throw new AccessError(400, "invalid_input", "Custom background must be an https URL or a small data image.");
      clean.backgroundImage = image;
    } else throw new AccessError(400, "invalid_input", "Invalid custom background.");
  }
  if ("backgroundFit" in input) {
    if (input.backgroundFit !== "cover" && input.backgroundFit !== "contain") throw new AccessError(400, "invalid_input", "Invalid background fit.");
    clean.backgroundFit = input.backgroundFit;
  }
  if ("backgroundPosition" in input) {
    if (!validBackgroundPosition(input.backgroundPosition)) throw new AccessError(400, "invalid_input", "Invalid background position format.");
    clean.backgroundPosition = input.backgroundPosition.trim();
  }
  if ("selectedBackgroundId" in input) {
    if (input.selectedBackgroundId !== null && (typeof input.selectedBackgroundId !== "string" || !/^[a-f0-9-]{36}$/i.test(input.selectedBackgroundId))) throw new AccessError(400, "invalid_input", "Invalid saved background reference.");
    clean.selectedBackgroundId = input.selectedBackgroundId;
  }
  if ("backToTop" in input) {
    const btt = input.backToTop;
    if (!btt || typeof btt !== "object") throw new AccessError(400, "invalid_input", "Invalid back-to-top settings.");
    const b = btt as Record<string, unknown>;
    for (const key of Object.keys(b)) {
      if (!["enabled", "position", "icon", "shape"].includes(key)) throw new AccessError(400, "invalid_input", `Unknown back-to-top setting: ${key}`);
    }
    if ("enabled" in b) {
      if (typeof b.enabled !== "boolean") throw new AccessError(400, "invalid_input", "Invalid back-to-top enabled.");
      clean.backToTop.enabled = b.enabled;
    }
    const position = pickEnum("position", ["bottom-right", "bottom-left", "bottom-center"] as const);
    void position;
    if ("position" in b) {
      if (b.position !== "bottom-right" && b.position !== "bottom-left" && b.position !== "bottom-center") throw new AccessError(400, "invalid_input", "Invalid back-to-top position.");
      clean.backToTop.position = b.position;
    }
    if ("icon" in b) {
      if (b.icon !== "arrow" && b.icon !== "chevron" && b.icon !== "rocket" && b.icon !== "caret") throw new AccessError(400, "invalid_input", "Invalid back-to-top icon.");
      clean.backToTop.icon = b.icon;
    }
    if ("shape" in b) {
      if (b.shape !== "circle" && b.shape !== "rounded" && b.shape !== "square" && b.shape !== "pill") throw new AccessError(400, "invalid_input", "Invalid back-to-top shape.");
      clean.backToTop.shape = b.shape;
    }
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

/** GET /api/settings — the caller's persisted settings (or defaults).
 * During impersonation, returns the SUBJECT's settings so the dashboard renders as that person
 * (theme, appearance, accent, sidebar, language, etc.), per production requirements.
 */
export const GET = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings");
  const userId = auth.subject.id;
  const [row] = await getDb().select().from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
  return NextResponse.json(rowToSettings(row));
});

/** PUT /api/settings — persist the caller's preferences.
 * During master impersonation, this updates the SUBJECT's preferences (full account access for troubleshooting).
 * During normal read-only impersonation, mutations are blocked by authorize() above.
 */
export const PUT = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { mutation: true });
  // Inline data images were already an accepted appearance format. The old
  // default 16 KB request cap inadvertently made them impossible to PUT.
  const body = await jsonObject(request, 6_100_000);
  const db = getDb();
  const effectiveUserId = auth.subject.id;
  const [existing] = await db.select().from(userSettings).where(eq(userSettings.userId, effectiveUserId)).limit(1);
  const priorAppearance = normalizeAppearance(existing?.appearance as Partial<typeof DEFAULT_APPEARANCE> | null);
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
  const appearance = sanitizeAppearance(body.appearance, priorAppearance);
  if (appearance) {
    if (!auth.permissions.includes("manage:animated_backgrounds")) {
      // Older clients submit the entire appearance object. They may still
      // change normal settings if their animated payload is identical to what
      // was already saved, but may not create/replace/toggle animated media.
      const oldAnimated = priorAppearance.animatedBackground;
      const nextAnimated = appearance.animatedBackground;
      // Allow turning an old animation *off* after the grant is revoked. It
      // would otherwise trap members on a hidden background indefinitely.
      const disablingOnly = oldAnimated.enabled && !nextAnimated.enabled
        && JSON.stringify({ ...nextAnimated, enabled: true }) === JSON.stringify(oldAnimated);
      if (JSON.stringify(nextAnimated) !== JSON.stringify(oldAnimated) && !disablingOnly) {
        throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
      }
      if (appearance.backgroundId === "custom" && appearance.backgroundImage && isAnimatedImageUrl(appearance.backgroundImage)
        && appearance.backgroundImage !== priorAppearance.backgroundImage) {
        throw new AccessError(403, "forbidden", "GIFs belong in the permission-gated Animated section.");
      }
    }
    if (appearance.selectedBackgroundId) {
      const [saved] = await db.select({ kind: userBackgrounds.kind }).from(userBackgrounds)
        .where(and(eq(userBackgrounds.id, appearance.selectedBackgroundId), eq(userBackgrounds.userId, effectiveUserId))).limit(1);
      if (!saved) throw new AccessError(409, "not_found", "That saved background is no longer in your library.");
      // A revoked grant must not make every ordinary preference update fail
      // while an old animated preset is still selected. Selecting a *new*
      // animated preset remains forbidden; the renderer independently gates
      // playback against the current permission.
      if (saved.kind !== "image" && !auth.permissions.includes("manage:animated_backgrounds")
        && appearance.selectedBackgroundId !== priorAppearance.selectedBackgroundId) {
        throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
      }
    }
    patch.appearance = appearance;
  }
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
  let row: typeof userSettings.$inferSelect;
  if (existing) {
    [row] = await db.update(userSettings).set(patch).where(eq(userSettings.userId, effectiveUserId)).returning();
  } else {
    [row] = await db.insert(userSettings).values({ userId: effectiveUserId, ...patch }).returning();
  }
  if (language && existing && existing.language !== language) {
    await writeAudit({
      actorId: auth.actor.id,
      actorName: auth.actor.displayName,
      impersonating: auth.impersonating ? auth.subject.id : null,
      action: "settings.updated",
      severity: auth.impersonationMode === "master" ? "warning" : "info",
      summary: auth.impersonating && auth.impersonationMode === "master" ? `Changed interface language for ${auth.subject.displayName} via master impersonation` : `Changed interface language`,
      detail: auth.impersonating ? JSON.stringify({ mode: auth.impersonationMode, impersonationId: auth.impersonationId, targetId: auth.subject.id }) : null,
      targetType: auth.impersonating ? "staff" : "self",
      targetId: auth.impersonating ? auth.subject.id : null,
      targetName: auth.impersonating ? auth.subject.displayName : null
    });
  }
  return NextResponse.json(rowToSettings(row));
});
