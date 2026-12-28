import type { FolioView, PaymentMethod, ReverseFolioLine } from "@waldo/contracts";
import type { Db, Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { openDayOf } from "../../settings";
import { withTx } from "../../transaction";
import { folioBalance, reversalRefusal, surnameMatches } from "../domain/rules";
import { toFolioView } from "../domain/view";
import {
  bookingExists,
  bookingOfFolio,
  insertMovedChargeLine,
  insertPaymentLine,
  insertReversalLine,
  stayInRoom,
} from "../repositories/folio";
import {
  findFolio,
  findFolioOfBooking,
  lockBookings,
  lockFolio,
  pendingFolioCharge,
  type FolioRow,
} from "../repositories/records";
import {
  BOOKING_NOT_FOUND,
  FOLIO_LINE_NOT_FOUND,
  FOLIO_NOT_FOUND,
  folioChanged,
  innConflict,
  MANAGE_FOLIOS,
  recordFolio,
} from "./shared";

/**
 * The folio (EPIC-06/D16 to D18): its view, its label for other modules,
 * the payment line `billing` posts, and corrections. Payments themselves
 * are `billing`'s rows and use cases (D17); `billing` calls the tx-scoped
 * functions here inside its own transactions.
 */

const NO_FOLIO_YET: DomainError = {
  code: "not_found",
  message: "The booking has no folio until the guest checks in",
};

/** How a payment line reads on the folio: "Cash", "Telebirr" (D17). */
const METHOD_TEXT: Record<PaymentMethod, string> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room charge",
};

/** What the label reads of a folio. */
export interface FolioLabelFacts {
  booking: { guest: { fullName: string }; room: { number: string } | null };
}

/** The folio's label for other modules (D16): "Room 104 · Ahmed Ali", or the name alone. */
export function folioLabel(folio: FolioLabelFacts): string {
  const { guest, room } = folio.booking;
  return room ? `Room ${room.number} · ${guest.fullName}` : guest.fullName;
}

/** The folio's view as it stands now, inside or outside a transaction. */
export async function folioViewOf(db: Db | Tx, folioId: string): Promise<FolioView | null> {
  const row = await findFolio(db, folioId);
  if (!row) return null;
  return toFolioView(row, await pendingFolioCharge(db, folioId));
}

/**
 * `GET /inn/bookings/{id}/folio` (D16, `inn.folio.manage`): the lines in
 * the order posted, the balance, the charge waiting if any, the guest and
 * the room. A closed folio stays readable. A booking not yet checked in has
 * no folio (`not_found`).
 */
export async function getFolio(
  ctx: Ctx,
  bookingId: string,
): Promise<Result<FolioView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_FOLIOS);
  if (!isUuid(bookingId)) return err(BOOKING_NOT_FOUND);
  const row = await findFolioOfBooking(ctx.db, bookingId);
  if (!row) return err((await bookingExists(ctx.db, bookingId)) ? NO_FOLIO_YET : BOOKING_NOT_FOUND);
  return ok(toFolioView(row, await pendingFolioCharge(ctx.db, row.id)));
}

/**
 * What `billing`'s `settleCharge` needs of a folio charge's folio (D17):
 * it locks the folio's row (after the charge's, D1) and answers whether it
 * is open, its balance, its label and its booking; `null` when there is no
 * such folio.
 */
export async function lockFolioToSettle(
  tx: Tx,
  folioId: string,
): Promise<{ open: boolean; balance: number; label: string; bookingId: string } | null> {
  const row = await lockFolio(tx, folioId);
  if (!row) return null;
  return {
    open: row.status === "open",
    balance: folioBalance(row.lines),
    label: folioLabel(row),
    bookingId: row.bookingId,
  };
}

/**
 * Posts a folio payment's `payment` line, minus its amount (D17), inside
 * `billing`'s transaction, which has locked the open folio and inserted the
 * `Payment`. No permission check of its own: the use case that reaches it
 * has. Adds `folio.changed` on `frontdesk`.
 */
export async function postFolioPayment(
  ctx: Pick<Ctx, "events">,
  tx: Tx,
  payment: {
    folioId: string;
    paymentId: string;
    amount: number;
    method: PaymentMethod;
    postedById: string;
    businessDayId: string;
    at: Date;
  },
): Promise<void> {
  await insertPaymentLine(tx, {
    folioId: payment.folioId,
    paymentId: payment.paymentId,
    amount: payment.amount,
    description: METHOD_TEXT[payment.method],
    postedById: payment.postedById,
    businessDayId: payment.businessDayId,
    postedAt: payment.at,
  });
  folioChanged(ctx, payment.folioId);
}

const invalid = (field: string, message: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field, messages: [message] }],
});

const WRONG_SURNAME = invalid(
  "moveTo.surname",
  "That surname does not match the guest in this room.",
);
const ONLY_ROOM_CHARGES_MOVE = invalid("moveTo", "Only a room charge can be moved to another room");
const SAME_ROOM = invalid("moveTo.roomId", "The charge is already on this room's folio");

/** The other room's stay, locked and checked again (D18's `moveTo`). */
type Target = { bookingId: string; folio: FolioRow; surname: string; roomNumber: string };

