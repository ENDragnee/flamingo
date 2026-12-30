"use client";

import type { DayMethodTotal } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import type { ReactNode } from "react";
import { drawerText, METHOD_LABEL } from "../view-models/day-close";

/** What the day took by method, in the API's order. */
export function MethodTotals({ totals }: { totals: readonly DayMethodTotal[] }) {
  if (totals.length === 0) {
    return <p className="text-muted-foreground">No payments were taken.</p>;
  }
  return (
    <table aria-label="Totals by method" className="w-full border-collapse text-[0.95rem]">
      <thead>
        <tr className="border-b text-left text-sm text-muted-foreground">
          <th scope="col" className="py-2 font-semibold">
            Method
          </th>
          <th scope="col" className="py-2 text-right font-semibold">
            Payments
          </th>
          <th scope="col" className="py-2 text-right font-semibold">
            Amount
          </th>
          <th scope="col" className="py-2 text-right font-semibold">
            Tips
          </th>
        </tr>
      </thead>
      <tbody className="divide-y">
        {totals.map(({ method, amount, tips, count }) => (
          <tr key={method}>
            <th scope="row" className="py-2 text-left font-semibold">
              {METHOD_LABEL[method]}
            </th>
            <td className="py-2 text-right tabular-nums">{count}</td>
            <td className="py-2 pl-2 text-right">
              <Money amount={santim(amount)} />
            </td>
            <td className="py-2 pl-2 text-right">
              <Money amount={santim(tips)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One line of a cash count; inside a `dl`. */
export const CashLine = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex items-baseline justify-between gap-3">
    <dt>{label}</dt>
    <dd className="text-right font-semibold">{children}</dd>
  </div>
);

/** Whether the drawer is short, over or right. */
export const Difference = ({ amount }: { amount: number }) => (
  <span
    className={cn(
      "font-bold whitespace-nowrap tabular-nums",
      amount === 0 ? "text-ready" : "text-destructive",
    )}
  >
    {drawerText(santim(amount))}
  </span>
);
