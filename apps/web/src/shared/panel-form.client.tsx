"use client";

import { Button } from "@waldo/ui/components/button";
import { Label } from "@waldo/ui/components/label";
import { cn } from "@waldo/ui/lib/utils";
import { useEffect, useRef, type ReactNode } from "react";

/** The main button on admin's business setup screens, in their tone. */
export const SETUP_BUTTON_CLASSES =
  "bg-role-stock text-on-tone hover:bg-role-stock hover:brightness-110";

export const SELECT_CLASSES =
  "min-h-11 w-full rounded-md border border-input bg-card px-3 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:border-destructive";

interface FieldProps {
  id: string;
  label: string;
  error: string | undefined;
  className?: string;
  children: ReactNode;
}

/** A label, its control and the message under it; the control is named by `id`. */
export function Field({ id, label, error, className, children }: FieldProps) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      {children}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}

export const invalid = (id: string, error: string | undefined) =>
  error ? { "aria-invalid": true, "aria-describedby": `${id}-error` } : {};

/** What became of a save: done, or refused. */
export function Outcome({ done, refusal }: { done: string | null; refusal: string | null }) {
  return (
    <>
      <output className="text-sm font-semibold text-ready">{done}</output>
      <p role="alert" className="text-sm font-medium text-destructive">
        {refusal}
      </p>
    </>
  );
}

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
