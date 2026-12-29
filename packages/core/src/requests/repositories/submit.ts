import type { Db, Prisma, Tx } from "@waldo/db";

/**
 * The request forms' queries (FEATURE-0802, EPIC-08/D4, D5): the room
 * types and sections a guest may ask for, the per-phone count under its
 * lock, and the new row.
 */

/** A room type a guest may ask for: one with at least one live room (D4, as `publicRoomTypes`). */
const BOOKABLE_TYPE = { rooms: { some: { removedAt: null } } } as const;

export interface BookableRoomType {
  id: string;
  name: string;
  maxGuests: number;
}

/** The room type `id` when a guest may ask for it, else `null`. */
export function bookableRoomType(db: Db | Tx, id: string): Promise<BookableRoomType | null> {
  return db.roomType.findFirst({
    where: { id, ...BOOKABLE_TYPE },
    select: { id: true, name: true, maxGuests: true },
  });
}

/** The most guests any type a guest may ask for takes, or `null` when there is none (D4). */
export async function largestBookableGuests(db: Db | Tx): Promise<number | null> {
  const largest = await db.roomType.findFirst({
    where: BOOKABLE_TYPE,
    select: { maxGuests: true },
    orderBy: { maxGuests: "desc" },
  });
  return largest?.maxGuests ?? null;
}

/** True when `id` is a live section a guest may prefer (D4, as `publicSections`). */
export async function isLiveSection(db: Db | Tx, id: string): Promise<boolean> {
  const section = await db.section.findFirst({
    where: { id, removedAt: null },
    select: { id: true },
  });
  return section !== null;
}

/**
 * Holds the phone's advisory lock until `tx` ends (D5), so two requests
 * from one phone are counted one after the other, across instances.
 */
export async function lockPhone(tx: Tx, phone: string): Promise<void> {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`flamingo:request-phone:${phone}`}))`;
}

/**
 * When the requests from `phone` created after `since` were sent, of any
 * kind and status, oldest first and at most `limit` of them (D5), on the
 * `(phone, createdAt)` index. The limit is at most 50 (D21).
 */
export async function recentRequestTimes(
  tx: Tx,
  phone: string,
  since: Date,
  limit: number,
): Promise<Date[]> {
  const recent = await tx.bookingRequest.findMany({
    where: { phone, createdAt: { gt: since } },
    select: { createdAt: true },
    orderBy: { createdAt: "asc" },
    take: limit,
  });
  return recent.map((request) => request.createdAt);
}

/** What the new request's notice names (`requestNoticeTitle`). */
const NEW_REQUEST_SELECT = {
  id: true,
  kind: true,
  guestName: true,
  partySize: true,
  checkInDate: true,
  checkOutDate: true,
  startsAt: true,
} as const satisfies Prisma.BookingRequestSelect;
export type NewRequestRow = Prisma.BookingRequestGetPayload<{
  select: typeof NEW_REQUEST_SELECT;
}>;

/** A new room request (`booking_request_kind_fields`: dates, no start or section). */
export interface RoomRequestRow {
  kind: "room";
  guestName: string;
  phone: string;
  partySize: number;
  note: string | null;
  checkInDate: Date;
  checkOutDate: Date;
  roomTypeId: string | null;
  createdAt: Date;
}

/** A new lounge request (`booking_request_kind_fields`: a start, no dates or room type). */
export interface LoungeRequestRow {
  kind: "lounge";
  guestName: string;
  phone: string;
  partySize: number;
  note: string | null;
  startsAt: Date;
  sectionId: string | null;
  createdAt: Date;
}

/** Writes the new request, `open`, at the use case's clock. */
export function insertRequest(
  tx: Tx,
  data: RoomRequestRow | LoungeRequestRow,
): Promise<NewRequestRow> {
  return tx.bookingRequest.create({ data, select: NEW_REQUEST_SELECT });
}
