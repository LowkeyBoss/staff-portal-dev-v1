import type { BackgroundsService, UploadService } from "../types";
import { ApiError, governanceRequest } from "./permissions";
import { MAX_CUSTOM_BACKGROUND_BYTES, MediaStorageUnavailableError, type SavedBackgroundKind } from "@/lib/background-presets";

export const apiBackgroundsService: BackgroundsService = {
  async list() {
    const response = await governanceRequest<{ backgrounds: Awaited<ReturnType<BackgroundsService["list"]>> }>("/backgrounds");
    return response.backgrounds;
  },
  async create(input) {
    const response = await governanceRequest<{ background: Awaited<ReturnType<BackgroundsService["create"]>> }>("/backgrounds", { method: "POST", body: JSON.stringify(input) });
    return response.background;
  },
  update(id, patch) {
    return governanceRequest(`/backgrounds/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) });
  },
  remove(id) {
    return governanceRequest(`/backgrounds/${encodeURIComponent(id)}`, { method: "DELETE" });
  },
};

function validateFile(file: File, kind: SavedBackgroundKind) {
  const allowed = kind === "image" ? ["image/jpeg", "image/png", "image/webp", "image/avif"] : kind === "gif" ? ["image/gif"] : ["video/mp4"];
  const max = kind === "image" ? MAX_CUSTOM_BACKGROUND_BYTES : kind === "gif" ? 25_000_000 : 100_000_000;
  if (!allowed.includes(file.type) || file.size < 1 || file.size > max) {
    throw new Error(`Choose a supported ${kind === "image" ? "still image" : kind === "gif" ? "GIF" : "MP4"} under ${max / 1_000_000} MB.`);
  }
}

function asDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Couldn't read that image."));
    reader.readAsDataURL(file); // original bytes, no canvas/resizing/quality change
  });
}

async function upload(file: File, kind: SavedBackgroundKind): Promise<string> {
  validateFile(file, kind);
  let signature: { url: string; fields: Record<string, string> };
  try {
    signature = await governanceRequest("/backgrounds/upload", { method: "POST", body: JSON.stringify({ kind, size: file.size, mime: file.type }) });
  } catch (error) {
    if (error instanceof ApiError && error.code === "media_storage_unavailable") throw new MediaStorageUnavailableError();
    throw error; // 401 / 403 / validation errors must never become offline previews
  }
  const body = new FormData();
  body.append("file", file);
  Object.entries(signature.fields).forEach(([key, value]) => body.append(key, value));
  const response = await fetch(signature.url, { method: "POST", body });
  if (!response.ok) throw new Error("Media storage rejected the upload. Please try again or use a direct URL.");
  const result = await response.json() as { secure_url?: string };
  if (!result.secure_url || !/^https:\/\/[^\s"'<>]+$/i.test(result.secure_url)) throw new Error("Media storage returned an invalid URL.");
  return result.secure_url; // original quality: no transforms, re-encoding or thumbnail URL
}

/** The existing UploadService contract, with a server-authorized signed
 * Cloudinary path for production backgrounds. Small stills fall back to a
 * data URL saved by the *real* settings/backgrounds API when Cloudinary is
 * absent; GIF/MP4 uploads remain session-only, never fake-persisted. */
export const apiBackgroundUploadService: UploadService = {
  isConfigured: () => Boolean(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
  async uploadImage(file) {
    try {
      return await upload(file, "image");
    } catch (error) {
      if (error instanceof MediaStorageUnavailableError) return asDataUrl(file);
      throw error;
    }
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
