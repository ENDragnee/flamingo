"use client";

import { cn } from "@waldo/ui/lib/utils";

interface ChipsProps<T extends string> {
  /** What is being chosen, for screen readers. */
  legend: string;
  options: readonly { value: T; label: string; count?: number | string | undefined }[];
  selected: T;
  onSelect: (value: T) => void;
}

/** A row of buttons, one of them chosen, each with its count, or what it comes to, if it has one. */
export function Chips<T extends string>({ legend, options, selected, onSelect }: ChipsProps<T>) {
  return (
    <fieldset className="flex flex-wrap gap-2">
      <legend className="sr-only">{legend}</legend>
      {options.map(({ value, label, count }) => (
        <button
          key={value}
          type="button"
          aria-pressed={value === selected}
          onClick={() => onSelect(value)}
          className={cn(
            "min-h-11 shrink-0 rounded-md border px-3.5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
            value === selected
              ? "border-role-front-desk bg-role-front-desk text-on-tone"
              : "bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {/* The space is outside the span: at its start, some would read "Today4". */}
          {label} {count !== undefined && <span className="font-normal">{count}</span>}
        </button>
      ))}
    </fieldset>
  );
}
