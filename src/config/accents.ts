import { hueOf, shiftHue } from "@/lib/color";

export type AccentGroup = "signature" | "solid" | "pastel" | "pride";

export interface AccentDef {
  id: string;
  label: string;
  group: AccentGroup;
  from: string;
  to: string;
  /** Optional note shown in the picker (e.g. what a flag represents). */
  note?: string;
}

/**
 * Accent library. `from`/`to` drive buttons, focus rings, charts and gradients.
 * A custom accent (any hex) is supported through `customAccent()`.
 */
export const ACCENTS: AccentDef[] = [
  // Signature
  { id: "pride", label: "Pride Haven", group: "signature", from: "#7c3aed", to: "#db2777", note: "The default violet → pink identity." },

  // Solid
  { id: "violet", label: "Violet", group: "solid", from: "#6d28d9", to: "#8b5cf6" },
  { id: "indigo", label: "Indigo", group: "solid", from: "#4338ca", to: "#6366f1" },
  { id: "blue", label: "Blue", group: "solid", from: "#1d4ed8", to: "#3b82f6" },
  { id: "cyan", label: "Cyan", group: "solid", from: "#0e7490", to: "#06b6d4" },
  { id: "teal", label: "Teal", group: "solid", from: "#0f766e", to: "#14b8a6" },
  { id: "green", label: "Green", group: "solid", from: "#15803d", to: "#22c55e" },
  { id: "lime", label: "Lime", group: "solid", from: "#4d7c0f", to: "#84cc16" },
  { id: "amber", label: "Amber", group: "solid", from: "#b45309", to: "#f59e0b" },
  { id: "orange", label: "Orange", group: "solid", from: "#c2410c", to: "#f97316" },
  { id: "red", label: "Red", group: "solid", from: "#b91c1c", to: "#ef4444" },
  { id: "rose", label: "Rose", group: "solid", from: "#be123c", to: "#f43f5e" },
  { id: "pink", label: "Pink", group: "solid", from: "#be185d", to: "#ec4899" },
  { id: "fuchsia", label: "Fuchsia", group: "solid", from: "#a21caf", to: "#d946ef" },
  { id: "slate", label: "Slate", group: "solid", from: "#334155", to: "#64748b" },
  { id: "mono", label: "Mono", group: "solid", from: "#3f3f46", to: "#a1a1aa" },

  // Pastel
  { id: "pastel-green", label: "Pastel Green", group: "pastel", from: "#86efac", to: "#4ade80" },
  { id: "pastel-blue", label: "Pastel Blue", group: "pastel", from: "#93c5fd", to: "#60a5fa" },
  { id: "pastel-yellow", label: "Pastel Yellow", group: "pastel", from: "#fde68a", to: "#fcd34d" },
  { id: "pastel-pink", label: "Pastel Pink", group: "pastel", from: "#f9a8d4", to: "#f472b6" },
  { id: "pastel-lavender", label: "Pastel Lavender", group: "pastel", from: "#c4b5fd", to: "#a78bfa" },
  { id: "pastel-mint", label: "Pastel Mint", group: "pastel", from: "#99f6e4", to: "#5eead4" },
  { id: "pastel-peach", label: "Pastel Peach", group: "pastel", from: "#fed7aa", to: "#fdba74" },
  { id: "pastel-sky", label: "Pastel Sky", group: "pastel", from: "#bae6fd", to: "#7dd3fc" },
  { id: "pastel-gold", label: "Pastel Gold", group: "pastel", from: "#f7d774", to: "#eab308" },

  // Pride / sexuality themed
  { id: "flag-lesbian", label: "Lesbian", group: "pride", from: "#d52d00", to: "#d162a4", note: "Orange → pink." },
  { id: "flag-gay", label: "Gay", group: "pride", from: "#078d70", to: "#5049cc", note: "Teal → indigo." },
  { id: "flag-bi", label: "Bisexual", group: "pride", from: "#d60270", to: "#0038a8", note: "Pink → blue." },
  { id: "flag-trans", label: "Transgender", group: "pride", from: "#5bcefa", to: "#f5a9b8", note: "Sky blue → pink." },
  { id: "flag-nonbinary", label: "Non-binary", group: "pride", from: "#fcf434", to: "#9c59d1", note: "Yellow → purple." },
  { id: "flag-pan", label: "Pansexual", group: "pride", from: "#ff218c", to: "#21b1ff", note: "Pink → cyan." },
  { id: "flag-ace", label: "Asexual", group: "pride", from: "#a3a3a3", to: "#800080", note: "Grey → purple." },
  { id: "flag-aro", label: "Aromantic", group: "pride", from: "#3da542", to: "#a8a8a8", note: "Green → grey." },
  { id: "flag-genderfluid", label: "Genderfluid", group: "pride", from: "#ff76a4", to: "#c011d7", note: "Pink → violet." },
  { id: "flag-agender", label: "Agender", group: "pride", from: "#b9b9b9", to: "#baf484", note: "Grey → green." },
  { id: "flag-demisexual", label: "Demisexual", group: "pride", from: "#2b2b2b", to: "#d0006f", note: "Black → magenta." },
  { id: "flag-polysexual", label: "Polysexual", group: "pride", from: "#f61cb9", to: "#1ce9fb", note: "Magenta → cyan." },
  { id: "flag-intersex", label: "Intersex", group: "pride", from: "#ffd800", to: "#7902aa", note: "Yellow → purple." },
  { id: "flag-progress", label: "Progress", group: "pride", from: "#000000", to: "#78d1e4", note: "Progress pride chevrons." },
  { id: "flag-rainbow", label: "Rainbow", group: "pride", from: "#e40303", to: "#732982", note: "Full spectrum sweep." },
  { id: "flag-queer", label: "Queer", group: "pride", from: "#000000", to: "#ff8eb3", note: "Chevron queer flag." },
];

export const ACCENT_GROUPS: Array<{ id: AccentGroup; label: string; description: string }> = [
  { id: "signature", label: "Signature", description: "The Pride Haven identity." },
  { id: "solid", label: "Solid colours", description: "Clean, single-hue accents." },
  { id: "pastel", label: "Pastel", description: "Soft, low-contrast pastels." },
  { id: "pride", label: "Pride & sexuality", description: "Flag-inspired gradients." },
];

export function customAccent(hex: string): AccentDef {
  // Custom accents are true two-stop gradients: derive a companion hue so
  // they behave like the signature identity and animate as a gradient.
  // Every consumer (picker preview, vars, etc.) sees the real gradient, not a single hex.
  return { id: "custom", label: "Custom", group: "signature", from: hex, to: shiftHue(hex, 28) };
}

export function findAccent(id: string): AccentDef | undefined {
  return ACCENTS.find((a) => a.id === id);
}

/**
 * True when an accent is a genuine two-hue gradient (not a subtle light/dark
 * shade of one colour). The test is a hue wheel: gradient identities (Pride
 * signature, flag accents, custom accents) span ≥14° of hue, while "solid"
 * and pastel accents stay within a single-hue neighbourhood. The UI uses this
 * to (a) mark real gradients in the picker and (b) enable the slow colour
 * shift on gradient accents — solids are never faked into gradients.
 */
export function isGradientAccent(def: AccentDef): boolean {
  const a = hueOf(def.from);
  const b = hueOf(def.to);
  const dist = Math.abs(a - b) % 360;
  const delta = Math.min(dist, 360 - dist);
  return delta >= 14;
}
