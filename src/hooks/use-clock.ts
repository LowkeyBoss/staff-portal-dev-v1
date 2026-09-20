"use client";

import { useEffect, useState } from "react";

/**
 * Ticking clock that returns the current local time, re-rendering at the start
 * of each new minute. Uses the browser's locale/timezone via Date. Aligns the
 * interval to the minute boundary so the displayed time flips exactly when the
 * real minute changes.
 */
export function useMinuteClock(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(new Date());
      // Schedule the next tick for the next minute boundary (+small buffer).
      timeout = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    };
    timeout = setTimeout(tick, 60_000 - (Date.now() % 60_000) + 50);
    return () => clearTimeout(timeout);
  }, []);
  return now;
}
