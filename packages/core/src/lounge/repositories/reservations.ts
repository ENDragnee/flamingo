import { Prisma, type Db, type Tx } from "@waldo/db";

/**
 * The reservation queries every lounge use case shares (EPIC-05/D1). Each
 * feature adds its own queries in a file of its own beside this one.
 */

export const RESERVATION_SELECT = {
  id: true,
  guestName: true,
  phone: true,
  partySize: true,
  startsAt: true,
  endsAt: true,
  sectionId: true,
  tableId: true,
  status: true,
  overCapacityOk: true,
  note: true,
  billId: true,
  createdAt: true,
  seatedAt: true,
  endedAt: true,
  version: true,
  createdBy: { select: { id: true, name: true } },
  section: { select: { id: true, name: true } },
  table: {
    select: { id: true, label: true, seats: true, section: { select: { id: true, name: true } } },
  },
} as const satisfies Prisma.ReservationSelect;
export type ReservationRow = Prisma.ReservationGetPayload<{ select: typeof RESERVATION_SELECT }>;

/** A reservation, or `null` when there is none with this id. */
export function findReservation(db: Db | Tx, id: string): Promise<ReservationRow | null> {
  return db.reservation.findUnique({ where: { id }, select: RESERVATION_SELECT });
}

/**
 * Locks a reservation's row for the rest of the transaction, so two staff
 * acting on it queue (D2), and reads it. `null` when there is none.
 */
export async function lockReservation(tx: Tx, id: string): Promise<ReservationRow | null> {
  await tx.$queryRaw`SELECT 1 FROM "Reservation" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return findReservation(tx, id);
}

/**
 * True when `error` is `reservation_no_overlap`'s exclusion violation
 * (SQLSTATE 23P01): two live reservations on one table were saved for
 * meeting windows at the same moment (D5). Any other error stays a 500.
 */
export function isOverlapViolation(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError)) return false;
  const text = JSON.stringify(error.meta ?? {}) + error.message;
  return text.includes("23P01") && text.includes("reservation_no_overlap");
}
