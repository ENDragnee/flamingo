"use client";

import { Button } from "@waldo/ui/components/button";
import { useCallWaiter } from "../hooks/use-call-waiter";
import { OUT_OF_DATE } from "../view-models/call";
import { PAGE_WIDTH } from "./page-width";

/**
 * "Call waiter", in sight at the bottom while the menu scrolls (EPIC-08/D22).
 * It is `sticky`, not `fixed`: it takes its own room after the menu, so it
 * never covers the last item or the footer.
 */
export function CallWaiter({ qrCode }: { qrCode: string }) {
  const { state, call } = useCallWaiter(qrCode);
  const sending = state.step === "sending";
  const refusal =
    state.step === "outOfDate" ? OUT_OF_DATE : state.step === "failed" ? state.message : null;

  return (
    <section
      aria-label="Call a waiter"
      className="sticky bottom-0 z-10 mt-auto border-t bg-card pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))]"
    >
      <div
        className={`${PAGE_WIDTH} flex flex-col gap-2 sm:flex-row-reverse sm:items-center sm:justify-between sm:gap-6`}
      >
        {/* Always in the page, so what they say next is read out. */}
        <div className="min-w-0 sm:flex-1">
          <output className="block font-semibold text-ready empty:hidden">
            {state.step === "coming" && state.message}
          </output>
          <p role="alert" className="font-medium text-destructive empty:hidden">
            {refusal}
          </p>
        </div>
        {state.step !== "outOfDate" && (
          <Button
            type="button"
            size="lg"
            // Not `disabled`, which would drop the keyboard's focus.
            aria-disabled={sending}
            onClick={call}
            className="w-full sm:w-auto sm:min-w-56"
          >
            {sending ? "Calling…" : "Call waiter"}
          </Button>
        )}
      </div>
    </section>
  );
}
