"use client";

import { cn } from "@waldo/ui/lib/utils";

interface CategoryChipsProps {
  categories: readonly { id: string; name: string }[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  className?: string;
  /** The chosen chip's colours: those of the screen's role. */
  selectedClassName: string;
}

/** "All" and one button per category, of which one is chosen. */
export function CategoryChips({
  categories,
  selectedId,
  onSelect,
  className,
  selectedClassName,
}: CategoryChipsProps) {
  return (
    <fieldset className={cn("flex flex-wrap gap-2", className)}>
      <legend className="sr-only">Category</legend>
      {[{ id: null, name: "All" }, ...categories].map(({ id, name }) => (
        <button
          key={id ?? "all"}
          type="button"
          aria-pressed={id === selectedId}
          onClick={() => onSelect(id)}
          className={cn(
            "min-h-10 shrink-0 rounded-md border px-3.5 font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring",
            id === selectedId
              ? selectedClassName
              : "bg-card text-muted-foreground hover:text-foreground",
          )}
        >
          {name}
        </button>
      ))}
    </fieldset>
  );
}
