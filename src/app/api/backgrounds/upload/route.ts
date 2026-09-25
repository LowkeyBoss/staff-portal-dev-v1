import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { MAX_CUSTOM_BACKGROUND_BYTES } from "@/lib/background-presets";
import { AccessError, authorize, jsonObject, protectedEndpoint } from "@/server/authorization";

export const dynamic = "force-dynamic";

/** Signed *direct-to-Cloudinary* upload, rather than proxying a 100 MB MP4
 * through a serverless function or exposing the API secret in the browser.
 * Authorization happens before credentials are issued. The Cloudinary preset
 * should additionally enforce permitted formats/size at the storage boundary. */
export const POST = protectedEndpoint(async (request) => {
  const auth = await authorize(request, "view:settings", { mutation: true });
  const body = await jsonObject(request);
  const { kind, size, mime } = body;
  if (kind !== "image" && kind !== "gif" && kind !== "video") throw new AccessError(400, "invalid_input", "Unsupported upload type.");
  if (kind !== "image" && !auth.permissions.includes("manage:animated_backgrounds")) throw new AccessError(403, "forbidden", "Animated backgrounds require permission.");
  const allowedMime = kind === "image" ? ["image/jpeg", "image/png", "image/webp", "image/avif"] : kind === "gif" ? ["image/gif"] : ["video/mp4"];
  const max = kind === "image" ? MAX_CUSTOM_BACKGROUND_BYTES : kind === "gif" ? 25_000_000 : 100_000_000;
  if (typeof mime !== "string" || !allowedMime.includes(mime) || typeof size !== "number" || !Number.isSafeInteger(size) || size < 1 || size > max) {
    throw new AccessError(400, "invalid_input", `Select a supported ${kind === "video" ? "MP4" : kind === "gif" ? "GIF" : "still image"} under ${max / 1_000_000} MB.`);
  }
  const cloud = process.env.CLOUDINARY_CLOUD_NAME ?? process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloud || !apiKey || !apiSecret || !/^[a-zA-Z0-9_-]+$/.test(cloud)) throw new AccessError(503, "media_storage_unavailable", "Media storage is not configured.");
  const params: Record<string, string> = {
    // These constraints are signed too: the browser cannot replace GIF with
    // MP4 or request a converted/lower-quality image via extra parameters.
    allowed_formats: kind === "image" ? "jpg,jpeg,png,webp,avif" : kind === "gif" ? "gif" : "mp4",
    folder: `pridehaven/backgrounds/${auth.subject.id.replace(/[^a-zA-Z0-9_-]/g, "")}`,
    public_id: randomUUID(),
    timestamp: String(Math.floor(Date.now() / 1000)),
  };
  // Use kind-specific signed presets for hard storage-side byte ceilings
  // (4 / 25 / 100 MB). A shared preset remains compatible with existing
  // Cloudinary setups, but cannot impose three different limits at once.
  // Presets must not include incoming transformations of the original.
  const preset = (kind === "image" ? process.env.CLOUDINARY_BACKGROUND_IMAGE_PRESET
    : kind === "gif" ? process.env.CLOUDINARY_BACKGROUND_GIF_PRESET
      : process.env.CLOUDINARY_BACKGROUND_VIDEO_PRESET)
    ?? process.env.CLOUDINARY_UPLOAD_PRESET ?? process.env.NEXT_PUBLIC_CLOUDINARY_UPLOAD_PRESET;
  if (preset) params.upload_preset = preset;
  const toSign = Object.entries(params).sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => `${key}=${value}`).join("&");
  const signature = createHash("sha1").update(`${toSign}${apiSecret}`).digest("hex");
  return NextResponse.json({
    url: `https://api.cloudinary.com/v1_1/${cloud}/${kind === "video" ? "video" : "image"}/upload`,
    fields: { ...params, api_key: apiKey, signature },
  });
});
