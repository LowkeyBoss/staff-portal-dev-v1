/**
 * Dashboard background library. Backgrounds are rendered by `<AmbientBackground />`
 * from a handful of layered gradient/animation primitives, or from a custom image URL.
 */
export type BackgroundGroup = "ambient" | "static" | "pride" | "custom";

export interface BackgroundLayer {
  /** CSS background image (gradients allowed). */
  image: string;
  /** Blob size in vmax. */
  size?: number;
  position?: string;
  animate?: "float" | "float-slow" | "drift" | "pulse" | "spin-slow";
  delay?: string;
  opacity?: number;
}

export interface BackgroundDef {
  id: string;
  label: string;
  group: BackgroundGroup;
  description: string;
  animated: boolean;
  layers: BackgroundLayer[];
  /** Extra overlay (grid, noise, vignette). */
  overlay?: "grid" | "dots" | "vignette" | "noise" | "none";
}

export const BACKGROUND_GROUPS: Array<{ id: BackgroundGroup; label: string }> = [
  { id: "ambient", label: "Animated" },
  { id: "static", label: "Static" },
  { id: "pride", label: "Pride & sexuality" },
  { id: "custom", label: "Custom image" },
];

const blob = (colour: string, position: string, size: number, animate?: BackgroundLayer["animate"], opacity = 1, delay?: string): BackgroundLayer => ({
  image: `radial-gradient(circle at 50% 50%, ${colour} 0%, transparent 68%)`,
  size,
  position,
  animate,
  opacity,
  delay,
});

