"use client";

import type { BillPart, BillPayment } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { useId } from "react";
import { useBillLines } from "../hooks/use-payment";
import { isPayable } from "../view-models/payments";
import { partItems } from "../view-models/split";

interface BillPartsProps {
  payment: BillPayment;
  /** The part being paid; `null` while none can be. */
  chosen: string | null;
  onChoose: (partId: string) => void;
}

/** The parts of a split bill: what each comes to, which are paid, and which one is being paid. */
export function BillParts({ payment, chosen, onChoose }: BillPartsProps) {
  const { bill, parts } = payment;
  const { lines } = useBillLines(
    bill.id,
    parts.some(({ mode }) => mode === "by_item"),
  );
  const id = useId();
  const due = parts.filter(({ status }) => status === "due").length;

  const contents = (part: BillPart) => {
    const items = partItems(part, lines ?? []);
    return (
      <>
        <span className="min-w-0 flex-1">
          <span className="font-semibold">
            Part {part.index} of {parts.length}
          </span>{" "}
          {items && (
            <span className="block text-sm break-words text-muted-foreground">{items}</span>
          )}
        </span>{" "}
        <Money amount={santim(part.amountDue)} className="font-semibold" />{" "}
        {part.status === "paid" ? (
          <Badge tone="ready">Paid</Badge>
        ) : part.pendingCharge ? (
          <Badge tone="preparing">Waiting for the guest</Badge>
        ) : (
          <Badge tone="waiting">Due</Badge>
        )}
      </>
    );
  };
  const row = "flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2";

  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-semibold">
        {due > 0 ? `${due} of ${parts.length} parts due` : `All ${parts.length} parts are paid`}
      </h3>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {parts.map((part) => (
          <li key={part.id}>
            {chosen !== null && isPayable(part) ? (
              <label
                className={`${row} cursor-pointer bg-card has-checked:border-primary has-checked:bg-accent has-focus-visible:ring-2 has-focus-visible:ring-ring`}
              >
                <input
                  type="radio"
                  name={`${id}-part`}
                  className="size-4 shrink-0 accent-primary"
                  checked={part.id === chosen}
                  onChange={() => onChoose(part.id)}
                />{" "}
                {contents(part)}
              </label>
            ) : (
              <div className={row}>{contents(part)}</div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
