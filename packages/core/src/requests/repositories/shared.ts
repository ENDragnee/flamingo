import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";

/**
 * The queries every requests use case shares (EPIC-08/D2, D5, D15). Each
 * feature's own queries are in a file of their own beside this one.
 */

/** A request row with everything its view and its rules read. */
export const REQUEST_SELECT = {
  id: true,
  kind: true,
  status: true,
  guestName: true,
  phone: true,
  partySize: true,
  note: true,
  checkInDate: true,
  checkOutDate: true,
  roomTypeId: true,
  startsAt: true,
  sectionId: true,
  declineReason: true,
  decidedById: true,
  decidedAt: true,
  bookingId: true,
  reservationId: true,
  createdAt: true,
  version: true,
} as const satisfies Prisma.BookingRequestSelect;
export type RequestRow = Prisma.BookingRequestGetPayload<{ select: typeof REQUEST_SELECT }>;

/**
 * The request `id`, locked `FOR UPDATE` until `tx` ends, or `null` when
 * there is none. Confirming locks the request first, then the other
 * module's rows in that module's own order (D1).
 */
export async function lockRequest(tx: Tx, id: string): Promise<RequestRow | null> {
  await tx.$queryRaw`SELECT 1 FROM "BookingRequest" WHERE "id" = ${id}::uuid FOR UPDATE`;
  return tx.bookingRequest.findUnique({ where: { id }, select: REQUEST_SELECT });
}

/** What a decision writes (D11 to D13). */
export type Decision =
  | { status: "confirmed"; bookingId: string }
  | { status: "confirmed"; reservationId: string }
  | { status: "declined"; declineReason: string };

/**
 * `open → confirmed | declined` as a conditional update on `status = 'open'`
 * and `version` (D2, DEC-0020), with who decided and when; it bumps the
 * version. `RECORD_CHANGED` when the request is no longer open or has
 * changed: the caller reads it again to tell `not_open` from `record_changed`.
 */
export function decide(
  tx: Tx,
  request: { id: string; version: number },
  decision: Decision,
  decidedBy: { id: string; at: Date },
) {
  return conditionalUpdate(tx.bookingRequest, {
    where: { id: request.id, version: request.version, status: "open" },
    data: {
      ...decision,
      decidedById: decidedBy.id,
      decidedAt: decidedBy.at,
      version: { increment: 1 },
    },
    select: REQUEST_SELECT,
  });
}

/**
 * The active accounts whose role holds `permission`: admin holds every one
 * (`"*"`, no rows stored), other roles through their grants. The new-request
 * notice goes to the holders of `requests.request.handle` (D15).
 */
export async function holdersOf(tx: Db | Tx, permission: string): Promise<{ id: string }[]> {
  return tx.user.findMany({
    where: {
      banned: false,
      OR: [{ role: "admin" }, { roleRecord: { permissions: { some: { permission } } } }],
    },
    select: { id: true },
    orderBy: { id: "asc" },
  });
}

/** What the requests module reads of the venue settings (D3, D5, D7, D9). */
export interface RequestSettingsRow {
  timezone: string;
  /** The per-phone limit (D5). */
  publicRequestsPerPhoneDay: number;
  /** The phone the guest's messages name, or `null` while unset (D5, D7, D17). */
  sitePhone: string | null;
  /** The lounge prefill's length (D9). */
  reservationDefaultMinutes: number;
}

/** `VenueSettings`' column defaults, for an installation that has no row yet. */
const DEFAULTS: RequestSettingsRow = {
  timezone: "Africa/Addis_Ababa",
  publicRequestsPerPhoneDay: 5,
  sitePhone: null,
  reservationDefaultMinutes: 120,
};

export async function requestSettings(db: Db | Tx): Promise<RequestSettingsRow> {
  const row = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: {
      timezone: true,
      publicRequestsPerPhoneDay: true,
      sitePhone: true,
      reservationDefaultMinutes: true,
    },
  });
  return row ?? DEFAULTS;
}

/** A request with the names its view shows (`toRequestView`). */
export const REQUEST_VIEW_SELECT = {
  ...REQUEST_SELECT,
  roomType: { select: { id: true, name: true } },
  section: { select: { id: true, name: true } },
  decidedBy: { select: { id: true, name: true } },
  booking: {
    select: {
      id: true,
      status: true,
      checkInDate: true,
      checkOutDate: true,
      guest: { select: { fullName: true } },
    },
  },
  reservation: { select: { id: true, status: true, guestName: true, startsAt: true } },
} as const satisfies Prisma.BookingRequestSelect;
export type RequestViewRow = Prisma.BookingRequestGetPayload<{
  select: typeof REQUEST_VIEW_SELECT;
}>;

/** One request for its view, or `null` when there is none. */
export function requestViewRow(db: Db | Tx, id: string): Promise<RequestViewRow | null> {
  return db.bookingRequest.findUnique({ where: { id }, select: REQUEST_VIEW_SELECT });
}
