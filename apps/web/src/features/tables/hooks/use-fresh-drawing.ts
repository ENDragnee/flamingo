"use client";

import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useLayoutEffect, useState } from "react";

/**
 * Whether the codes on the page may be shown and printed. Next keeps a page
 * that is left and shows it again as it was, so on the way back a code that
 * was replaced meanwhile would be printed. The old drawing (`drawnAt`) is held
 * back then, until the server has drawn the codes again.
 */
export function useFreshDrawing(drawnAt: string): boolean {
  const router = useRouter();
  const [old, setOld] = useState<string | null>(null);

  const leave = useEffectEvent(() => setOld(drawnAt));
  useLayoutEffect(() => () => leave(), []);

  const comeBack = useEffectEvent(() => {
    if (old === drawnAt) router.refresh();
  });
  useEffect(() => comeBack(), []);

  return old !== drawnAt;
}
