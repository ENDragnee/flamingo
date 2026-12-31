"use client";

import { useLayoutEffect } from "react";
import {
  applyTheme,
  chosenTheme,
  DEVICE_THEME_SCRIPT,
  resolveTheme,
  subscribeToSystemTheme,
  systemPrefersDark,
} from "@/shared/theme";

/**
 * The guests' pages follow the device's light or dark setting (EPIC-08/D22),
 * also in a browser where staff chose a theme with the toggle: they see the
 * pages as a guest does (D20). The root layout's `ThemeScript` applies that
 * choice first; this comes after it, before anything is drawn. Leaving for a
 * staff page puts the choice back.
 */
export function DeviceTheme() {
  useLayoutEffect(() => {
    const follow = () => applyTheme(resolveTheme(null, systemPrefersDark()));
    follow();
    const stop = subscribeToSystemTheme(follow);
    return () => {
      stop();
      applyTheme(resolveTheme(chosenTheme(), systemPrefersDark()));
    };
  }, []);

  return (
    // As in `ThemeScript`: a script only in the server's HTML.
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: DEVICE_THEME_SCRIPT }}
    />
  );
}
