"use client";

import { useEffect, useState } from "react";

/**
 * The time, read again every 30 seconds, so "5 min ago" stays true without a
 * refetch. Next keeps a screen someone has left, hidden and with its effects
 * stopped, so the clock is also read when it is shown again.
 */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const read = () => setNow(Date.now());
    read();
    const timer = setInterval(read, 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
