"use client";

import type { OpenBillBlockingClose } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { useOpenBills } from "../hooks/use-open-bills";
import { PaymentSheet } from "./payment-sheet.client";

interface OpenBillsProps {
  chargesRooms: boolean;
  timeZone: string;
}

/**
 * Every open bill and tab, for the cashier to take payment on (FEATURE-0402,
 * task 2.8). The list does not know which are served: the sheet says so.
 */
export function OpenBills({ chargesRooms, timeZone }: OpenBillsProps) {
  const { bills, error } = useOpenBills();
  // Kept once the sheet is closed, and once the bill is paid and off the list.
  const [chosen, setChosen] = useState<OpenBillBlockingClose | null>(null);
  const [open, setOpen] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const headingId = useId();
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOpen(false), []);

  if (error) {
    return (
      <p role="alert" className="mt-6 rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the open bills. Reload the page to try again.
      </p>
    );
  }
  // Before the day is open there are none.
  if (bills === null) return null;
  if (!bills) {
    return <div aria-hidden="true" className="mt-6 h-32 animate-pulse rounded-lg bg-secondary" />;
  }

  return (
    <section aria-labelledby={headingId} className="mt-6 flex flex-col gap-3">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h2
          ref={heading}
          id={headingId}
          tabIndex={-1}
          className="scroll-mt-28 text-lg font-bold outline-none"
        >
          Open bills
        </h2>
        {bills.length > 0 && <Badge>{bills.length} open</Badge>}
      </header>
      {bills.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No bills are open.
        </p>
      ) : (
        <ul aria-labelledby={headingId} className="divide-y rounded-lg border bg-card">
          {bills.map((bill) => (
            <li key={bill.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
              <div className="min-w-0 flex-1 basis-40">
                <p className="font-bold break-words">{bill.label}</p>
                <p className="text-sm break-words text-muted-foreground">
                  Bill #{bill.number} · {bill.owner.name}
                </p>
              </div>
              <Money amount={santim(bill.total)} className="font-semibold" />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setChosen(bill);
                  setOpen(true);
                }}
              >
                Take payment <span className="sr-only">{bill.label}</span>
              </Button>
            </li>
          ))}
        </ul>
      )}
      {chosen && (
        <PaymentSheet
          billId={chosen.id}
          label={chosen.label}
          chargesRooms={chargesRooms}
          timeZone={timeZone}
          open={open}
          onClose={() => setOpen(false)}
          finalFocus={heading}
        />
      )}
    </section>
  );
}
