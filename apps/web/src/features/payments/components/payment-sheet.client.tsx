"use client";

import {
  ApiError,
  type ApplyAdjustment,
  type BillPayment,
  type SplitBill,
} from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { Sheet } from "@waldo/ui/components/sheet";
import { cn } from "@waldo/ui/lib/utils";
import {
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from "react";
import type { Refusal } from "@/shared/api-refusal";
import { Outcome } from "@/shared/panel-form.client";
import { METHOD_LABEL } from "@/shared/payment-methods";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { venueClock, type VenueClock } from "@/shared/venue-clock";
import { useBillCharges, type BillCharging } from "../hooks/use-bill-charges";
import { useRoomCharge, type RoomCharging } from "../hooks/use-room-charge";
import {
  useAdjustBill,
  useBillPayment,
  useRecordPayment,
  useSplitBill,
} from "../hooks/use-payment";
import {
  adjustmentSetOf,
  canAdjust,
  settledText,
  type AdjustmentChoice,
} from "../view-models/adjustments";
import { blockedText, partToPay, paymentsOf, type SentPayment } from "../view-models/payments";
import type { SentRoomCharge } from "../view-models/room-charge";
import { canSplit, fixedText, isSplit, partSetOf } from "../view-models/split";
import { AdjustStep } from "./adjust-step.client";
import { BillAdjustments } from "./bill-adjustments.client";
import { BillParts } from "./bill-parts.client";
import { PaymentForm } from "./payment-form.client";
import { SplitStep } from "./split-step.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

interface PaymentSheetProps {
  billId: string;
  /** "Table 4" or the tab's name, for the title until the bill is read. */
  label?: string;
  /** They hold `inn.folio.charge`, and the inn is on for them (EPIC-06/D22). */
  chargesRooms: boolean;
  /** The venue's, for when each payment was taken. */
  timeZone: string;
  open: boolean;
  onClose: () => void;
  finalFocus: RefObject<HTMLElement | null>;
}

/**
 * Takes payment on a bill (FEATURE-0402, task 2.8; EPIC-04/D15): why it is
 * locked, or what is owed, its discounts (FEATURE-0404), how it is split
 * (FEATURE-0403), how it is paid, also onto a guest's room (FEATURE-0612), and
 * a charge that waits for the guest (FEATURE-0410).
 * Keep it drawn while it is closed: see `useRecordPayment`.
 */
export function PaymentSheet({
  billId,
  label,
  chargesRooms,
  timeZone,
  open,
  onClose,
  finalFocus,
}: PaymentSheetProps) {
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const clock = useMemo(() => venueClock(timeZone), [timeZone]);
  const { payment, error } = useBillPayment(billId, open);
  const paying = useRecordPayment(billId, setOutcome);
  const splitting = useSplitBill(billId, setOutcome);
  const adjusting = useAdjustBill(billId, setOutcome);
  const rooming = useRoomCharge(billId, { allowed: chargesRooms, open, onOutcome: setOutcome });
  const reset = () => {
    setOutcome(NOTHING_YET);
    paying.clear();
    splitting.clear();
    adjusting.clear();
    charging.clear();
    rooming.clear();
  };
  const charging = useBillCharges(billId, {
    payment,
    open,
    onOutcome: setOutcome,
    onOver: (over) => {
      // What was refused because the charge waited is no longer true.
      reset();
      setOutcome(over);
    },
  });
  const pending =
    paying.pending || splitting.pending || adjusting.pending || charging.pending || rooming.pending;
  // How often the discounts changed while the sheet was there, and the bill they last changed on.
  const [seen, setSeen] = useState({ payment, changes: 0 });
  if (payment !== seen.payment) {
    const { payment: before } = seen;
    const changed = before && payment && adjustmentSetOf(before) !== adjustmentSetOf(payment);
    setSeen({ payment, changes: seen.changes + (changed ? 1 : 0) });
    // While something is being sent, the change is this person's own.
    const settled = changed && open && !pending ? settledText(before, payment) : null;
    if (settled) setOutcome({ done: settled, refusal: null });
  }
  const name = payment?.bill.label ?? label;
  // Next keeps this screen when it is left; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  return (
    <Sheet
      open={open}
      title={name ? `Take payment, ${name}` : "Take payment"}
      description={payment && `Bill #${payment.bill.number} · ${payment.bill.owner.name}`}
      finalFocus={finalFocus}
      onClose={() => {
        // Whether it went through is about to be known.
        if (pending) return;
        reset();
        onClose();
      }}
    >
      {error ? (
        <p role="alert" className="font-medium text-destructive">
          {error instanceof ApiError && error.code === "forbidden"
            ? error.message
            : "Couldn't load what is owed. Close this and try again."}
        </p>
      ) : payment ? (
        <Contents
          payment={payment}
          clock={clock}
          discountChanges={seen.changes}
          outcome={outcome}
          pending={pending}
          paymentRefusal={paying.refusal}
          splitRefusal={splitting.refusal}
          adjustRefusal={adjusting.refusal}
          charging={charging}
          rooming={rooming}
          onEdit={reset}
          onPay={(sent) => {
            if (pending) return;
            reset();
            paying.send(sent);
          }}
          onChargeRoom={(sent) => {
            if (pending) return;
            reset();
            rooming.send(sent);
          }}
          onSplit={(body) => {
            if (pending) return;
            reset();
            splitting.send({ replaces: partSetOf(payment), body });
          }}
          onApply={(body) => {
            if (pending) return;
            reset();
            adjusting.send({
              type: "apply",
              // A locked bill may have no parts, so its parts alone don't name it.
              replaces: `${seen.changes} ${partSetOf(payment)}`,
              body,
              undoesSplit: isSplit(payment),
            });
          }}
          onRemove={(id) => {
            if (pending) return;
            reset();
            adjusting.send({ type: "remove", id, undoesSplit: isSplit(payment) });
          }}
        />
      ) : (
        <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
      )}
    </Sheet>
  );
}

