"use client";

import type { Bill } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useLayoutEffect, useRef, useState, type ComponentType } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { useEditRound, useSendRound } from "../hooks/use-bill";
import { useDraft } from "../hooks/use-draft";
import { newestFirst } from "../view-models/bills";
import { addServe, amountOf, countOf, quantitiesOf, removeServe } from "../view-models/draft";
import type { Ordering } from "./bill-details.client";
import { RoundCard } from "./bill-round.client";
import { DraftRound } from "./draft-round.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * What the bill's owner works with, as v4's order screen: rounds the cashier
 * sent back, the menu, the round being made, and the rounds already sent. On
 * a phone the round being made is under the menu, so a tap on an item never
 * moves the menu; a bar over the tabs says what is in it.
 */
export function BillOrder({ bill, Menu }: { bill: Bill; Menu: ComponentType<Ordering> }) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const draft = useDraft(bill);
  const sending = useSendRound(bill, draft.settle, setOutcome);
  const heading = useRef<HTMLHeadingElement>(null);
  const showDraft = () => heading.current?.focus();
  const editing = useEditRound(bill.id, draft.settle, showDraft);
  const now = useNow();
  const sentBackId = useId();
  const roundsId = useId();

  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  const busy = sending.pending || editing.pending;
  const { lines } = draft;
  const count = countOf(lines);
  const sentBack = bill.rounds.filter(({ status }) => status === "rejected");
  const sent = newestFirst(bill).filter(
    ({ status }) => status !== "rejected" && status !== "draft",
  );
  const editRefusal = editing.refusal;
  // Said above the rounds once the round's own card is gone.
  const goneRefusal =
    editRefusal && !sentBack.some(({ id }) => id === editRefusal.round.id) ? editRefusal : null;

  const changeDraft: typeof draft.change = (edit) => {
    if (busy) return;
    setOutcome(NOTHING_YET);
    draft.change(edit);
  };

  return (
    <>
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {goneRefusal && `Round ${goneRefusal.round.seq}: ${goneRefusal.message}`}
      </p>
      {sentBack.length > 0 && (
        <section aria-labelledby={sentBackId} className="flex flex-col gap-3">
          <h3 id={sentBackId} className="text-lg font-bold">
            Sent back by the cashier
          </h3>
          {sentBack.map((round) => (
            <RoundCard key={round.id} round={round} now={now}>
              <Button
                type="button"
                className="min-[860px]:self-start min-[860px]:px-8"
                // Not `disabled`, which would drop the keyboard's focus.
                aria-disabled={busy}
                onClick={() => {
                  if (busy) return;
                  setOutcome(NOTHING_YET);
                  editing.edit(round);
                }}
              >
                Edit <span className="sr-only">round {round.seq}</span>
              </Button>
              <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
                {editRefusal?.round.id === round.id && editRefusal.message}
              </p>
            </RoundCard>
          ))}
        </section>
      )}
      <div className="grid items-start gap-5 min-[1061px]:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          {/* A round on its way to the cashier can't be changed. */}
          <div inert={busy} className={cn("transition-opacity", busy && "opacity-60")}>
            <Menu
              quantities={quantitiesOf(lines)}
              onAdd={(serve, item) => changeDraft((wanted) => [addServe(wanted, serve, item)])}
              onRemove={(serve) =>
                changeDraft((wanted) => {
                  const line = removeServe(wanted, serve);
                  return line ? [line] : [];
                })
              }
            />
          </div>
          {/* It stays in sight: the item tapped may be far up the menu. */}
          <div className="sticky bottom-[calc(5rem+env(safe-area-inset-bottom,0px))] z-[4] flex flex-col gap-2 empty:hidden min-[860px]:bottom-4">
            <DraftTrouble draft={draft} />
            {count > 0 && (
              <button
                type="button"
                onClick={showDraft}
                className="flex min-h-12 items-center justify-between gap-3 rounded-lg bg-primary px-4 py-2 font-semibold text-primary-foreground shadow-[0_6px_20px_-8px_var(--shadow-tint)] outline-none focus-visible:ring-2 focus-visible:ring-ring min-[1061px]:hidden"
              >
                <span>
                  See the round · {count} {count === 1 ? "item" : "items"}
                </span>
                <Money amount={santim(amountOf(lines))} />
              </button>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-5 min-[1061px]:sticky min-[1061px]:top-24 min-[1061px]:max-h-[calc(100dvh-7rem)] min-[1061px]:overflow-y-auto">
          <DraftRound
            bill={bill}
            draft={{ lines, change: changeDraft }}
            sending={sending}
            busy={busy}
            outcome={outcome}
            heading={heading}
          />
          {sent.length > 0 && (
            <section aria-labelledby={roundsId} className="flex flex-col gap-3">
              <h3 id={roundsId} className="text-lg font-bold">
                Rounds
              </h3>
              <ol aria-labelledby={roundsId} className="flex flex-col gap-3">
                {sent.map((round) => (
                  <li key={round.id}>
                    <RoundCard round={round} now={now} />
                  </li>
                ))}
              </ol>
            </section>
          )}
        </div>
      </div>
    </>
  );
}

/** What went wrong with the last taps: those that were undone, and those not saved yet. */
function DraftTrouble({ draft }: { draft: ReturnType<typeof useDraft> }) {
  const { refusals, unsaved, flush } = draft;
  const quiet = refusals.length === 0 && !unsaved;
  return (
    <div
      role="alert"
      className={cn(
        "flex-col gap-2 rounded-lg border border-destructive bg-destructive-soft px-3.5 py-2.5 font-medium text-destructive",
        quiet ? "hidden" : "flex",
      )}
    >
      {refusals.map(({ serveId, message }) => (
        <p key={serveId}>{message}</p>
      ))}
      {unsaved && (
        <>
          <p>The last changes are not saved yet. {unsaved}</p>
          <Button type="button" variant="outline" onClick={() => void flush()}>
            Save again
          </Button>
        </>
      )}
    </div>
  );
}
