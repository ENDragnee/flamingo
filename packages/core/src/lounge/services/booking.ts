import type {
  CreateReservation,
  ReservationClash,
  ReservationView,
  UpdateReservation,
} from "@waldo/contracts";
import type { Tx } from "@waldo/db";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { RECORD_CHANGED, withTx } from "../../transaction";
import { localTimeOf } from "../domain/local-time";
import {
  capacityWarning,
  isChangeable,
  reservationWindow,
  startsTooLongAgo,
  type ReservationWindow,
} from "../domain/reservation";
import {
  findClash,
  insertReservation,
  lockLiveSection,
  lockLiveTable,
  sectionLoad,
  updateBooking,
  type BookingData,
  type ClashRow,
  type PlaceSection,
  type PlaceTable,
} from "../repositories/booking";
import {
  findReservation,
  isOverlapViolation,
  lockReservation,
  type ReservationRow,
} from "../repositories/reservations";
import { loungeSettings } from "../repositories/settings";
import {
  BOOK,
  RESERVATION_NOT_FOUND,
  recordReservation,
  reservationChanged,
  reservationViewFor,
} from "./shared";

/**
 * Booking and changing a reservation (FEATURE-0502; EPIC-05/D3 to D7, D13,
 * D14). Both check `lounge.reservation.book`, lock the place (D3),
 * run the overlap rule and the two warnings, and audit what they saved.
 */

const invalid = (field: string, message: string): DomainError => ({
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field, messages: [message] }],
});
const NO_SUCH_TABLE = invalid("tableId", "No such table");
const NO_SUCH_SECTION = invalid("sectionId", "No such section");
const STARTS_TOO_LONG_AGO = invalid("time", "The start is more than 30 minutes ago");
const NOT_BOOKED: DomainError = {
  code: "conflict",
  message: "Only a booked reservation can be changed",
  details: { reason: "not_booked" },
};

/** What a booking asks for, as both create and change send it. */
interface BookingInput {
  guestName: string;
  phone: string;
  partySize: number;
  date: string;
  time: string;
  minutes: number;
  tableId?: string | undefined;
  sectionId?: string | undefined;
  note?: string | undefined;
  confirmOverCapacity?: boolean | undefined;
  confirmSectionFull?: boolean | undefined;
}

/** The place a booking names, locked against removal (D3). */
type Place = { kind: "table"; table: PlaceTable } | { kind: "section"; section: PlaceSection };

/** What the reservation was before a change, for the warnings it need not ask again (D6, D7). */
interface Previous {
  id: string;
  slot: ReservationWindow;
  tableId: string | null;
  sectionId: string | null;
  partySize: number;
  overCapacityOk: boolean;
}

/** What the checks decided: the row to save and what staff confirmed. */
interface Checked {
  data: BookingData;
  sectionFullConfirmed: boolean;
}

/**
 * `POST /reservations` (D3): books a live table or "any table" in a live
 * section, from the venue's local date and time, for `minutes` or the
 * default length (D4). Refused when the start is more than 30 minutes ago,
 * when the table meets another live booking (D5), and, unless confirmed,
 * when the party is larger than the table or the section looks full (D6).
 */
export async function createReservation(
  ctx: Ctx,
  input: CreateReservation,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, BOOK);
  try {
    return await withTx(ctx.db, (tx) => createReservationIn(ctx, tx, input));
  } catch (error) {
    const lost = await reservationRaceRefusal(ctx, error, input);
    if (lost) return err(lost);
    throw error;
  }
}

/**
 * `createReservation`'s body inside a caller's transaction, for confirming
 * a website request (EPIC-08/D11): the same permission, checks, warnings,
 * row, audit entry and signal. A refusal writes nothing, because every check
 * runs before the insert. A lost race on the table throws out of `tx`; the
 * caller maps it with `reservationRaceRefusal` once the transaction has ended.
 */
