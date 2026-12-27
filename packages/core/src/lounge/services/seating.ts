import type { ReservationView, SeatableTable, SeatReservation } from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { openBillForSeating } from "../../service";
import { lockActiveWaiter, notifier } from "../../staff";
import { withTx } from "../../transaction";
import { compareLabels } from "../../venue";
import { localTimeOf } from "../domain/local-time";
import {
  canSeat,
  capacityWarning,
  seatableTables as freeTables,
  type ReservationWindow,
  type SeatingReservation,
} from "../domain/reservation";
import {
  findReservation,
  isOverlapViolation,
  lockReservation,
  type ReservationRow,
} from "../repositories/reservations";
import {
  findTableClash,
  lockSeatingTable,
  markSeated,
  seatingCandidates,
  type SeatingTable,
} from "../repositories/seating";
import { loungeSettings } from "../repositories/settings";
import {
  recordReservation,
  RESERVATION_NOT_FOUND,
  reservationChanged,
  reservationViewFor,
  SEAT,
} from "./shared";

/**
 * Seating a booked reservation (EPIC-05/D8): the table it may take, who owns
 * its bill, and the bill `service` opens in the same transaction.
 */

/** Who opens bills on the floor, so a waiter seating an unassigned table owns its bill. */
const OPEN_BILL = "service.bill.open";

const NOT_BOOKED: DomainError = {
  code: "conflict",
  message: "Only a booked reservation can be seated",
  details: { reason: "not_booked" },
};
const NOT_SEATABLE_NOW: DomainError = {
  code: "conflict",
  message:
    "This reservation can be seated from 2 hours before it starts until it ends. A guest who comes later is a walk-in.",
  details: { reason: "not_seatable_now" },
};
const NO_SUCH_TABLE: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "tableId", messages: ["Choose a table on the floor"] }],
};
const OTHER_SECTION = (section: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "tableId", messages: [`Choose a table in ${section}`] }],
});
const WHO_SERVES: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "ownerId", messages: ["Who is serving this table?"] }],
};
const NOT_A_WAITER: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "ownerId", messages: ["Choose a waiter who is on shift"] }],
};

/** A refusal after a write, thrown so `withTx` rolls the write back. */
class Refused extends Error {
  constructor(readonly error: DomainError) {
    super(error.message);
  }
}

/**
 * The window a seated reservation holds from `now`: from now when the guest
 * comes early, else from its start, until its end (as `seatableTables`).
 */
function heldWindow(row: ReservationWindow, now: Date): ReservationWindow {
  return { startsAt: now < row.startsAt ? now : row.startsAt, endsAt: row.endsAt };
}

function seatingReservation(row: ReservationRow): SeatingReservation {
  return {
    id: row.id,
    startsAt: row.startsAt,
    endsAt: row.endsAt,
    sectionId: row.tableId === null ? row.sectionId : null,
    tableId: row.tableId,
    tableSectionId: row.table?.section.id ?? null,
  };
}

/**
 * Seats a booked reservation at `input.tableId` and opens its bill (D8),
 * in one transaction: lock the reservation, check the seating window, the
 * table (a section booking stays in its section), the capacity and the
 * overlap rule on that table, choose the bill's owner (the table's waiter,
 * else `ownerId`, an active waiter, else the actor when they open bills),
 * open the bill through `service`, then `booked → seated`. Any refusal
 * leaves nothing written. The owner is told when someone else seated.
 */