export const BACKGROUNDS: BackgroundDef[] = [
  {
    id: "aurora",
    label: "Aurora",
    group: "ambient",
    description: "The default drifting violet, pink and cyan lights.",
    animated: true,
    layers: [
      blob("color-mix(in oklab, var(--brand-from) 70%, transparent)", "-10% -15%", 55, "float"),
      blob("color-mix(in oklab, var(--brand-to) 65%, transparent)", "115% 20%", 50, "float-slow"),
      blob("#22d3ee", "25% 120%", 45, "float", 0.8, "-8s"),
    ],
    overlay: "none",
  },
  {
    id: "sunset",
    label: "Sunset",
    group: "ambient",
    description: "Slow-moving warm gradients.",
    animated: true,
    layers: [
      blob("#f97316", "-5% 10%", 55, "float-slow"),
      blob("#ec4899", "105% 5%", 50, "float"),
      blob("#a855f7", "40% 110%", 48, "drift", 0.9, "-4s"),
    ],
  },
  {
    id: "ocean",
    label: "Ocean",
    group: "ambient",
    description: "Cool currents of blue and teal.",
    animated: true,
    layers: [
      blob("#0ea5e9", "-10% 0%", 58, "drift"),
      blob("#14b8a6", "100% 40%", 50, "float-slow"),
      blob("#3b82f6", "30% 110%", 45, "float", 0.85, "-6s"),
    ],
  },
  {
    id: "nebula",
    label: "Nebula",
    group: "ambient",
    description: "Deep space with a slow pulse.",
    animated: true,
    layers: [
      blob("#7c3aed", "10% -10%", 60, "pulse"),
      blob("#db2777", "90% 60%", 45, "float-slow", 0.8),
      blob("#22d3ee", "50% 100%", 40, "pulse", 0.6, "-5s"),
    ],
    overlay: "vignette",
  },
  {
    id: "waves",
    label: "Waves",
    group: "ambient",
    description: "Layered translucent wave bands.",
    animated: true,
    layers: [
      { image: "repeating-linear-gradient(115deg, color-mix(in oklab, var(--brand-from) 22%, transparent) 0 2px, transparent 2px 26px)", size: 120, position: "-10% -10%", animate: "drift", opacity: 0.5 },
      blob("color-mix(in oklab, var(--brand-to) 55%, transparent)", "80% 80%", 55, "float-slow", 0.7),
    ],
  },
  {
    id: "mesh",
    label: "Mesh",
    group: "static",
    description: "A calm static mesh gradient.",
    animated: false,
    layers: [
      { image: "radial-gradient(at 15% 15%, color-mix(in oklab, var(--brand-from) 45%, transparent) 0, transparent 55%), radial-gradient(at 85% 25%, color-mix(in oklab, var(--brand-to) 40%, transparent) 0, transparent 55%), radial-gradient(at 45% 90%, #22d3ee33 0, transparent 55%)" },
    ],
  },
  {
    id: "grid",
    label: "Grid",
    group: "static",
    description: "Precise engineering grid with a soft glow.",
    animated: false,
    layers: [
      { image: "linear-gradient(color-mix(in oklab, var(--text) 8%, transparent) 1px, transparent 1px), linear-gradient(90deg, color-mix(in oklab, var(--text) 8%, transparent) 1px, transparent 1px)", size: 100, position: "0 0", opacity: 0.6 },
      blob("color-mix(in oklab, var(--brand-from) 40%, transparent)", "60% -10%", 50, undefined, 0.6),
    ],
    overlay: "grid",
  },
  {
    id: "dots",
    label: "Dots",
    group: "static",
    description: "Minimal dotted texture.",
    animated: false,
    layers: [{ image: "radial-gradient(color-mix(in oklab, var(--text) 14%, transparent) 1px, transparent 1px)", size: 100, position: "0 0", opacity: 0.5 }],
    overlay: "dots",
  },
  {
    id: "plain",
    label: "Plain",
    group: "static",
    description: "No background. Maximum performance and focus.",
    animated: false,
    layers: [],
    overlay: "none",
  },
  {
    id: "pride-spectrum",
    label: "Pride Spectrum",
    group: "pride",
    description: "Slow drifting rainbow lights.",
    animated: true,
    layers: [
      blob("#e40303", "-10% -5%", 45, "float"),
      blob("#ff8c00", "30% -15%", 40, "float-slow", 0.9),
      blob("#ffed00", "70% 5%", 40, "drift", 0.85, "-3s"),
      blob("#008026", "100% 50%", 45, "float", 0.9, "-6s"),
      blob("#004dff", "60% 110%", 45, "float-slow", 0.9, "-9s"),
      blob("#750787", "10% 100%", 45, "drift", 0.9, "-12s"),
    ],
  },
  {
    id: "pride-trans",
    label: "Transgender",
    group: "pride",
    description: "Sky blue, pink and white.",
    animated: true,
    layers: [blob("#5bcefa", "-5% 0%", 55, "float"), blob("#f5a9b8", "100% 30%", 50, "float-slow"), blob("#ffffff", "40% 110%", 40, "drift", 0.5, "-5s")],
  },
  {
    id: "pride-lesbian",
    label: "Lesbian",
    group: "pride",
    description: "Oranges, pinks and white.",
    animated: true,
    layers: [blob("#d52d00", "-5% 0%", 50, "float"), blob("#ff9a56", "45% -10%", 42, "float-slow", 0.9), blob("#d162a4", "100% 60%", 50, "drift", 0.9, "-6s")],
  },
  {
    id: "pride-bi",
    label: "Bisexual",
    group: "pride",
    description: "Pink, purple and blue.",
    animated: true,
    layers: [blob("#d60270", "-5% 10%", 52, "float"), blob("#9b4f96", "50% 50%", 45, "pulse", 0.8), blob("#0038a8", "100% 80%", 52, "float-slow", 0.9, "-7s")],
  },
  {
    id: "pride-nonbinary",
    label: "Non-binary",
    group: "pride",
    description: "Yellow, white, purple and black.",
    animated: true,
    layers: [blob("#fcf434", "0% -5%", 45, "float", 0.75), blob("#9c59d1", "95% 40%", 50, "float-slow"), blob("#2c2c2c", "40% 110%", 45, "drift", 0.5, "-4s")],
  },
  {
    id: "pride-pan",
    label: "Pansexual",
    group: "pride",
    description: "Pink, yellow and cyan.",
    animated: true,
    layers: [blob("#ff218c", "-5% 5%", 50, "float"), blob("#ffed00", "50% 100%", 42, "pulse", 0.7), blob("#21b1ff", "100% 10%", 50, "float-slow", 0.9, "-6s")],
  },
  {
    id: "pride-ace",
    label: "Asexual",
    group: "pride",
    description: "Black, grey, white and purple.",
    animated: false,
    layers: [blob("#800080", "10% 10%", 50, undefined, 0.8), blob("#a3a3a3", "90% 70%", 45, undefined, 0.5)],
  },
  {
    id: "custom",
    label: "Custom image",
    group: "custom",
    description: "Use your own image URL or uploaded file.",
    animated: false,
    layers: [],
    overlay: "none",
  },
];

/* Curated image presets live alongside the original gradient definitions, not
 * in the user's upload library. Their stable IDs are stored in backgroundId;
 * the image URL is resolved here, so a selection never duplicates the asset in
 * appearance JSON or depends on a separate rendering pipeline. */
export interface LibraryBackground {
  id: string;
  label: string;
  description: string;
  image: string;
}

