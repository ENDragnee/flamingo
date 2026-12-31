"use client";

import { buttonVariants } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import Link from "next/link";
import type { ReactNode } from "react";

/** A link drawn as a button: to a page, to a place on this one, or a `tel:` number. */
export function ButtonLink({
  href,
  variant,
  className,
  children,
}: {
  href: string;
  variant?: "default" | "outline";
  className?: string;
  children: ReactNode;
}) {
  // `cn` settles classes that clash: the outline's border over the base's clear one.
  const classes = cn(buttonVariants({ variant, className }));
  return href.startsWith("/") ? (
    <Link href={href} className={classes}>
      {children}
    </Link>
  ) : (
    <a href={href} className={classes}>
      {children}
    </a>
  );
}
