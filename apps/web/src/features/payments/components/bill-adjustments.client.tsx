"use client";

import type { Adjustment, BillPayment } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { useId } from "react";
import { useBillLines } from "../hooks/use-payment";
import { adjustmentText, namesLines } from "../view-models/adjustments";

interface BillAdjustmentsProps {
  payment: BillPayment;
  pending: boolean;
  /** `null` once they can no longer change. */
  onRemove: ((adjustment: Adjustment) => void) | null;
}

/** The bill's discounts and free items: what each takes off, why, who asked, and whether it waits. */
export function BillAdjustments({ payment, pending, onRemove }: BillAdjustmentsProps) {
  const { bill, adjustments } = payment;
  const { lines } = useBillLines(bill.id, namesLines(payment));
  const id = useId();
  if (adjustments.length === 0) return null;

  return (
    <section aria-labelledby={id} className="flex flex-col gap-2">
      <h3 id={id} className="font-semibold">
        On this bill
      </h3>
      <ul aria-labelledby={id} className="flex flex-col gap-2">
        {adjustments.map((adjustment) => {
          const text = adjustmentText(adjustment, lines);
          const applied = adjustment.status === "applied";
          return (
            <li
              key={adjustment.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border px-3 py-2"
            >
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-semibold break-words">{text}</p>
                <p className="text-sm break-words text-muted-foreground">
                  {adjustment.reason} · {adjustment.requestedBy.name}
                </p>
              </div>{" "}
              {applied ? (
                <>
                  <Badge tone="ready">Applied</Badge>{" "}
                  <Money amount={santim(-adjustment.amount)} className="font-semibold" />
                </>
              ) : (
                <Badge tone="waiting">Waiting for admin approval</Badge>
              )}{" "}
              {onRemove && (
                <Button
                  type="button"
                  variant="ghost"
                  // Not `disabled`, which would drop the keyboard's focus.
                  aria-disabled={pending}
                  onClick={() => {
                    if (!pending) onRemove(adjustment);
                  }}
                >
                  Remove <span className="sr-only">{text}</span>
                </Button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