interface ContentsProps {
  payment: BillPayment;
  clock: VenueClock;
  /** How often the discounts changed: after apply and remove they are the same again. */
  discountChanges: number;
  outcome: QueueOutcome;
  pending: boolean;
  paymentRefusal: Refusal | null;
  splitRefusal: Refusal | null;
  adjustRefusal: Refusal | null;
  charging: BillCharging;
  rooming: RoomCharging;
  onEdit: () => void;
  onPay: (payment: SentPayment) => void;
  onChargeRoom: (charge: SentRoomCharge) => void;
  onSplit: (body: SplitBill) => void;
  onApply: (body: ApplyAdjustment) => void;
  onRemove: (adjustmentId: string) => void;
}

/** A step in the payment form's place. It is over once what it was opened on has changed. */
interface Step {
  name: "split" | AdjustmentChoice;
  /** The parts to split, or `discountChanges`. */
  from: string | number;
}

function Contents({
  payment,
  clock,
  discountChanges,
  outcome,
  pending,
  paymentRefusal,
  splitRefusal,
  adjustRefusal,
  charging,
  rooming,
  onEdit,
  onPay,
  onChargeRoom,
  onSplit,
  onApply,
  onRemove,
}: ContentsProps) {
  const totals = useRef<HTMLDivElement>(null);
  // The sheet opens on a charge that waits: the guest is being asked now.
  const [chosen, setChosen] = useState(
    () => payment.parts.find(({ pendingCharge }) => pendingCharge)?.id ?? null,
  );
  const [step, setStep] = useState<Step | null>(null);
  const part = partToPay(payment, chosen);
  // A charge that waits can be followed and cancelled whatever else is locked.
  const waits = part && charging.of(part).shown?.state === "waiting";
  const blocked = waits ? null : blockedText(payment);
  const split = isSplit(payment);
  const splittable = canSplit(payment);
  const splitting = splittable && step?.name === "split" && step.from === partSetOf(payment);
  const changeable = canAdjust(payment);
  const adjustable = changeable && payment.total > 0;
  const adjusting =
    adjustable && step && step.name !== "split" && step.from === discountChanges ? step.name : null;
  const fixed = fixedText(payment);
  const refusal =
    outcome.refusal ??
    (splitting ? null : splitRefusal?.message) ??
    (adjusting ? null : adjustRefusal?.message) ??
    null;

  // The form that had the focus is gone, or is the next part's.
  const focusTotals = useEffectEvent(() => {
    // A guest's charge ends by itself, maybe while another part is being typed.
    const typing = !pending && document.activeElement instanceof HTMLInputElement;
    if (!typing) totals.current?.focus();
  });
  useLayoutEffect(() => {
    if (outcome.done) focusTotals();
  }, [outcome.done]);

  const openStep = (next: Step) => {
    if (pending) return;
    onEdit();
    setStep(next);
  };
  const leaveStep = () => {
    onEdit();
    setStep(null);
    totals.current?.focus();
  };

  return (
    <>
      <div ref={totals} tabIndex={-1} className="flex flex-col gap-3 outline-none">
        <Totals payment={payment} clock={clock} />
      </div>
      {/* With nothing to say it takes no room, and stays for what it says next. */}
      <div className={cn(!outcome.done && !refusal && "-mb-4")}>
        <Outcome done={outcome.done} refusal={refusal} />
      </div>
      {splitting ? (
        <SplitStep
          payment={payment}
          pending={pending}
          refusal={splitRefusal}
          onEdit={onEdit}
          onBack={leaveStep}
          onSplit={onSplit}
        />
      ) : adjusting ? (
        <AdjustStep
          choice={adjusting}
          payment={payment}
          pending={pending}
          refusal={adjustRefusal}
          onEdit={onEdit}
          onBack={leaveStep}
          onApply={onApply}
        />
      ) : (
        <>
          <BillAdjustments
            payment={payment}
            pending={pending}
            onRemove={changeable ? ({ id }) => onRemove(id) : null}
          />
          {split && (
            <BillParts
              payment={payment}
              chosen={blocked ? null : (part?.id ?? null)}
              onChoose={(partId) => {
                // What is being paid can't be changed.
                if (pending) return;
                setChosen(partId);
                onEdit();
              }}
            />
          )}
          {fixed && <p className="text-sm text-muted-foreground">{fixed}</p>}
          {(splittable || adjustable) && (
            <div className="flex flex-wrap gap-2">
              {splittable && (
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  aria-disabled={pending}
                  onClick={() => openStep({ name: "split", from: partSetOf(payment) })}
                >
                  {split ? "Change the split" : "Split the bill"}
                </Button>
              )}
              {splittable && split && (
                <Button
                  type="button"
                  variant="outline"
                  className="flex-1"
                  aria-disabled={pending}
                  onClick={() => onSplit({ mode: "whole" })}
                >
                  Back to one part
                </Button>
              )}
              {adjustable &&
                (["discount", "comp"] as const).map((name) => (
                  <Button
                    key={name}
                    type="button"
                    variant="outline"
                    className="flex-1"
                    aria-disabled={pending}
                    onClick={() => openStep({ name, from: discountChanges })}
                  >
                    {name === "comp" ? "Free item" : "Discount"}
                  </Button>
                ))}
            </div>
          )}
          {changeable && split && (
            <p className="text-sm text-muted-foreground">
              Adding or removing a discount or free item makes the bill one part again.
            </p>
          )}
          {blocked ? (
            <>
              <p className="rounded-md bg-muted px-3.5 py-3 font-semibold">{blocked}</p>
              {payment.bill.status === "open" && (
                <Button type="button" variant="ready" size="lg" disabled>
                  Record payment
                </Button>
              )}
            </>
          ) : part ? (
            <>
              {split && <h3 className="border-t pt-3 text-lg font-bold">Pay part {part.index}</h3>}
              <PaymentForm
                key={part.id}
                part={part}
                isSplit={split}
                owner={payment.bill.owner.name}
                pending={pending}
                refusal={paymentRefusal}
                charging={charging}
                rooming={rooming}
                onEdit={onEdit}
                // The part stays the one shown, also once a charge waits on it.
                onPay={(sent) => {
                  setChosen(sent.partId);
                  onPay(sent);
                }}
                onChargeRoom={(sent) => {
                  setChosen(sent.partId);
                  onChargeRoom(sent);
                }}
                onCharge={(sent) => {
                  setChosen(sent.targetId);
                  onEdit();
                  charging.start(sent);
                }}
              />
            </>
          ) : (
            // A discount dropped the parts, and the bill is being read again.
            <div aria-hidden="true" className="h-48 animate-pulse rounded-lg bg-secondary" />
          )}
        </>
      )}
    </>
  );
}

