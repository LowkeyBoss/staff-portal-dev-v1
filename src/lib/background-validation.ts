import { isAnimatedImageUrl, isSupportedAnimatedUrl, MAX_BACKGROUND_DATA_URL_CHARS, type BackgroundEffectsSnapshot, type SavedBackgroundInput } from "./background-presets";

/** Same position syntax as the existing settings API, also used by the editor. */
export function validBackgroundPosition(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= 64 && /^[a-z0-9%\s.,-]+$/i.test(value);
}

/** Shared validation for production and demo; the server converts its errors
 * to 400 responses. Legacy appearance data-URLs use the existing safeImage
 * pathway and are not revalidated as new personal presets. */
export function validateSavedBackground(input: Record<string, unknown>): SavedBackgroundInput {
  if (Object.keys(input).some((key) => !["name", "kind", "mediaUrl", "fit", "position", "effects"].includes(key))) throw new Error("Unknown saved background setting.");
  const name = typeof input.name === "string" ? input.name.trim() : "";
  if (!name || name.length > 80) throw new Error("Name must be 1–80 characters.");
  const kind = input.kind;
  if (kind !== "image" && kind !== "gif" && kind !== "video") throw new Error("Unsupported background type.");
  const media = input.mediaUrl;
  if (typeof media !== "string" || !(
    media.startsWith("data:image/") && media.length <= MAX_BACKGROUND_DATA_URL_CHARS
    || /^https:\/\/[^\s"'<>]+$/i.test(media) && media.length <= 2048
  )) throw new Error("Use an https media URL or a supported static image upload.");
  if (kind === "image") {
    if (isAnimatedImageUrl(media) || (media.startsWith("data:") && !/^data:image\/(?:png|jpe?g|webp|avif);base64,/i.test(media))) {
      throw new Error("Use a still image for My Backgrounds; GIFs belong in Animated.");
    }
  } else if (!isSupportedAnimatedUrl(media, kind)) {
    throw new Error(`Use a direct https .${kind === "gif" ? "gif" : "mp4"} URL for animated presets.`);
  }
  if (input.fit !== "cover" && input.fit !== "contain") throw new Error("Select Cover or Contain.");
  if (!validBackgroundPosition(input.position)) throw new Error("Invalid focal position.");
  const values = input.effects;
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Invalid background effects.");
  const effects = values as Record<string, unknown>;
  if (Object.keys(effects).some((key) => !["blur", "opacity", "saturation", "speed", "scrim", "vignette", "parallax", "effectsIntensity"].includes(key))) throw new Error("Unknown background effect.");
  const number = (key: "blur" | "opacity" | "saturation" | "speed" | "scrim", max: number) => {
    const value = effects[key];
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > max) throw new Error(`Invalid ${key} value.`);
    return Math.round(value);
  };
  if (typeof effects.vignette !== "boolean" || typeof effects.parallax !== "boolean") throw new Error("Invalid background effect switch.");
  if (typeof effects.effectsIntensity !== "number" || !Number.isFinite(effects.effectsIntensity) || effects.effectsIntensity < 0.5 || effects.effectsIntensity > 1.4) throw new Error("Invalid effect intensity.");
  const cleanEffects: BackgroundEffectsSnapshot = {
    blur: number("blur", 200), opacity: number("opacity", 200), saturation: number("saturation", 200),
    speed: number("speed", 200), scrim: number("scrim", 200),
    vignette: effects.vignette, parallax: effects.parallax,
    effectsIntensity: Math.round(effects.effectsIntensity * 100) / 100,
  };
  return { name, kind, mediaUrl: media, fit: input.fit, position: input.position.trim(), effects: cleanEffects };
}
