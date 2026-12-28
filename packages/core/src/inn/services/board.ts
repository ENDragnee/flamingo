import type {
  BoardBooking,
  BoardRoom,
  BookingList,
  BookingListEntry,
  BookingListQuery,
  RoomBoardView,
} from "@waldo/contracts";
import { err, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { addDays, dateOf, nightsOf, type InnDay } from "../domain/dates";
import {
  isArriving,
  isDueOut,
  isLateArrival,
  isNotClosed,
  isOverdue,
  overbookedNights,
  type StayFacts,
} from "../domain/rules";
import { capacityByType, occupancyByNight } from "../repositories/availability";
import {
  boardBookings,
  boardRooms,
  boardRoomTypes,
  listedBookings,
  type ListedBookingRow,
  type ListPosition,
} from "../repositories/board";
import { folioBalances } from "../repositories/records";
import { innDayOf, MANAGE_BOOKINGS, MANAGE_FOLIOS, VIEW_ROOMS } from "./shared";

/**
 * The room board and the Bookings screen's lists (EPIC-06/D21). Every mark
 * is D3's, as of `ctx.clock` in the venue's timezone. The board shows guests'
 * names and no contact, and the balance only to `inn.folio.manage`; the
 * lists are `inn.booking.manage`'s and show the phone (D22).
 */

/** The nights ahead the board checks for overbooking, from the night in progress (D7, D21). */
export const OVERBOOKED_HORIZON_NIGHTS = 30;
/** The past view's page (D21). */
export const PAST_PAGE_SIZE = 50;

const BAD_CURSOR: DomainError = {
  code: "validation",
  message: "Some fields are not valid",
  fields: [{ field: "cursor", messages: ["Start again from the first page"] }],
};

const factsOf = (row: ListedBookingRow): StayFacts => ({
  status: row.status,
  checkInDate: dateOf(row.checkInDate),
  checkOutDate: dateOf(row.checkOutDate),
});

/** A booking as the board's arrivals and departures show it: a name, no contact. */
function boardBooking(row: ListedBookingRow, day: InnDay): BoardBooking {
  const stay = factsOf(row);
  return {
    id: row.id,
    guestName: row.guest.fullName,
    guests: row.guests,
    roomType: { id: row.roomType.id, name: row.roomType.name },
    room: row.room ? { id: row.room.id, number: row.room.number } : null,
    checkInDate: stay.checkInDate,
    checkOutDate: stay.checkOutDate,
    status: row.status,
    late: isLateArrival(stay, day),
    notClosed: isNotClosed(stay, day),
    dueOut: isDueOut(stay, day),
    overdue: isOverdue(stay, day),
  };
}

/**
 * `GET /inn/board` (D21, spec "Room board", "Morning view", "Overdue
 * departure"): every live room with its stay and its arrival, the chips'
 * counts, the arrivals (by type and not closed included) and departures,
 * and each type's overbooked nights of the next 30.
 */
export async function roomBoard(ctx: Ctx): Promise<Result<RoomBoardView, DomainError>> {
  ctx.access.assert(ctx.actor, VIEW_ROOMS);
  const { day, settings } = await innDayOf(ctx, ctx.db);
  const [rooms, bookings, types] = await Promise.all([
    boardRooms(ctx.db),
    boardBookings(ctx.db, day),
    boardRoomTypes(ctx.db),
  ]);

  const inHouse = bookings.filter((row) => row.status === "checked_in");
  const booked = bookings.filter((row) => row.status === "booked");
  const arriving = booked.filter((row) => isArriving(factsOf(row), day));
  const arrivals = booked.filter(
    (row) => isArriving(factsOf(row), day) || isNotClosed(factsOf(row), day),
  );
  const departures = inHouse
    .filter((row) => isDueOut(factsOf(row), day))
    .toSorted((a, b) => a.checkOutDate.getTime() - b.checkOutDate.getTime());

  const showBalance = ctx.access.can(ctx.actor, MANAGE_FOLIOS);
  const balances = showBalance
    ? await folioBalances(
        ctx.db,
        inHouse.flatMap((row) => (row.folio ? [row.folio.id] : [])),
      )
    : new Map<string, number>();

  const stayIn = new Map(inHouse.flatMap((row) => (row.roomId ? [[row.roomId, row]] : [])));
  // Oldest check-in first, so back-to-back arrivals show the one due now.
  const arrivalIn = new Map<string, ListedBookingRow>();
  for (const row of arriving) {
    if (row.roomId && !arrivalIn.has(row.roomId)) arrivalIn.set(row.roomId, row);
  }

  const boardRoomsView: BoardRoom[] = rooms.map((room) => {
    const stay = stayIn.get(room.id);
    const arrival = arrivalIn.get(room.id);
    const facts = stay && factsOf(stay);
    return {
      id: room.id,
      number: room.number,
      floor: room.floor,
      roomType: { id: room.roomType.id, name: room.roomType.name },
      status: room.status,
      outOfOrderNote: room.outOfOrderNote,
      stay:
        stay && facts
          ? {
              bookingId: stay.id,
              guestName: stay.guest.fullName,
              checkOutDate: facts.checkOutDate,
              dueOut: isDueOut(facts, day),
              overdue: isOverdue(facts, day),
              ...(showBalance && { balance: (stay.folio && balances.get(stay.folio.id)) ?? 0 }),
            }
          : null,
      arrival: arrival
        ? {
            bookingId: arrival.id,
            guestName: arrival.guest.fullName,
            late: isLateArrival(factsOf(arrival), day),
          }
        : null,
      version: room.version,
    };
  });

  const horizon = addDays(day.currentNight, OVERBOOKED_HORIZON_NIGHTS);
  const nights = nightsOf(day.currentNight, horizon);
  const typeIds = types.map((type) => type.id);
  const [capacity, occupancy] = await Promise.all([
    capacityByType(ctx.db, typeIds),
    occupancyByNight(ctx.db, { roomTypeIds: typeIds, from: day.currentNight, to: horizon }),
  ]);
  const overbooked = types.flatMap((type) => {
    const over = overbookedNights(
      capacity.get(type.id) ?? 0,
      occupancy.get(type.id) ?? new Map(),
      nights,
    );
    return over.length > 0 ? [{ roomType: { id: type.id, name: type.name }, nights: over }] : [];
  });

  const countRooms = (...statuses: string[]) =>
    rooms.filter((room) => statuses.includes(room.status)).length;
  return ok({
    today: day.today,
    currentNight: day.currentNight,
    checkInTime: settings.checkInTime,
    checkOutTime: settings.checkOutTime,
    counts: {
      inHouse: inHouse.length,
      arrivals: arriving.length,
      dueOut: departures.length,
      needsCleaning: countRooms("dirty", "cleaning"),
      outOfOrder: countRooms("out_of_order"),
      vacantReady: countRooms("ready"),
    },
    rooms: boardRoomsView,
    arrivals: arrivals.map((row) => boardBooking(row, day)),
    departures: departures.map((row) => boardBooking(row, day)),
    overbooked,
  });
}

// ── The Bookings screen (D21) ─────────────────────────────────────────────

/** A row's end: when it was checked out, cancelled or marked no-show. */
const endOf = (row: ListedBookingRow) => row.checkedOutAt ?? row.endedAt;

/** The `nextCursor` after `row`: its end and id, opaque to the screen. */
export function cursorAfter(row: { id: string; end: Date }): string {
  return Buffer.from(JSON.stringify([row.end.toISOString(), row.id])).toString("base64url");
}

/** The position a cursor names, or `null` when it is not one this list gave. */
export function positionOf(cursor: string): ListPosition | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [end, id] = value as unknown[];
    if (typeof end !== "string" || typeof id !== "string") return null;
    const endAt = new Date(end);
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if (Number.isNaN(endAt.getTime()) || !uuid.test(id)) return null;
    return { endAt, id };
  } catch {
    return null;
  }
}

