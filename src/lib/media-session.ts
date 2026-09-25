/**
 * Session-scoped media boundary for animated backgrounds.
 *
 * Animated background uploads are persisted through the real upload architecture
 * (Cloudinary) whenever it is configured — in that case only the returned URL is
 * stored. When media storage is not available (demo without Cloudinary, or
 * production before the upload API lands), uploaded media must NOT be faked into
 * persistence: it is previewed for the lifetime of this tab only, kept in an
 * in-memory slot, and clearly labelled "session only" in the UI. On reload the
 * renderer simply finds no media and falls back to the library background.
 *
 * Object URLs are never written to localStorage.
 */

let sessionMedia: string | null = null;

export function setSessionMedia(url: string | null): void {
  if (sessionMedia && sessionMedia !== url && sessionMedia.startsWith("blob:")) {
    URL.revokeObjectURL(sessionMedia);
  }
  sessionMedia = url;
  if (typeof window !== "undefined") window.dispatchEvent(new Event("ph:background-session-media"));
}

export function getSessionMedia(): string | null {
  return sessionMedia;
}
