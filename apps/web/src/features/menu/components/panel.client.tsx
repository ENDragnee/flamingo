"use client";

import { Button } from "@waldo/ui/components/button";
import { useEffect, useRef, type ReactNode } from "react";

interface PanelProps {
  title: string;
  label: string;
  onClose: () => void;
  children: ReactNode;
}

/** The form beside the list; above it where there is no room, so opening moves focus there. */
export function Panel({ title, label, onClose, children }: PanelProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section
      aria-label={label}
      className="flex flex-col gap-5 rounded-lg border bg-card p-5 max-[1099px]:order-first min-[1100px]:sticky min-[1100px]:top-28 min-[1100px]:max-h-[calc(100dvh-8rem)] min-[1100px]:overflow-y-auto"
    >
      <header className="flex items-center justify-between gap-2">
        <h2
          ref={heading}
          tabIndex={-1}
          className="min-w-0 scroll-mt-28 text-lg font-bold break-words outline-none"
        >
          {title}
        </h2>
        <Button type="button" variant="ghost" size="sm" onClick={onClose}>
          Close
        </Button>
      </header>
      {children}
    </section>
  );
}