export async function createReservationIn(
  ctx: Ctx,
  tx: Tx,
  input: CreateReservation,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, BOOK);
  const settings = await loungeSettings(tx);
  const minutes = input.minutes ?? settings.reservationDefaultMinutes;
  const slot = reservationWindow(input.date, input.time, minutes, settings.timezone);
  if (startsTooLongAgo(slot.startsAt, ctx.clock.now())) return err(STARTS_TOO_LONG_AGO);

  const checked = await check(ctx, tx, { ...input, minutes }, slot, settings.timezone);
  if (!checked.ok) return checked;
  const { data, sectionFullConfirmed } = checked.value;

  const created = await insertReservation(tx, {
    ...data,
    createdById: ctx.actor.id,
  });
  await recordReservation(ctx, tx, "reservation.created", created, null, {
    ...snapshot(created),
    sectionFullConfirmed,
  });
  reservationChanged(ctx, created.id);
  return ok(reservationViewFor(ctx, created));
}

/**
 * The answer to a create that lost the race for its table (D5): `overlap`
 * with the booking the database kept, read once the aborted transaction has
 * ended. `null` for any other error, which the caller throws again.
 */
export async function reservationRaceRefusal(
  ctx: Pick<Ctx, "db">,
  error: unknown,
  input: CreateReservation,
): Promise<DomainError | null> {
  if (!isOverlapViolation(error) || input.tableId === undefined) return null;
  const settings = await loungeSettings(ctx.db);
  const minutes = input.minutes ?? settings.reservationDefaultMinutes;
  const slot = reservationWindow(input.date, input.time, minutes, settings.timezone);
  return lostRace(ctx, error, input.tableId, slot);
}

/**
 * `PATCH /reservations/{id}` (D7): changes a booked reservation's guest,
 * phone, party, window, place and note, with its `version` (DEC-0020). A
 * changed window or place runs the overlap rule and the warnings again; a
 * warning already confirmed for the same table and party, or the same
 * section and window, is not asked again. Any other state is `not_booked`.
 * A change that leaves the phone out keeps the saved one; whoever may book
 * may also replace it, even without seeing it (`lounge.reservation.contact`).
 */
export async function changeReservation(
  ctx: Ctx,
  id: string,
  input: UpdateReservation,
): Promise<Result<ReservationView, DomainError>> {
  ctx.access.assert(ctx.actor, BOOK);
  if (!isUuid(id)) return err(RESERVATION_NOT_FOUND);
  let slot: ReservationWindow | undefined;
  try {
    return await withTx(ctx.db, async (tx): Promise<Result<ReservationView, DomainError>> => {
      const before = await lockReservation(tx, id);
      if (!before) return err(RESERVATION_NOT_FOUND);
      if (!isChangeable(before.status)) return err(NOT_BOOKED);
      if (before.version !== input.version) return err(RECORD_CHANGED);

      const settings = await loungeSettings(tx);
      slot = reservationWindow(input.date, input.time, input.minutes, settings.timezone);
      const moved = slot.startsAt.getTime() !== before.startsAt.getTime();
      if (moved && startsTooLongAgo(slot.startsAt, ctx.clock.now())) {
        return err(STARTS_TOO_LONG_AGO);
      }

      // Left out by staff who are not shown the phone: the saved one stays (D7).
      const booking = { ...input, phone: input.phone ?? before.phone };
      const checked = await check(ctx, tx, booking, slot, settings.timezone, {
        id: before.id,
        slot: before,
        tableId: before.tableId,
        sectionId: before.sectionId,
        partySize: before.partySize,
        overCapacityOk: before.overCapacityOk,
      });
      if (!checked.ok) return checked;

      const updated = await updateBooking(tx, id, input.version, checked.value.data);
      if (!updated.ok) return updated;
      const after = (await findReservation(tx, id))!;
      await recordReservation(
        ctx,
        tx,
        "reservation.changed",
        after,
        snapshot(before),
        snapshot(after),
      );
      reservationChanged(ctx, id);
      return ok(reservationViewFor(ctx, after));
    });
  } catch (error) {
    const lost = await lostRace(ctx, error, input.tableId, slot, id);
    if (lost) return err(lost);
    throw error;
  }
}

/**
 * The place, the overlap rule and the warnings (D3, D5, D6), in that order:
 * an overlap cannot be confirmed away, so it is told first.
 */
