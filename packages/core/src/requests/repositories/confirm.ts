import { Prisma, type Db, type Tx } from "@waldo/db";

/**
 * The queries of confirm by linking (FEATURE-0804; EPIC-08/D12). They read
 * `Booking` and `Reservation`, the inn's and the lounge's rows, and write
 * nothing on them: the link is the request's own `bookingId` or
 * `reservationId`.
 */

/** What the link checks read of a booking or reservation. */
export interface LinkTarget {
  id: string;
  status: string;
}

/**
 * The booking `id`, read `FOR SHARE` until `tx` ends, so it cannot be
 * cancelled while the request is confirmed with it; `null` when there is none.
 */
export async function lockBookingToLink(tx: Tx, id: string): Promise<LinkTarget | null> {
  const rows = await tx.$queryRaw<LinkTarget[]>`
    SELECT "id", "status"::text AS "status" FROM "Booking" WHERE "id" = ${id}::uuid FOR SHARE`;
  return rows[0] ?? null;
}

/** The reservation `id`, read `FOR SHARE` until `tx` ends; `null` when there is none. */
export async function lockReservationToLink(tx: Tx, id: string): Promise<LinkTarget | null> {
  const rows = await tx.$queryRaw<LinkTarget[]>`
    SELECT "id", "status"::text AS "status" FROM "Reservation" WHERE "id" = ${id}::uuid FOR SHARE`;
  return rows[0] ?? null;
}

/** The request already linked to the booking or reservation, or `null`. */
export async function requestLinkedTo(
  db: Db | Tx,
  link: { bookingId: string } | { reservationId: string },
): Promise<{ id: string } | null> {
  return db.bookingRequest.findFirst({ where: link, select: { id: true } });
}

/**
 * True when `error` is the unique `bookingId` or `reservationId` of
 * `BookingRequest` (P2002): another request was linked to the same booking
 * or reservation at the same moment (D12). Any other error stays a 500.
 */
export function isLinkTaken(error: unknown): boolean {
  if (!(error instanceof Prisma.PrismaClientKnownRequestError) || error.code !== "P2002") {
    return false;
  }
  const text = JSON.stringify(error.meta ?? {}) + error.message;
  return (
    text.includes("BookingRequest_bookingId_key") ||
    text.includes("BookingRequest_reservationId_key") ||
    /"(bookingId|reservationId)"/.test(text)
  );
}