export const LIBRARY_BACKGROUNDS: readonly LibraryBackground[] = [
  { id: "library-anime-cat-wallpaper", label: "Anime Cat Wallpaper", description: "Two cats at a table covered in blueprints, looking toward the viewer.", image: "https://i.pinimg.com/1200x/bd/90/a6/bd90a6c8ea07dc7390e461b655a8b1c6.jpg" },
  { id: "library-cat-art", label: "Cat Art", description: "Five cats on a ledge watching birds cross a cloudy sky.", image: "https://i.pinimg.com/1200x/ae/b1/d2/aeb1d2d560705a8f7620b34c35966999.jpg" },
  { id: "library-amy", label: "Amy", description: "Pixel-art-inspired Amy from Sonic, smiling beside a picnic basket in a scenic setting.", image: "https://i.pinimg.com/1200x/59/2a/55/592a5532986b30c081b0640764944518.jpg" },
  { id: "library-adventure-time", label: "Adventure Time", description: "Finn, Jake and BMO together on a boat beneath the night sky.", image: "https://i.pinimg.com/1200x/e3/d1/b5/e3d1b59477b20d63c0a75db5b0c24127.jpg" },
  { id: "library-adventure-time-sunset", label: "Adventure Time: Sunset", description: "Finn, Jake and BMO looking out toward the sunset.", image: "https://i.pinimg.com/1200x/be/de/dc/bededc00fac939c0046488060d15d1e4.jpg" },
  { id: "library-sonic-shadow", label: "Sonic & Shadow", description: "Sonic and Shadow getting increasingly competitive over video games.", image: "https://i.pinimg.com/1200x/1c/02/2c/1c022cb5c0a35e7e8e9288b3a8fbbbde.jpg" },
  { id: "library-sleep-cuddles", label: "Sleep Cuddles", description: "Anime-style scene of two people asleep in bed with a monkey plush nearby.", image: "https://i.pinimg.com/1200x/bc/c9/f6/bcc9f6beb131c3d6a673d1663f4c3d4b.jpg" },
  { id: "library-sailor-moon", label: "Sailor Moon", description: "Pastel artwork of Sailor Moon facing the viewer.", image: "https://i.pinimg.com/1200x/24/20/33/242033c6394228a538ab6c6e73a4b714.jpg" },
  { id: "library-in-the-pool", label: "In the Pool", description: "Reze from Chainsaw Man smiling and pointing from a pool, in a film-inspired scene.", image: "https://i.pinimg.com/1200x/52/f9/9c/52f99cd9821f3489b1b61649604fd947.jpg" },
  { id: "library-reze-tongue-out", label: "Reze: Tongue Out", description: "Playful artwork of Reze from Chainsaw Man sticking out her tongue.", image: "https://i.pinimg.com/736x/56/d1/ac/56d1acb2593616e93bc0887fc9c0ab95.jpg" },
  { id: "library-reze-flower-mirror", label: "Reze: Flower & Broken Mirror", description: "Reze with a flower in her mouth beside a broken-mirror composition.", image: "https://i.pinimg.com/736x/03/41/55/034155da2c2c89482296959aad4583ad.jpg" },
  { id: "library-reze-guitar", label: "Reze: Guitar", description: "Reze from Chainsaw Man in a guitar-themed composition.", image: "https://i.pinimg.com/1200x/5d/90/35/5d9035fee91c755cfac6858530b87cba.jpg" },
  { id: "library-bakugou", label: "Bakugou", description: "Bakugou from My Hero Academia looking toward the viewer after a battle.", image: "https://i.pinimg.com/736x/18/9b/56/189b5631f265f73bae0265de0e0cb8ce.jpg" },
  { id: "library-bakugou-smile", label: "Bakugou: Smile", description: "Bakugou from My Hero Academia smiling in his room.", image: "https://i.pinimg.com/736x/14/02/59/140259e2d7ad7ac443c4474bda91375d.jpg" },
  { id: "library-chainsaw-man", label: "Chainsaw Man", description: "Denji and Aki from Chainsaw Man dragging Power along.", image: "https://i.pinimg.com/1200x/7a/9a/22/7a9a22e584b8f787f384bbc3aee99dcc.jpg" },
  { id: "library-frieren", label: "Frieren", description: "Frieren and Himmel sitting together in a peaceful scene.", image: "https://i.pinimg.com/1200x/d8/bb/e6/d8bbe63666c32d46eef9a453fb01eab7.jpg" },
];

export function findLibraryBackground(id: string): LibraryBackground | undefined {
  return LIBRARY_BACKGROUNDS.find((background) => background.id === id);
}

export interface BackgroundEffects {
  /** Gaussian blur applied to the background layers, in px. */
  blur: number;
  /** Overall opacity of the background, 0–100. */
  opacity: number;
  /** Saturation boost, 0–200. */
  saturation: number;
  /** Animation speed multiplier, 0 (paused) – 200. */
  speed: number;
  /** Darkening/scrim over the background for readability, 0–100. */
  scrim: number;
  /** Extra vignette in the corners. */
  vignette: boolean;
  /** Parallax drift on scroll. */
  parallax: boolean;
}

export const DEFAULT_EFFECTS: BackgroundEffects = { blur: 120, opacity: 100, saturation: 100, speed: 100, scrim: 0, vignette: false, parallax: false };

export function findBackground(id: string): BackgroundDef | undefined {
  return BACKGROUNDS.find((b) => b.id === id);
}
