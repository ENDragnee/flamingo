"use client";

import { usePathname } from "next/navigation";
import { screenForPath } from "@/shared/staff-navigation";

/** The top bar's title and one-line description, for the screen the path belongs to. */
export function ScreenTitle() {
  const screen = screenForPath(usePathname());
  if (!screen) return <div />;
  return (
    <div>
      <h1 className="text-xl font-extrabold min-[860px]:text-2xl">{screen.label}</h1>
      <p className="mt-0.5 hidden text-sm text-muted-foreground min-[860px]:block">
        {screen.description}
      </p>
    </div>
  );
}
