import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useId, type ReactNode } from "react";

interface PartProps {
  title: string;
  /** Beside the title. */
  action?: ReactNode;
  className?: string;
  children: ReactNode;
}

/** One part of the reports, under its title. */
export function Part({ title, action, className, children }: PartProps) {
  const id = useId();
  return (
    <section
      aria-labelledby={id}
      className={cn("min-w-0 rounded-lg border bg-card p-4", className)}
    >
      <header className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <h2 id={id} className="font-bold">
          {title}
        </h2>
        {action}
      </header>
      {children}
    </section>
  );
}

/** Why something can't be shown, with "Try again" when that may help. */
export function Failed({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="flex flex-col items-start gap-3 rounded-lg border bg-card p-5">
      <p role="alert" className="font-medium text-destructive">
        {message}
      </p>
      {onRetry && (
        <Button type="button" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

interface FigureTableProps {
  /** Names the table. */
  label: string;
  /** The first is what a row is about; the others are figures. */
  columns: readonly string[];
  rows: readonly { key: string; name: ReactNode; figures: readonly ReactNode[] }[];
  /** Said when there is no row. */
  empty: string;
}

/** Figures by name. Its rows stay in the API's order. */
export function FigureTable({ label, columns, rows, empty }: FigureTableProps) {
  if (rows.length === 0) return <p className="py-2 text-muted-foreground">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table aria-label={label} className="w-full border-collapse">
        <thead>
          <tr className="border-b text-sm text-muted-foreground">
            {columns.map((column, at) => (
              <th
                key={column}
                scope="col"
                className={cn("py-2 font-semibold", at === 0 ? "text-left" : "pl-3 text-right")}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map(({ key, name, figures }) => (
            <tr key={key}>
              <th scope="row" className="py-2 text-left font-semibold break-words">
                {name}
              </th>
              {figures.map((figure, at) => (
                <td key={columns[at + 1]} className="py-2 pl-3 text-right tabular-nums">
                  {figure}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