/** What the bill comes to, what was already paid on it, and what is left. */
function Totals({ payment, clock }: { payment: BillPayment; clock: VenueClock }) {
  const { subtotal, discountTotal, total, paid, due } = payment;
  const made = paymentsOf(payment);
  return (
    <dl className="flex flex-col gap-1.5">
      {discountTotal > 0 && (
        <>
          <Row label="Subtotal" amount={subtotal} />
          <Row label="Discounts and free items" amount={-discountTotal} />
        </>
      )}
      <Row label="Total" amount={total} strong />
      {made.map(({ id, method, amount, tip, reference, takenBy, at }) => (
        <Row
          key={id}
          label={`Paid by ${METHOD_LABEL[method]}`}
          amount={amount}
          detail={
            <>
              {reference && `${reference} · `}Taken by {takenBy.name} · {clock.time(at)}
              {tip > 0 && (
                <>
                  {" "}
                  · tip <Money amount={santim(tip)} />
                </>
              )}
            </>
          }
        />
      ))}
      {paid > 0 && due > 0 && <Row label="Still due" amount={due} strong />}
    </dl>
  );
}

interface RowProps {
  label: string;
  amount: number;
  strong?: boolean;
  detail?: ReactNode;
}

const Row = ({ label, amount, strong, detail }: RowProps) => (
  <div className={strong ? "text-lg font-bold" : undefined}>
    <div className="flex items-baseline justify-between gap-3">
      <dt>{label}</dt>
      <dd>
        <Money amount={santim(amount)} />
      </dd>
    </div>
    {detail && <dd className="text-sm break-words text-muted-foreground">{detail}</dd>}
  </div>
);
