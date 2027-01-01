"use client";

import { ApiError, type Bill, type OrderableItem, type OrderableServe } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import Link from "next/link";
import type { ComponentType, ReactNode } from "react";
import { useNow } from "@/shared/use-now.client";
import { useBill } from "../hooks/use-bill";
import { billName, canChange, newestFirst, readOnlyText, roundStatus } from "../view-models/bills";
import { BillOrder } from "./bill-order.client";
import { RoundCard } from "./bill-round.client";
import { ReadyTickets } from "./ready-tickets.client";

/** What a menu to order from needs: what is in the round, and what a tap does. */
export interface Ordering {
  quantities: Readonly<Record<string, number>>;
  onAdd: (serve: OrderableServe, item: OrderableItem) => void;
  onRemove: (serve: OrderableServe, item: OrderableItem) => void;
}

/** What taking payment needs: the bill, whether there is something to pay on it, and who looks. */
export interface Paying {
  billId: string;
  payable: boolean;
  approves: boolean;
  chargesRooms: boolean;
  timeZone: string;
}

/** What voiding needs: the bill and what it goes by. */
export interface Voiding {
  bill: Bill;
  name: string;
}

interface BillDetailsProps {
  billId: string;
  staffId: string;
  /** Whose bills they may take payment on (EPIC-04/D1); the API decides. */
  takesPayment: "any" | "own" | null;
  /** They decide on discounts above the limit (EPIC-04/D5). */
  approvesDiscounts: boolean;
  /** They may charge a bill to a guest's room (EPIC-06/D19). */
  chargesRooms: boolean;
  /** They may void any open bill (EPIC-04/D6). */
  voidsBills: boolean;
  /** The venue's, for when a payment was taken. */
  timeZone: string;
  /** The screen the bill was opened from. */
  back: { path: string; label: string };
  Menu: ComponentType<Ordering>;
  Payment: ComponentType<Paying>;
  Void: ComponentType<Voiding>;
}

/**
 * One bill (FEATURE-0306, task 6.4): what it is and comes to, then for its
 * owner what is ready to serve, the menu and the round being made, and every
 * round with its status.
 * Anyone else sees it read-only.
 */
export function BillDetails({
  billId,
  staffId,
  takesPayment,
  approvesDiscounts,
  chargesRooms,
  voidsBills,
  timeZone,
  back,
  Menu,
  Payment,
  Void,
}: BillDetailsProps) {
  const { bill, error } = useBill(billId);
  const pays = takesPayment === "any" || (takesPayment === "own" && bill?.owner.id === staffId);
  return (
    <div className="flex flex-col gap-4">
      <Link
        href={back.path}
        className="-my-1 inline-flex min-h-11 items-center gap-2 self-start rounded-md font-semibold text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span aria-hidden="true">←</span>
        {back.label}
      </Link>
      {error ? (
        <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
          {error instanceof ApiError && error.code === "not_found"
            ? "There is no such bill."
            : "Couldn't load the bill. Reload the page to try again."}
        </p>
      ) : !bill ? (
        <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />
      ) : (
        <>
          <BillHeader bill={bill} staffId={staffId}>
            {pays && (
              <Payment
                billId={bill.id}
                payable={bill.status === "open" && bill.rounds.length > 0}
                approves={approvesDiscounts}
                chargesRooms={chargesRooms}
                timeZone={timeZone}
              />
            )}
            {voidsBills && <Void bill={bill} name={billName(bill)} />}
          </BillHeader>
          {bill.owner.id === staffId && <ReadyTickets bill={bill} />}
          {canChange(bill, staffId) ? (
            <BillOrder bill={bill} Menu={Menu} />
          ) : (
            <ReadOnlyRounds bill={bill} />
          )}
        </>
      )}
    </div>
  );
}

interface BillHeaderProps {
  bill: Bill;
  staffId: string;
  children: ReactNode;
}

function BillHeader({ bill, staffId, children }: BillHeaderProps) {
  const { number, owner, total, pendingTotal, rounds, status } = bill;
  const underWay = rounds.filter(({ status: at }) => at !== "draft" && at !== "served");
  return (
    <section aria-label="Bill" className="flex flex-col gap-2.5 rounded-lg border bg-card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-xl font-bold break-words">{billName(bill)}</h2>
          <p className="text-sm break-words text-muted-foreground">
            Bill #{number} · {owner.id === staffId ? "Your bill" : owner.name}
          </p>
        </div>
        <p className="shrink-0 text-right">
          <span className="block text-sm text-muted-foreground">Total</span>
          <Money amount={santim(total)} className="text-lg font-bold" />
        </p>
      </div>
      {pendingTotal > 0 && (
        <p className="flex items-baseline justify-between gap-3 text-waiting">
          <span>Not yet approved</span>
          <Money amount={santim(pendingTotal)} className="font-semibold" />
        </p>
      )}
      {/* Said here too: on a phone the rounds are below the menu. */}
      {status === "open" && underWay.length > 0 && (
        <ul aria-label="Rounds under way" className="flex flex-wrap gap-1.5">
          {underWay.map((round) => (
            <li key={round.id}>
              <Badge tone={roundStatus(round).tone}>
                Round {round.seq}: {roundStatus(round).label}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {!canChange(bill, staffId) && <p className="text-sm font-semibold">{readOnlyText(bill)}</p>}
      {children}
    </section>
  );
}

function ReadOnlyRounds({ bill }: { bill: Bill }) {
  const now = useNow();
  if (bill.rounds.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
        Nothing has been ordered yet.
      </p>
    );
  }
  return (
    <section aria-label="Rounds" className="flex flex-col gap-3">
      <h3 className="text-lg font-bold">Rounds</h3>
      <ol className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-3">
        {newestFirst(bill).map((round) => (
          <li key={round.id} className="min-w-0">
            <RoundCard round={round} now={now} />
          </li>
        ))}
      </ol>
    </section>
  );
}