async function check(
  ctx: Ctx,
  tx: Tx,
  input: BookingInput,
  slot: ReservationWindow,
  timeZone: string,
  previous?: Previous,
): Promise<Result<Checked, DomainError>> {
  const place = await lockPlace(tx, input);
  if (!place.ok) return place;
  const base = {
    guestName: input.guestName,
    phone: input.phone,
    partySize: input.partySize,
    startsAt: slot.startsAt,
    endsAt: slot.endsAt,
    note: input.note ?? null,
  };

  if (place.value.kind === "table") {
    const { table } = place.value;
    const clash = await findClash(tx, table.id, slot, previous?.id);
    if (clash) return err(overlap(table.label, clash, timeZone));

    const over = capacityWarning(input.partySize, table.seats);
    const confirmedBefore =
      previous !== undefined &&
      previous.overCapacityOk &&
      previous.tableId === table.id &&
      input.partySize <= previous.partySize;
    if (over && !input.confirmOverCapacity && !confirmedBefore) {
      return err({
        code: "conflict",
        message: `${table.label} seats ${over.seats}. Book it for ${over.partySize} anyway?`,
        details: {
          reason: "over_capacity",
          seats: over.seats,
          partySize: over.partySize,
        },
      });
    }
    return ok({
      data: {
        ...base,
        tableId: table.id,
        sectionId: null,
        overCapacityOk: over !== null,
      },
      sectionFullConfirmed: false,
    });
  }

  const { section } = place.value;
  const load = await sectionLoad(tx, section.id, slot, previous?.id);
  const full = load.reservations >= load.tables;
  const unchanged =
    previous !== undefined &&
    previous.sectionId === section.id &&
    previous.slot.startsAt.getTime() === slot.startsAt.getTime() &&
    previous.slot.endsAt.getTime() === slot.endsAt.getTime();
  if (full && !input.confirmSectionFull && !unchanged) {
    return err({
      code: "conflict",
      message: `${section.name} looks full then: ${load.reservations} bookings for ${load.tables} tables. Book it anyway?`,
      details: {
        reason: "section_full",
        count: load.reservations,
        tables: load.tables,
      },
    });
  }
  return ok({
    data: {
      ...base,
      tableId: null,
      sectionId: section.id,
      overCapacityOk: false,
    },
    sectionFullConfirmed: full && input.confirmSectionFull === true,
  });
}

/** The live table or section the booking names, locked until commit (D3). */
async function lockPlace(tx: Tx, input: BookingInput): Promise<Result<Place, DomainError>> {
  if (input.tableId !== undefined) {
    const table = await lockLiveTable(tx, input.tableId);
    return table ? ok({ kind: "table", table }) : err(NO_SUCH_TABLE);
  }
  const section = input.sectionId === undefined ? null : await lockLiveSection(tx, input.sectionId);
  return section ? ok({ kind: "section", section }) : err(NO_SUCH_SECTION);
}

/** The `overlap` answer with the clashing booking (D5). */
function overlap(label: string, clash: ClashRow, timeZone: string): DomainError {
  const view: ReservationClash = {
    id: clash.id,
    guestName: clash.guestName,
    startsAt: clash.startsAt.toISOString(),
    endsAt: clash.endsAt.toISOString(),
  };
  const from = localTimeOf(clash.startsAt, timeZone);
  const to = localTimeOf(clash.endsAt, timeZone);
  return {
    code: "conflict",
    message: `${label} is booked for ${clash.guestName} from ${from} to ${to}. Choose another table or time.`,
    details: { reason: "overlap", clash: view },
  };
}

/**
 * Two bookings saved at the same moment (D5): the database kept the other
 * one (`reservation_no_overlap`, SQLSTATE 23P01), so read it, now committed,
 * and give the same `overlap` answer. `null` for any other error.
 */
async function lostRace(
  ctx: Pick<Ctx, "db">,
  error: unknown,
  tableId: string | undefined,
  slot: ReservationWindow | undefined,
  exceptId?: string,
): Promise<DomainError | null> {
  if (!isOverlapViolation(error) || tableId === undefined || slot === undefined) return null;
  const clash = await findClash(ctx.db, tableId, slot, exceptId);
  if (!clash) return null;
  const settings = await loungeSettings(ctx.db);
  return overlap(clash.table?.label ?? "This table", clash, settings.timezone);
}

/** What the audit entry keeps of a booking (D14); the phone included. */
function snapshot(row: ReservationRow) {
  return {
    guestName: row.guestName,
    phone: row.phone,
    partySize: row.partySize,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    tableId: row.tableId,
    table: row.table?.label ?? null,
    sectionId: row.sectionId,
    section: row.section?.name ?? null,
    note: row.note,
    overCapacityOk: row.overCapacityOk,
  };
}
