import type { BillPaymentView, RoomCharge } from "@waldo/contracts";
import { err, etb, isUuid, ok, santim, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { lockStayInRoom, postRoomCharge, surnameMatches } from "../../inn";
import { billLabel } from "../../service";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import { lockBill, readBillPayment } from "../repositories/bills";
import { billOfPart } from "../repositories/parts";
import { payPart } from "./payments";
import { billPaymentView, billState } from "./payment-view";
import {
  assertTaker,
  CHARGE_PENDING,
  locked,
  mayTake,
  NOT_OWNER,
  PART_NOT_FOUND,
  PART_PAID,
} from "./shared";

/**
 * Charge to room (FEATURE-0606, EPIC-06/D19): a bar, lounge or kitchen
 * bill's part paid onto a checked-in guest's folio, through `payPart`.
 */

/** The inn's permission for charge to room; the `inn` flag decides it (EPIC-06/D22). */
const CHARGE_TO_ROOM = "inn.folio.charge";

/** What the wrong-surname limit answered (D19). */
export interface RoomChargeVerdict {
  /** False while charges to the room are refused. */
  allowed: boolean;
  /** How long until they are allowed again, when refused. */
  retryAfterMs: number;
}

/**
 * The wrong-surname limit per room (D19): the app decides the budget (five
 * in 15 minutes, then 15 minutes refused) and where it counts (Redis, or in
 * this process without it, ARCH-006 §4).
 */
export interface RoomChargeLimiter {
  /** Whether a charge to the room may be tried now. Counts nothing. */
  check(roomId: string): Promise<RoomChargeVerdict>;
  /** Counts one wrong surname for the room; refused once the budget is spent. */
  wrongSurname(roomId: string): Promise<RoomChargeVerdict>;
}

/** Charge to room's context: the request's, with the wrong-surname limit. */
export type RoomChargeCtx = Ctx & { limiter: RoomChargeLimiter };

export const WRONG_SURNAME: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "surname", messages: ["That surname does not match the guest in this room."] }],
};
const NOTHING_TO_CHARGE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "partId", messages: ["This part has nothing to pay, so nothing to charge"] }],
};

function tooManyTries(verdict: RoomChargeVerdict): DomainError {
  const retryAfter = Math.max(1, Math.ceil(verdict.retryAfterMs / 1000));
  return {
    code: "rate_limited",
    message: "Too many wrong surnames for this room. Try again later or ask front desk.",
    details: { retryAfter },
  };
}

/** "100 ETB", or "100.50 ETB" when it has santim. */
function birr(amount: number): string {
  return etb(santim(amount)).replace(/\.00 ETB$/, " ETB");
}

/** The folio line's text: the bill's label and part, and the tip ("T2 · part 1 of 2 · tip 100 ETB"). */
export function roomChargeDescription(charge: {
  label: string;
  part: number;
  parts: number;
  tip: number;
}): string {
  const words = [charge.label || "Bill"];
  if (charge.parts > 1) words.push(`part ${charge.part} of ${charge.parts}`);
  if (charge.tip > 0) words.push(`tip ${birr(charge.tip)}`);
  return words.join(" · ");
}

/**
 * `POST /bill-parts/{id}/room-charge` (D19). Needs `inn.folio.charge`, so
 * the `inn` flag decides it, and billing's row rule: the bill's owner with
 * `billing.payment.take`, or `billing.payment.take-any` (EPIC-04/D1). A
 * room past its wrong-surname budget is refused with `rate_limited` before
 * anything is read.
 *
 * In one transaction: the bill's lock and the payment lock, the part due
 * with no charge waiting (as `recordPayment`); a part of 0 santim is refused
 * on `partId`; then `inn.lockStayInRoom` (`room_not_occupied`) and the
 * surname, trimmed and without regard to case. A mismatch is `validation`
 * on `surname` with nothing written, and counts against the room once the
 * transaction has ended. Then `payPart` (`method = room`, `entry =
 * room_charge`, the tip the owner's) and `inn.postRoomCharge`, one line of
 * the due plus the tip. Answers the bill's payment view, which holds
 * nothing about the guest.
 */
export async function chargeToRoom(
  ctx: RoomChargeCtx,
  partId: string,
  input: RoomCharge,
): Promise<Result<BillPaymentView, DomainError>> {
  ctx.access.assert(ctx.actor, CHARGE_TO_ROOM);
  const taker = assertTaker(ctx);
  if (!isUuid(partId)) return err(PART_NOT_FOUND);

  const limit = await ctx.limiter.check(input.roomId);
  if (!limit.allowed) return err(tooManyTries(limit));

  let wrongSurname = false;
  const result = await withTx(ctx.db, async (tx): Promise<Result<BillPaymentView, DomainError>> => {
    const found = await billOfPart(tx, partId);
    if (!found) return err(PART_NOT_FOUND);
    const owner = await lockBill(tx, found.billId);
    if (!owner) return err(PART_NOT_FOUND);
    if (!mayTake(ctx, taker, owner)) return err(NOT_OWNER);

    const bill = await readBillPayment(tx, found.billId);
    const { lock } = billState(bill);
    if (lock !== null) return err(locked(lock));
    const part = bill.parts.find((candidate) => candidate.id === partId);
    if (!part || part.status !== "due") return err(PART_PAID);
    if (part.charges.length > 0) return err(CHARGE_PENDING);
    if (part.amountDue === 0) return err(NOTHING_TO_CHARGE);

    const stay = await lockStayInRoom(tx, input.roomId);
    if (!stay.ok) return stay;
    if (!surnameMatches(input.surname, stay.value.surname)) {
      wrongSurname = true;
      return err(WRONG_SURNAME);
    }

    const tip = input.tip ?? 0;
    const paid = await payPart(ctx, tx, partId, {
      method: "room",
      entry: "room_charge",
      tip,
      reference: null,
      manualReason: null,
      takenById: ctx.actor.id,
    });
    if (!paid.ok) return paid;
    // A part above 0 santim always gets its payment.
    const paymentId = paid.value.paymentId!;

    const label = billLabel(bill);
    const day = await openDayOf(tx);
    await postRoomCharge(ctx, tx, {
      stay: stay.value,
      paymentId,
      amount: part.amountDue,
      tip,
      description: roomChargeDescription({
        label,
        part: part.index,
        parts: bill.parts.length,
        tip,
      }),
      businessDayId: day?.id ?? null,
      bill: { id: bill.id, label, partId },
    });
    return ok(billPaymentView(await readBillPayment(tx, found.billId)));
  });

  if (wrongSurname) {
    const verdict = await ctx.limiter.wrongSurname(input.roomId);
    if (!verdict.allowed) return err(tooManyTries(verdict));
  }
  return result;
}