/**
 * `GET /inn/bookings?view=&q=&cursor=` (D21): one view's bookings with the
 * guest's phone, the dates, the status, D3's marks and the folio's balance
 * once checked in. `q` matches the guest's name, surname or phone, or the
 * room number. `past` is 50 a page, newest end first; the cursor is only
 * read there.
 */
export async function listBookings(
  ctx: Ctx,
  query: BookingListQuery,
): Promise<Result<BookingList, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE_BOOKINGS);
  const paged = query.view === "past";
  let after: ListPosition | undefined;
  if (paged && query.cursor) {
    const position = positionOf(query.cursor);
    if (!position) return err(BAD_CURSOR);
    after = position;
  }
  const { day } = await innDayOf(ctx, ctx.db);
  const rows = await listedBookings(ctx.db, {
    view: query.view,
    day,
    q: query.q || undefined,
    after,
    limit: paged ? PAST_PAGE_SIZE + 1 : undefined,
  });
  const page = paged ? rows.slice(0, PAST_PAGE_SIZE) : rows;
  const balances = await folioBalances(
    ctx.db,
    page.flatMap((row) => (row.folio ? [row.folio.id] : [])),
  );

  const last = page.at(-1);
  const lastEnd = last && endOf(last);
  return ok({
    view: query.view,
    bookings: page.map((row): BookingListEntry => ({
      ...boardBooking(row, day),
      phone: row.guest.phone,
      balance: row.folio ? (balances.get(row.folio.id) ?? 0) : null,
      endedAt: endOf(row)?.toISOString() ?? null,
    })),
    nextCursor:
      paged && rows.length > PAST_PAGE_SIZE && last && lastEnd
        ? cursorAfter({ id: last.id, end: lastEnd })
        : null,
  });
}
