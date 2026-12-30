import type { RoundItem } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { lineName } from "./serves";

/** What is in a round that can't be changed: quantity, name, note and amount per line. */
export function RoundLines({ items }: { items: readonly RoundItem[] }) {
  return (
    <ul className="flex flex-col gap-1.5">
      {items.map((line) => (
        <li key={line.id} className="flex items-baseline justify-between gap-3">
          <span className="min-w-0 break-words">
            <b>{line.quantity}×</b> {lineName(line)}
            {line.note && <span className="block text-sm text-muted-foreground">{line.note}</span>}
          </span>
          <Money
            amount={santim(line.unitPrice * line.quantity)}
            className="text-muted-foreground"
          />
        </li>
      ))}
    </ul>
  );
}
