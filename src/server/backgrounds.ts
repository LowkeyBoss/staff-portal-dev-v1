import "server-only";

import { DEFAULT_APPEARANCE } from "@/lib/types";
import { backgroundEffectsFrom, type BackgroundEffectsSnapshot, type SavedBackground, type SavedBackgroundInput, type SavedBackgroundKind } from "@/lib/background-presets";
import { validateSavedBackground, validBackgroundPosition } from "@/lib/background-validation";
import { AccessError } from "./authorization";

export function sanitizeSavedBackground(input: Record<string, unknown>): SavedBackgroundInput {
  try {
    return validateSavedBackground(input);
  } catch (error) {
    throw new AccessError(400, "invalid_input", error instanceof Error ? error.message : "Invalid background.");
  }
}

/** JSONB is untyped at the DB boundary; rows are only written by the validated
 * API. Fall back safely if an older/hand-edited row has missing effects. */
export function backgroundFromRow(row: { id: string; name: string; kind: string; mediaUrl: string; fit: string; position: string; effects: unknown; createdAt: Date; updatedAt: Date }): SavedBackground {
  return {
    id: row.id, name: row.name, kind: row.kind as SavedBackgroundKind,
    mediaUrl: row.mediaUrl, fit: row.fit === "contain" ? "contain" : "cover",
    position: validBackgroundPosition(row.position) ? row.position : "50% 50%",
    effects: { ...backgroundEffectsFrom(DEFAULT_APPEARANCE), ...(row.effects && typeof row.effects === "object" && !Array.isArray(row.effects) ? row.effects : {}) } as BackgroundEffectsSnapshot,
    createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
  };
}
