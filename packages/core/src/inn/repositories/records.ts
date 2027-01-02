import { Prisma, type Db, type Tx } from "@waldo/db";
import { err, ok, type Result } from "@waldo/shared";

/**
 * The inn rows every use case shares (EPIC-06/D1): what each view selects,
 * and the locks. Lock in D1's order when a use case takes more than one row:
 * room types by id, then bookings by id, then rooms by id, then folios by id.
 * Each feature adds its own queries in a file of its own beside this one.
 */

const person = { select: { id: true, name: true } } as const;
const named = { select: { id: true, name: true } } as const;

export const BOOKING_SELECT = {
  id: true,
  guestId: true,
  roomTypeId: true,
  roomId: true,
  guests: true,
  checkInDate: true,
  checkOutDate: true,
  status: true,
  note: true,
  createdAt: true,
  checkedInAt: true,
  checkedOutAt: true,
  endedAt: true,
  version: true,
  guest: {
    select: {
      id: true,
      fullName: true,
      surname: true,
      phone: true,
      idDocumentType: true,
      idNumber: true,
    },
  },
  roomType: { select: { id: true, name: true, nightlyRate: true, maxGuests: true } },
  room: { select: { id: true, number: true, roomTypeId: true, status: true } },
  createdBy: person,
  folio: { select: { id: true, status: true } },
} as const satisfies Prisma.BookingSelect;
export type BookingRow = Prisma.BookingGetPayload<{ select: typeof BOOKING_SELECT }>;

export const ROOM_SELECT = {
  id: true,
  number: true,
  floor: true,
  roomTypeId: true,
  status: true,
  outOfOrderNote: true,
  removedAt: true,
  version: true,
  roomType: named,
} as const satisfies Prisma.RoomSelect;
export type RoomRow = Prisma.RoomGetPayload<{ select: typeof ROOM_SELECT }>;

export const ROOM_TYPE_SELECT = {
  id: true,
  name: true,
  maxGuests: true,
  nightlyRate: true,
  description: true,
  version: true,
} as const satisfies Prisma.RoomTypeSelect;
export type RoomTypeRow = Prisma.RoomTypeGetPayload<{ select: typeof ROOM_TYPE_SELECT }>;

export const FOLIO_LINE_SELECT = {
  id: true,
  kind: true,
  description: true,
  amount: true,
  nightDate: true,
  paymentId: true,
  payment: { select: { reference: true } },
  reversesId: true,
  reason: true,
  postedAt: true,
  postedBy: person,
} as const satisfies Prisma.FolioLineSelect;
export type FolioLineRow = Prisma.FolioLineGetPayload<{ select: typeof FOLIO_LINE_SELECT }>;

export const FOLIO_SELECT = {
  id: true,
  bookingId: true,
  status: true,
  openedAt: true,
  closedAt: true,
  booking: {
    select: {
      id: true,
      status: true,
      checkInDate: true,
      checkOutDate: true,
      roomTypeId: true,
      guest: { select: { id: true, fullName: true, surname: true } },
      room: { select: { id: true, number: true } },
    },
  },
  // Ids are UUIDv7: the order they were posted.
  lines: { select: FOLIO_LINE_SELECT, orderBy: [{ postedAt: "asc" }, { id: "asc" }] },
} as const satisfies Prisma.FolioSelect;
export type FolioRow = Prisma.FolioGetPayload<{ select: typeof FOLIO_SELECT }>;

// ── Reads ─────────────────────────────────────────────────────────────────

export function findBooking(db: Db | Tx, id: string): Promise<BookingRow | null> {
  return db.booking.findUnique({ where: { id }, select: BOOKING_SELECT });
}

/** A room, removed ones included; `null` when there is none with this id. */
export function findRoom(db: Db | Tx, id: string): Promise<RoomRow | null> {
  return db.room.findUnique({ where: { id }, select: ROOM_SELECT });
}

export function findRoomType(db: Db | Tx, id: string): Promise<RoomTypeRow | null> {
  return db.roomType.findUnique({ where: { id }, select: ROOM_TYPE_SELECT });
}

export function findFolio(db: Db | Tx, id: string): Promise<FolioRow | null> {
  return db.folio.findUnique({ where: { id }, select: FOLIO_SELECT });
}

/** A booking's folio, once it has one (check-in opens it, D11). */
export function findFolioOfBooking(db: Db | Tx, bookingId: string): Promise<FolioRow | null> {
  return db.folio.findUnique({ where: { bookingId }, select: FOLIO_SELECT });
}

