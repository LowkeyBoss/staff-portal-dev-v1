/**
 * Palette presets. Each preset sets a single `--tint` colour that the design tokens
 * mix into surfaces — so presets look correct in both dark and light mode, and a
 * fully custom tint hex is supported.
 */
export interface PaletteDef {
  id: string;
  label: string;
  tint: string;
  description: string;
  mode?: "dark" | "light" | "any";
}

export const PALETTES: PaletteDef[] = [
  { id: "midnight", label: "Midnight", tint: "#7c3aed", description: "Default — violet-tinted near black." },
  { id: "obsidian", label: "Obsidian", tint: "#000000", description: "Pure neutral black, no tint." },
  { id: "amethyst", label: "Amethyst", tint: "#a855f7", description: "Rich purple surfaces." },
  { id: "ocean", label: "Ocean", tint: "#0ea5e9", description: "Cool blue depths." },
  { id: "forest", label: "Forest", tint: "#10b981", description: "Deep evergreen." },
  { id: "ember", label: "Ember", tint: "#f97316", description: "Warm charcoal with an ember glow." },
  { id: "rosewood", label: "Rosewood", tint: "#f43f5e", description: "Rose-tinted dark." },
  { id: "graphite", label: "Graphite", tint: "#64748b", description: "Neutral slate, minimal colour." },
  { id: "paper", label: "Paper", tint: "#f5f5f4", description: "Warm off-white light theme.", mode: "light" },
  { id: "snow", label: "Snow", tint: "#e0f2fe", description: "Cool white light theme.", mode: "light" },
  { id: "linen", label: "Linen", tint: "#fef3c7", description: "Soft cream light theme.", mode: "light" },
];

export function findPalette(id: string): PaletteDef | undefined {
  return PALETTES.find((p) => p.id === id);
}

export const CUSTOM_PALETTE_ID = "custom";