/**
 * `POST /inn/folios/{id}/lines/{lineId}/reverse` (D18, `inn.folio.manage`):
 * a `reversal` line with the opposite amount, the reason and `reversesId`;
 * the original stays. Only `night` and `room_charge` lines, once each
 * (`not_reversible`, `already_reversed`), never so the folio would owe the
 * guest (`would_owe_guest` with the balance), and only on an open folio.
 *
 * With `moveTo` a room charge is posted again, for the same payment and
 * amount, on the folio of the guest checked in to that room, whose surname
 * must match (D19's check). The two bookings, then the two folios, are
 * locked in id order (D1). Audited as `folio.reversed`; adds `folio.changed`
 * for each folio.
 */
export async function reverseFolioLine(
  ctx: Ctx,
  folioId: string,
  lineId: string,
  input: ReverseFolioLine,
): Promise<Result<FolioView, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_FOLIOS);
  if (!isUuid(folioId)) return err(FOLIO_NOT_FOUND);
  if (!isUuid(lineId)) return err(FOLIO_LINE_NOT_FOUND);
  const moveTo = input.moveTo;
  if (moveTo && !isUuid(moveTo.roomId)) return err(innConflict("room_not_occupied"));

  return withTx(ctx.db, async (tx): Promise<Result<FolioView, DomainError>> => {
    const bookingId = await bookingOfFolio(tx, folioId);
    if (!bookingId) return err(FOLIO_NOT_FOUND);

    let found: Awaited<ReturnType<typeof stayInRoom>> = null;
    if (moveTo) {
      found = await stayInRoom(tx, moveTo.roomId);
      if (!found?.folio) return err(innConflict("room_not_occupied"));
      if (found.id === bookingId) return err(SAME_ROOM);
    }

    // D1: the bookings, then the folios, each in id order.
    await lockBookings(tx, found ? [bookingId, found.id] : [bookingId]);
    const folioIds = [folioId, ...(found?.folio ? [found.folio.id] : [])].toSorted();
    const locked = new Map<string, FolioRow>();
    for (const id of folioIds) {
      const row = await lockFolio(tx, id);
      if (row) locked.set(id, row);
    }
    const folio = locked.get(folioId);
    if (!folio) return err(FOLIO_NOT_FOUND);
    if (folio.status !== "open") return err(innConflict("folio_closed"));

    let target: Target | null = null;
    if (moveTo && found?.folio) {
      const row = locked.get(found.folio.id);
      const stillThere =
        row?.status === "open" &&
        row.booking.status === "checked_in" &&
        row.booking.room?.id === moveTo.roomId;
      if (!row || !stillThere) return err(innConflict("room_not_occupied"));
      target = {
        bookingId: found.id,
        folio: row,
        surname: row.booking.guest.surname,
        roomNumber: row.booking.room?.number ?? "",
      };
    }

    const line = folio.lines.find((candidate) => candidate.id === lineId);
    if (!line) return err(FOLIO_LINE_NOT_FOUND);
    const refusal = reversalRefusal(line, folio.lines);
    if (refusal === "would_owe_guest") {
      return err(innConflict(refusal, { balance: folioBalance(folio.lines) }));
    }
    if (refusal) return err(innConflict(refusal));
    if (target && line.kind !== "room_charge") return err(ONLY_ROOM_CHARGES_MOVE);
    if (target && moveTo && !surnameMatches(moveTo.surname, target.surname)) {
      return err(WRONG_SURNAME);
    }
    if (target && target.folio.lines.some((other) => other.paymentId === line.paymentId)) {
      return err(SAME_ROOM);
    }

    const now = ctx.clock.now();
    const day = await openDayOf(tx);
    const reversalId = await insertReversalLine(tx, {
      folioId,
      reversesId: line.id,
      amount: line.amount,
      description: `Reversed: ${line.description}`,
      reason: input.reason,
      postedById: ctx.actor.id,
      businessDayId: day?.id ?? null,
      postedAt: now,
    });

    let moved: { folioId: string; lineId: string; room: string } | null = null;
    if (target && line.paymentId) {
      const from = folio.booking.room ? ` · from room ${folio.booking.room.number}` : "";
      const movedId = await insertMovedChargeLine(tx, {
        folioId: target.folio.id,
        paymentId: line.paymentId,
        amount: line.amount,
        description: `${line.description}${from}`,
        postedById: ctx.actor.id,
        businessDayId: day?.id ?? null,
        postedAt: now,
      });
      moved = { folioId: target.folio.id, lineId: movedId, room: target.roomNumber };
      folioChanged(ctx, target.folio.id);
    }

    await recordFolio(ctx, tx, "folio.reversed", { id: folioId, label: folioLabel(folio) }, null, {
      lineId: line.id,
      kind: line.kind,
      description: line.description,
      amount: line.amount,
      reversalId,
      reason: input.reason,
      movedTo: moved,
    });
    folioChanged(ctx, folioId);

    const view = await folioViewOf(tx, folioId);
    if (!view) return err(FOLIO_NOT_FOUND);
    return ok(view);
  });
}