/** Each folio's balance, Σ its lines (D16); a folio with no line is 0. */
export async function folioBalances(db: Db | Tx, folioIds: readonly string[]) {
  const balances = new Map<string, number>(folioIds.map((id) => [id, 0]));
  if (folioIds.length === 0) return balances;
  const rows = await db.folioLine.groupBy({
    by: ["folioId"],
    where: { folioId: { in: [...folioIds] } },
    _sum: { amount: true },
  });
  for (const row of rows) balances.set(row.folioId, row._sum.amount ?? 0);
  return balances;
}

/** The gateway charge waiting on a folio, if any (`gateway_charge_one_pending_folio`). */
export function pendingFolioCharge(db: Db | Tx, folioId: string) {
  return db.gatewayCharge.findFirst({
    where: { folioId, status: "pending" },
    select: { id: true, method: true, amount: true, expiresAt: true },
  });
}

// ── Locks (D1) ────────────────────────────────────────────────────────────

const sorted = (ids: readonly string[]) => [...new Set(ids)].toSorted();

/**
 * Locks room types' rows, by id, for the rest of the transaction, and reads
 * them. Every write that adds occupancy takes it before counting, so two
 * bookings for a type's last room queue (D7). Missing ids are left out.
 */
export async function lockRoomTypes(tx: Tx, ids: readonly string[]): Promise<RoomTypeRow[]> {
  for (const id of sorted(ids)) {
    await tx.$queryRaw`SELECT 1 FROM "RoomType" WHERE "id" = ${id}::uuid FOR UPDATE`;
  }
  return tx.roomType.findMany({
    where: { id: { in: sorted(ids) } },
    select: ROOM_TYPE_SELECT,
    orderBy: { id: "asc" },
  });
}

/** Locks one room type's row and reads it; `null` when there is none. */
export async function lockRoomType(tx: Tx, id: string): Promise<RoomTypeRow | null> {
  const [row] = await lockRoomTypes(tx, [id]);
  return row ?? null;
}

/** Locks a booking's row, so two staff acting on it queue (D2), and reads it. */
export async function lockBooking(tx: Tx, id: string): Promise<BookingRow | null> {
  await tx.$queryRaw`SELECT 1 FROM "Booking" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return findBooking(tx, id);
}

/** Locks bookings' rows, by id, and reads them in that order (D1). */
export async function lockBookings(tx: Tx, ids: readonly string[]): Promise<BookingRow[]> {
  const rows: BookingRow[] = [];
  for (const id of sorted(ids)) {
    const row = await lockBooking(tx, id);
    if (row) rows.push(row);
  }
  return rows;
}

/** Locks a room's row and reads it, removed or not; `null` when there is none. */
export async function lockRoom(tx: Tx, id: string): Promise<RoomRow | null> {
  await tx.$queryRaw`SELECT 1 FROM "Room" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return findRoom(tx, id);
}

/** Locks rooms' rows, by id, and reads them in that order (D1, a move's two rooms). */
export async function lockRooms(tx: Tx, ids: readonly string[]): Promise<RoomRow[]> {
  const rows: RoomRow[] = [];
  for (const id of sorted(ids)) {
    const row = await lockRoom(tx, id);
    if (row) rows.push(row);
  }
  return rows;
}

/** Locks a folio's row and reads it with its lines; `null` when there is none. */
export async function lockFolio(tx: Tx, id: string): Promise<FolioRow | null> {
  await tx.$queryRaw`SELECT 1 FROM "Folio" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return findFolio(tx, id);
}

/**
 * Locks a folio that must be open (D17, D18): `not_found` when there is
 * none, `folio_closed` once check-out closed it.
 */
export async function lockOpenFolio(
  tx: Tx,
  id: string,
): Promise<Result<FolioRow, "not_found" | "folio_closed">> {
  const folio = await lockFolio(tx, id);
  if (!folio) return err("not_found" as const);
  if (folio.status !== "open") return err("folio_closed" as const);
  return ok(folio);
}

// ── Database refusals ─────────────────────────────────────────────────────

/**
 * True when `error` is `booking_room_no_overlap`'s exclusion violation
 * (SQLSTATE 23P01): two live bookings of one room were saved for meeting
 * nights at the same moment (D7). Any other error stays a 500.
 */
export function isRoomOverlapViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const text = JSON.stringify(error.meta ?? {}) + error.message;
  return text.includes("23P01") && text.includes("booking_room_no_overlap");
}
