"use client";

import { useLayoutEffect } from "react";
import {
  applyTheme,
  chosenTheme,
  resolveTheme,
  subscribeToSystemTheme,
  systemPrefersDark,
  THEME_SCRIPT,
} from "./theme";

/**
 * Sets the theme before first paint (Next's "preventing flash before
 * hydration" guide). Place it in the root layout's <head>.
 *
 * The script is `text/javascript` only in the server HTML, so React does not
 * warn about rendering a script in the browser. After hydration the theme is
 * applied again, because React's development remount clears attributes on
 * <html>, and it follows the device's setting while nothing has been chosen.
 */
export function ThemeScript() {
  useLayoutEffect(() => {
    const follow = () => applyTheme(resolveTheme(chosenTheme(), systemPrefersDark()));
    follow();
    return subscribeToSystemTheme(() => {
      if (!chosenTheme()) follow();
    });
  }, []);

  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }}
    />
  );
}
