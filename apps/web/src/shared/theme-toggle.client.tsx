"use client";

import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useSyncExternalStore } from "react";
import { chooseTheme, currentTheme, subscribeToTheme } from "./theme";

const ICON_CLASSES =
  "size-[18px] fill-none stroke-current [stroke-linecap:round] [stroke-linejoin:round] [stroke-width:1.8]";

/**
 * Switches between the light and dark themes and remembers the choice.
 *
 * The icon is picked with CSS (`dark:`), so it is right on first paint; the
 * pressed state and tooltip are read after hydration, as the server cannot
 * know them.
 */
export function ThemeToggle({ className }: { className?: string }) {
  const theme = useSyncExternalStore(subscribeToTheme, currentTheme, () => null);

  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label="Dark theme"
      aria-pressed={theme === null ? undefined : theme === "dark"}
      title={
        theme === null
          ? undefined
          : theme === "dark"
            ? "Switch to the light theme"
            : "Switch to the dark theme"
      }
      onClick={() => chooseTheme(currentTheme() === "dark" ? "light" : "dark")}
      className={cn("px-2", className)}
    >
      {/* A moon in the light theme, a sun in the dark one. */}
      <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(ICON_CLASSES, "dark:hidden")}>
        <path d="M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z" />
      </svg>
      <svg viewBox="0 0 24 24" aria-hidden="true" className={cn(ICON_CLASSES, "hidden dark:block")}>
        <path d="M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
      </svg>
    </Button>
  );
}