export async function seatReservation(
  ctx: Ctx,
  id: string,
  input: SeatReservation,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, SEAT);
  if (!isUuid(id)) return err(RESERVATION_NOT_FOUND);
  const { timezone } = await loungeSettings(ctx.db);
  const notices = notifier(ctx);

  let chosenLabel: string | null = null;
  let result: Result<ReservationView, DomainError>;
  try {
    result = await withTx(ctx.db, async (tx): Promise<Result<ReservationView, DomainError>> => {
      const row = await lockReservation(tx, id);
      if (!row) return err(RESERVATION_NOT_FOUND);
      if (row.status !== "booked") return err(NOT_BOOKED);
      const now = ctx.clock.now();
      if (!canSeat(row, now)) return err(NOT_SEATABLE_NOW);

      const table = isUuid(input.tableId) ? await lockSeatingTable(tx, input.tableId) : null;
      if (!table) return err(NO_SUCH_TABLE);
      chosenLabel = table.label;
      if (row.tableId === null && row.section && table.sectionId !== row.section.id) {
        return err(OTHER_SECTION(row.section.name));
      }

      const overCapacity = capacityWarning(row.partySize, table.seats);
      const confirmed =
        input.confirmOverCapacity === true || (table.id === row.tableId && row.overCapacityOk);
      if (overCapacity && !confirmed) {
        return err({
          code: "conflict",
          message: `${table.label} seats ${table.seats}. Seat ${row.partySize} there anyway?`,
          details: { reason: "over_capacity", ...overCapacity },
        });
      }

      const clash = await findTableClash(tx, table.id, row.id, heldWindow(row, now));
      if (clash) return err(overlap(table.label, clash, timezone));

      const owner = await billOwner(ctx, tx, table, input.ownerId);
      if (!owner.ok) return owner;

      const bill = await openBillForSeating(ctx, tx, {
        tableId: table.id,
        ownerId: owner.value.id,
      });
      if (!bill.ok) return bill;

      const seated = await markSeated(tx, row.id, {
        tableId: table.id,
        billId: bill.value.id,
        seatedAt: now,
        seatedById: ctx.actor.id,
        overCapacityOk: overCapacity !== null,
      });
      // The row is locked and booked, so this is only a safety net; the bill must not stay.
      if (!seated.ok) throw new Refused(seated.error);

      await recordReservation(
        ctx,
        tx,
        "reservation.seated",
        row,
        { status: "booked", table: row.table?.label ?? null },
        {
          status: "seated",
          table: table.label,
          tableId: table.id,
          billId: bill.value.id,
          owner: owner.value.name,
          ownerId: owner.value.id,
          ...(row.table && row.table.id !== table.id && { bookedTable: row.table.label }),
          ...(overCapacity && { overCapacityOk: true }),
        },
      );
      if (owner.value.id !== ctx.actor.id) {
        await notices.notify(tx, {
          recipientId: owner.value.id,
          kind: "reservation_seated",
          title: `${table.label}: ${row.guestName}, party of ${row.partySize}, is seated`,
          href: `/floor/bills/${bill.value.id}`,
          entityType: "reservation",
          entityId: row.id,
        });
      }
      reservationChanged(ctx, row.id);
      const after = await findReservation(tx, row.id);
      return ok(reservationViewFor(ctx, after!));
    });
  } catch (error) {
    if (error instanceof Refused) return err(error.error);
    if (!isOverlapViolation(error)) throw error;
    // Another reservation took the table at the same moment: name it.
    const row = await findReservation(ctx.db, id);
    const clash =
      row && (await findTableClash(ctx.db, input.tableId, id, heldWindow(row, ctx.clock.now())));
    if (!clash) throw error;
    return err(overlap(chosenLabel, clash, timezone));
  }
  if (result.ok) await notices.cleared();
  return result;
}

/**
 * Who owns the seated table's bill (D8): its assigned waiter; else
 * `ownerId`, which must be an active waiter (share-locked, DEC-0035); else
 * the actor, when they open bills. Otherwise the screen asks "Who is
 * serving this table?".
 */
async function billOwner(
  ctx: Ctx,
  tx: Tx,
  table: SeatingTable,
  ownerId: string | undefined,
): Promise<Result<{ id: string; name: string }, DomainError>> {
  if (table.waiter) return ok(table.waiter);
  if (ownerId !== undefined) {
    const waiter = isUuid(ownerId) ? await lockActiveWaiter(tx, ownerId) : null;
    return waiter ? ok(waiter) : err(NOT_A_WAITER);
  }
  if (ctx.access.can(ctx.actor, OPEN_BILL)) return ok({ id: ctx.actor.id, name: ctx.actor.name });
  return err(WHO_SERVES);
}

/** D5's answer: "V1 is booked for Saba from 21:00 to 00:00. Choose another table or time." */
function overlap(
  label: string | null,
  clash: { id: string; guestName: string; startsAt: Date; endsAt: Date },
  timezone: string,
): DomainError {
  const from = localTimeOf(clash.startsAt, timezone);
  const to = localTimeOf(clash.endsAt, timezone);
  return {
    code: "conflict",
    message: `${label ?? "That table"} is booked for ${clash.guestName} from ${from} to ${to}. Choose another table or time.`,
    details: {
      reason: "overlap",
      clash: {
        id: clash.id,
        guestName: clash.guestName,
        startsAt: clash.startsAt.toISOString(),
        endsAt: clash.endsAt.toISOString(),
      },
    },
  };
}

/**
 * The tables a booked reservation may be seated at now (D8): free tables
 * (live, no open bill, no other live reservation meeting its window), its
 * own table first, then its section's, then the rest; for a section
 * booking only that section's. Each in floor order.
 */
export async function listSeatableTables(
  ctx: Ctx,
  id: string,
): Promise<Result<SeatableTable[], DomainError>> {
  ctx.access.assert(ctx.actor, SEAT);
  if (!isUuid(id)) return err(RESERVATION_NOT_FOUND);
  const row = await findReservation(ctx.db, id);
  if (!row) return err(RESERVATION_NOT_FOUND);
  if (row.status !== "booked") return err(NOT_BOOKED);

  const now = ctx.clock.now();
  const sections = await seatingCandidates(ctx.db, heldWindow(row, now));
  const candidates = sections.flatMap((section) =>
    [...section.tables]
      .sort((a, b) => compareLabels(a.label, b.label))
      .map((table) => ({
        id: table.id,
        label: table.label,
        seats: table.seats,
        sectionId: section.id,
        section: { id: section.id, name: section.name },
        waiter: table.waiter,
        hasOpenBill: table.bills.length > 0,
        reservations: table.reservations,
      })),
  );
  return ok(
    freeTables(seatingReservation(row), candidates, now).map((table) => ({
      id: table.id,
      label: table.label,
      seats: table.seats,
      section: table.section,
      waiter: table.waiter,
      booked: table.id === row.tableId,
      overCapacity: capacityWarning(row.partySize, table.seats) !== null,
    })),
  );
}
