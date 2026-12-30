import type { Dashboard } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Money } from "@waldo/ui/components/money";
import { useId } from "react";
import { counted, METHOD_LABEL } from "../view-models/overview";

/**
 * The day's payments by method, in the API's order (EPIC-07/D9). Overpayments
 * and what was charged to rooms are apart, and said only when there are any.
 */
export function MoneyReceivedCard({ received }: { received: Dashboard["money"]["received"] }) {
  const { methods, overpayments, chargedToRooms } = received;
  const id = useId();
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-lg border bg-card p-4">
      <h2 id={id} className="mb-1 font-bold">
        Money received
      </h2>
      <table aria-labelledby={id} className="w-full border-collapse">
        <thead>
          <tr className="border-b text-sm text-muted-foreground">
            <th scope="col" className="py-2 text-left font-semibold">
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
          {methods.map((row) => (
            <Row key={row.method} label={METHOD_LABEL[row.method]} {...row} />
          ))}
          {overpayments.count > 0 && <Row label="Overpayments" {...overpayments} />}
        </tbody>
      </table>
      {chargedToRooms.count > 0 && (
        <p className="border-t pt-2 text-sm text-muted-foreground">
          {counted(chargedToRooms.count, "bill payment")} charged to rooms,{" "}
          <Money amount={santim(chargedToRooms.amount)} className="font-semibold" />: revenue, but
          not received yet.
        </p>
      )}
    </section>
  );
}

interface RowProps {
  label: string;
  count: number;
  amount: number;
  tips: number;
}

const Row = ({ label, count, amount, tips }: RowProps) => (
  <tr>
    <th scope="row" className="py-2 text-left font-semibold">
      {label}
    </th>
    <td className="py-2 text-right tabular-nums">{count}</td>
    <td className="py-2 pl-2 text-right">
      <Money amount={santim(amount)} />
    </td>
    <td className="py-2 pl-2 text-right">
      <Money amount={santim(tips)} />
    </td>
  </tr>
);
