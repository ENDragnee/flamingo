"use client";

import { useEffect, useState } from "react";

/** The time, read again every 30 seconds, so "5 min ago" stays true without a refetch. */
export function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
