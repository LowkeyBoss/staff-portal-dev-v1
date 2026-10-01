import type { AppearanceSettings } from "@/lib/types";
import type { BackgroundsService, UploadService } from "../types";
import { requireApiEntity, requireApiEntityArray, requireApiNullableObjectField, requireApiObject } from "./client";
import { ApiError, governanceRequest } from "./permissions";
import { MAX_CUSTOM_BACKGROUND_BYTES, MediaStorageUnavailableError, type SavedBackgroundKind } from "@/lib/background-presets";

const SERVICE = "Backgrounds service";

type SavedBackground = Awaited<ReturnType<BackgroundsService["list"]>>[number];

function parseAppearance(payload: unknown): AppearanceSettings | null {
  const value = requireApiNullableObjectField(payload, "appearance", SERVICE);
  return value as unknown as AppearanceSettings | null;
}

export const apiBackgroundsService: BackgroundsService = {
  async list() {
    return requireApiEntityArray<SavedBackground>(await governanceRequest<unknown>("/backgrounds"), "backgrounds", SERVICE);
  },
  async create(input) {
    return requireApiEntity<SavedBackground>(await governanceRequest<unknown>("/backgrounds", { method: "POST", body: JSON.stringify(input) }), "background", SERVICE);
  },
  /**
   * Route inventory of the live backend (2026-10-01): `/backgrounds` answers
   * GET/POST only, `PATCH|DELETE /backgrounds` is 405, and `/backgrounds/:id`
   * (PATCH, DELETE, GET) plus `/backgrounds/upload` are 404. Updating or deleting
   * a saved background therefore has no verified endpoint and must fail closed
   * instead of issuing a request that can only 404.
   */
  async update(): Promise<never> {
    throw new ApiError(
      501,
      "Editing a saved background is not available: the Pride Haven API exposes no per-background route (PATCH /backgrounds/:id returns 404, PATCH /backgrounds returns 405).",
      "not_implemented",
    );
  },
  async remove(): Promise<never> {
    throw new ApiError(
      501,
      "Removing a saved background is not available: the Pride Haven API exposes no per-background route (DELETE /backgrounds/:id returns 404, DELETE /backgrounds returns 405).",
      "not_implemented",
    );
  },
};

function validateFile(file: File, kind: SavedBackgroundKind) {
  const allowed = kind === "image" ? ["image/jpeg", "image/png", "image/webp", "image/avif"] : kind === "gif" ? ["image/gif"] : ["video/mp4"];
  const max = kind === "image" ? MAX_CUSTOM_BACKGROUND_BYTES : kind === "gif" ? 25_000_000 : 100_000_000;
  if (!allowed.includes(file.type) || file.size < 1 || file.size > max) {
    throw new Error(`Choose a supported ${kind === "image" ? "still image" : kind === "gif" ? "GIF" : "MP4"} under ${max / 1_000_000} MB.`);
  }
}

function parseUploadSignature(payload: unknown): { url: string; fields: Record<string, string> } {
  const signature = requireApiObject(payload, "Background upload-signing service");
  if (typeof signature.url !== "string" || typeof signature.fields !== "object" || signature.fields === null || Array.isArray(signature.fields)) {
    throw new ApiError(502, "The upload-signing service returned an invalid response.", "invalid_response");
  }
  let parsedUrl: URL;
  try { parsedUrl = new URL(signature.url); } catch { throw new ApiError(502, "The upload-signing service returned an invalid URL.", "invalid_response"); }
  if (parsedUrl.protocol !== "https:" || !parsedUrl.hostname) throw new ApiError(502, "The upload-signing service returned an insecure URL.", "invalid_response");
  const fields = signature.fields as Record<string, unknown>;
  if (Object.values(fields).some((value) => typeof value !== "string")) throw new ApiError(502, "The upload-signing service returned invalid upload fields.", "invalid_response");
  return { url: parsedUrl.toString(), fields: fields as Record<string, string> };
}

async function upload(file: File, kind: SavedBackgroundKind): Promise<string> {
  validateFile(file, kind);
  let signature: { url: string; fields: Record<string, string> };
  try {
    // `/backgrounds/upload` does not exist on the backend (404). The media
    // signing route that does exist is `POST /media/sign` (verified protected,
    // 401 without a session). Its success DTO is still unverified, so the
    // response is validated strictly and any mismatch fails closed.
    signature = parseUploadSignature(await governanceRequest<unknown>("/media/sign", { method: "POST", body: JSON.stringify({ kind, size: file.size, mime: file.type }) }));
  } catch (error) {
    if (error instanceof ApiError && error.code === "media_storage_unavailable") throw new MediaStorageUnavailableError();
    throw error; // 401 / 403 / validation errors must never become offline previews
  }
  const body = new FormData();
  body.append("file", file);
  Object.entries(signature.fields).forEach(([key, value]) => body.append(key, value));
  const response = await fetch(signature.url, { method: "POST", body });
  if (!response.ok) throw new Error("Media storage rejected the upload. Please try again or use a direct URL.");
  let result: unknown;
  try { result = await response.json() as unknown; } catch { throw new ApiError(502, "Media storage returned an invalid response.", "invalid_response"); }
  const responseBody = requireApiObject(result, "Media storage");
  if (typeof responseBody.secure_url !== "string" || !/^https:\/\/[^\s"'<>]+$/i.test(responseBody.secure_url)) {
    throw new Error("Media storage returned an invalid URL.");
  }
  return responseBody.secure_url; // original quality: no transforms, re-encoding or thumbnail URL
}

/** Uses the candidate backend-signed upload flow. Missing media storage is an
 * explicit failure; there is no data-URL or browser-storage persistence fallback. */
export const apiBackgroundUploadService: UploadService = {
  isConfigured: () => Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
  uploadImage(file) {
    return upload(file, "image");
  },
  uploadMedia(file) {
    return upload(file, file.type === "image/gif" ? "gif" : "video");
  },
  async useUrl(url) {
    const value = url.trim();
    if (!/^https:\/\/[^\s"'<>]+$/i.test(value) || value.length > 2048) throw new Error("Enter a full https media URL.");
    return value;
  },
};
