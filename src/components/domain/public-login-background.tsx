"use client";

import { useEffect, useState } from "react";
import { LOGIN_BACKGROUND, pickLoginBackground } from "@/config/login-background";
import { cn } from "@/lib/utils";

/** Public-only backdrop. Its image, scrim and optional aurora come exclusively
 * from the predefined login configuration, never from dashboard appearance. */
export function PublicLoginBackground() {
  const [image, setImage] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const chosen = pickLoginBackground();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Pick the rotating public image only in the browser.
    setImage(chosen);
    if (!chosen) return;
    let active = true;
    const img = new window.Image();
    img.onload = () => { if (active) setLoaded(true); };
    img.src = chosen;
    return () => { active = false; img.onload = null; };
  }, []);

  return (
    <>
      {image && (
        <div className="pointer-events-none fixed inset-0 -z-20 overflow-hidden bg-[#f4f3fb] dark:bg-[#0a0912]" aria-hidden data-public-login-image={image}>
          {/* The image is static; only its initial load fades in. */}
          <div
            className={cn("absolute inset-0 bg-cover bg-center transition-opacity duration-[1200ms] motion-reduce:transition-none", loaded ? "opacity-100" : "opacity-0")}
            style={{ backgroundImage: `url(${image})`, filter: LOGIN_BACKGROUND.blur ? `blur(${LOGIN_BACKGROUND.blur}px)` : undefined }}
          />
          <div className="absolute inset-0 bg-[#f4f3fb] dark:bg-[#0a0912]" style={{ opacity: LOGIN_BACKGROUND.scrim / 100 }} />
          <div className="absolute inset-0 bg-gradient-to-r from-[#f4f3fb]/70 via-transparent to-[#f4f3fb]/85 dark:from-[#0a0912]/70 dark:to-[#0a0912]/85" />
        </div>
      )}
      {LOGIN_BACKGROUND.showAurora && (
        <div className="pointer-events-none fixed inset-0 -z-10 overflow-hidden" aria-hidden data-public-login-aurora>
          <span className="absolute -left-[20vw] -top-[30vh] h-[80vmax] w-[80vmax] rounded-full blur-[90px] animate-float-slow motion-reduce:animate-none" style={{ background: "radial-gradient(circle, #8b5cf677, transparent 65%)" }} />
          <span className="absolute -right-[18vw] top-[10vh] h-[65vmax] w-[65vmax] rounded-full blur-[95px] animate-drift motion-reduce:animate-none" style={{ background: "radial-gradient(circle, #d946ef55, transparent 65%)" }} />
          <span className="absolute bottom-[-40vh] left-[20vw] h-[65vmax] w-[65vmax] rounded-full blur-[85px] animate-float motion-reduce:animate-none" style={{ background: "radial-gradient(circle, #22d3ee55, transparent 65%)" }} />
        </div>
      )}
    </>
  );
}
