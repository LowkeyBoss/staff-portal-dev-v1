/**
 * ============================================================================
 *  Login screen background — controlled here, applies to everyone.
 * ============================================================================
 *  mode:
 *   - "default"  → the animated Pride Haven gradient (no imagery)
 *   - "custom"   → one fixed image (`custom`)
 *   - "rotating" → a different image from `images` each time the page is opened
 *
 *  Sources may be remote URLs **or** files in `public/` (e.g. "/backgrounds/haven.jpg").
 * ============================================================================
 */
export type LoginBackgroundMode = "default" | "custom" | "rotating";

export interface LoginBackgroundConfig {
  mode: LoginBackgroundMode;
  /** Used when mode = "custom". */
  custom: string;
  /** Pool used when mode = "rotating". A random entry is chosen per page load. */
  images: string[];
  /** Darkening overlay so the form stays readable, 0–100. */
  scrim: number;
  /** Background blur in px. */
  blur: number;
  /** Slow Ken-Burns drift on the image. */
  animate: boolean;
  /** Keep the animated colour blobs layered over the image. */
  showAurora: boolean;
}

export const LOGIN_BACKGROUND: LoginBackgroundConfig = {
  mode: "rotating",
  custom: "",
  images: [
    "https://i.pinimg.com/736x/03/4d/56/034d56f722868cae7ad30286fce17e9b.jpg",
    "https://i.pinimg.com/736x/1a/5f/b4/1a5fb4f88745a798c1ca8f7e8b13dadc.jpg",
    "https://i.pinimg.com/1200x/88/93/cf/8893cfc20941a9a052617f276d13cc45.jpg",
    "https://i.pinimg.com/1200x/4d/b6/01/4db601f2c13e8e830b5d13e45a9e86c1.jpg",
  ],
  scrim: 58,
  blur: 0,
  animate: true,
  showAurora: true,
};

/** Resolves which image (if any) the login screen should show for this page load. */
export function pickLoginBackground(config: LoginBackgroundConfig = LOGIN_BACKGROUND): string | null {
  if (config.mode === "custom") return config.custom || null;
  if (config.mode === "rotating") {
    const pool = config.images.filter(Boolean);
    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)]!;
  }
  return null;
}
