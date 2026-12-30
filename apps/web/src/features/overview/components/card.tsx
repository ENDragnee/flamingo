import { Badge } from "@waldo/ui/components/badge";
import { cn } from "@waldo/ui/lib/utils";
import { useId, type ReactNode } from "react";

interface CardProps {
  title: string;
  /** The heading's colour. */
  tone?: string;
  /** `Figure`s. */
  children: ReactNode;
}

/** One part of the venue with its figures. */
export function Card({ title, tone, children }: CardProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-lg border bg-card p-4">
      <h2 id={id} className={cn("mb-2 font-bold", tone)}>
        {title}
      </h2>
      <dl className="flex flex-col gap-1.5">{children}</dl>
    </section>
  );
}

interface FigureProps {
  label: string;
  /** How many of them are late; said only when some are. */
  late?: number;
  lateWord?: string;
  children: ReactNode;
}

/** One line of a card. */
export const Figure = ({ label, late = 0, lateWord, children }: FigureProps) => (
  <div className="flex items-baseline justify-between gap-3">
    <dt className="min-w-0 text-muted-foreground">{label}</dt>{" "}
    <dd className="flex flex-wrap items-baseline justify-end gap-x-2 text-right font-semibold tabular-nums">
      {late > 0 && (
        <Badge tone="trouble">
          {late} {lateWord}
        </Badge>
      )}{" "}
      <span>{children}</span>
    </dd>
  </div>
);
