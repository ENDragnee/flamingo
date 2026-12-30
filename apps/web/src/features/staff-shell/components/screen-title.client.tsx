"use client";

import { usePathname } from "next/navigation";
import { titleForPath } from "@/shared/staff-navigation";

/** The top bar's title and one-line description, for the screen at the path. */
export function ScreenTitle() {
  const title = titleForPath(usePathname());
  if (!title) return <div />;
  return (
    <div>
      <h1 className="text-xl font-extrabold min-[860px]:text-2xl">{title.label}</h1>
      <p className="mt-0.5 hidden text-sm text-muted-foreground min-[860px]:block">
        {title.description}
      </p>
    </div>
  );
}
