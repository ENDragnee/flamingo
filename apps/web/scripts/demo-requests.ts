// Flamingo's demo website requests for `pnpm db:seed` (FEATURE-0812, task
// 12.1, EPIC-08/D23): the public site's facts, four open requests (one whose
// date has passed), a room and a lounge request confirmed by linking the
// demo inn's Hiwot Lemma booking and the demo lounge's Nardos Yilma
// reservation, and one declined with its reason, all decided by Ruth Assefa,
// the demo front desk. It needs the demo sections, staff, room types, the
// inn's booking and the lounge's reservation, so it runs after
// `seedDemoLounge` and `seedDemoInn`.
//
// The rows are written as the request use cases leave them (D2, D11 to D13,
// D15, D21): a phone as `normalisePhone` stores it, each kind with only its
// own fields, a decision with who and when and one version step, a
// confirmed request linked to its own kind, and one `booking_request` notice
// per open request, to Ruth Assefa only, titled as `notifyNewRequest` titles
// it. So every CHECK of D21 holds. Requests hold no room or table and the
// links are unique, so the other seeds' rows are untouched: it writes no
// booking, reservation, bill or audit entry.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { addDays, dbDate } from "@waldo/core/inn";
import { zonedInstant } from "@waldo/core/lounge";
import {
  normalisePhone,
  requestHref,
  requestNotices,
  requestNoticeTitle,
  todayIn,
} from "@waldo/core/requests";
import { withTx, type Db, type Tx } from "@waldo/db";

/** The demo front desk account `demo-service.ts` adds (Ruth Assefa). */
const FRONT_DESK_EMAIL = "ruth@demo.flamingo.test";

/** `VenueSettings.timezone`'s column default, for a database with no settings row. */
const DEFAULT_TIMEZONE = "Africa/Addis_Ababa";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The site facts D23 sets, each only while it is null. No map link. */
export const DEMO_SITE_FACTS = {
  siteHeadline: "Bar, lounge, restaurant and rooms, all in one place",
  siteAddress: "Demo address, Addis Ababa",
  siteHours: "Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00",
  sitePhone: "+251 900 000 000",
} as const;

/** A request front desk declined: the reason, and when, in minutes ago. */
interface Decision {
  status: "declined";
  reason: string;
  at: number;
}

interface DemoRoomRequest {
  kind: "room";
  guestName: string;
  phone: string;
  partySize: number;
  /** A demo room type's name, or none for "any room". */
  roomType?: string;
  /** Days from today, in the venue's local date. */
  checkIn: number;
  checkOut: number;
  note?: string;
  /** Minutes ago it was sent. */
  sent: number;
  decision?: Decision;
}

interface DemoLoungeRequest {
  kind: "lounge";
  guestName: string;
  phone: string;
  partySize: number;
  /** A demo section's name, or none for "any area". */
  section?: string;
  /** Days from today, in the venue's local date, and the local start "HH:MM". */
  day: number;
  time: string;
  note?: string;
  sent: number;
  decision?: Decision;
}

type DemoRequest = DemoRoomRequest | DemoLoungeRequest;

/** D23's new guests, with their own phones, apart from every other seed's. */
export const DEMO_REQUESTS: DemoRequest[] = [
  {
    kind: "room",
    guestName: "Abebe Kebede",
    phone: "+251920111001",
    partySize: 2,
    roomType: "Deluxe",
    checkIn: 7,
    checkOut: 9,
    note: "Arriving late, around 22:00",
    sent: 120,
  },
  {
    kind: "room",
    guestName: "Lulit Haile",
    phone: "+251920111002",
    partySize: 3,
    checkIn: 1,
    checkOut: 3,
    sent: 40,
  },
  {
    kind: "lounge",
    guestName: "Saba Tesfaye",
    phone: "+251920111003",
    partySize: 6,
    section: "Terrace",
    day: 3,
    time: "20:00",
    note: "Anniversary",
    sent: 24 * 60,
  },
  {
    // Yesterday evening: still open, so the queue shows "Date passed" (D3).
    kind: "lounge",
    guestName: "Mikias Alemu",
    phone: "+251920111004",
    partySize: 4,
    day: -1,
    time: "19:00",
    sent: 3 * 24 * 60,
  },
  {
    kind: "room",
    guestName: "Tewodros Bekele",
    phone: "+251920111005",
    partySize: 2,
    roomType: "Suite",
    checkIn: 3,
    checkOut: 5,
    sent: 26 * 60,
    decision: { status: "declined", reason: "No Suite free on those dates", at: 24 * 60 },
  },
];

/**
 * The two requests D23 confirms by linking (D12): the demo inn's booking and
 * the demo lounge's reservation of these guests, with their names, phones
 * and dates.
 */
export const DEMO_LINKED_GUESTS = { room: "Hiwot Lemma", lounge: "Nardos Yilma" } as const;

/** Rows `seedDemoRequests` added or set, by kind. Zero when they were already there. */
export interface DemoRequestsResult {
  siteFacts: number;
  requests: number;
  notifications: number;
}

export interface SeedDemoRequestsOptions {
  /** "Now" for the demo's dates: today is its local date in the venue's timezone. */
  now?: Date;
}

/**
 * Sets each demo site fact that is null, and adds each demo request that is
 * missing, matched on kind, guest name and phone, so a second run adds
 * nothing (D23). A linked request is added only while its booking or
 * reservation is live and no request links it. Refuses to run when NODE_ENV
 * is production, as `seed-demo.mjs` does.
 */
export async function seedDemoRequests(
  db: Db,
  { now = new Date() }: SeedDemoRequestsOptions = {},
): Promise<DemoRequestsResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo requests are demo data; they are not seeded in production.");
  }
  const added: DemoRequestsResult = { siteFacts: 0, requests: 0, notifications: 0 };
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-requests'))`;

      const desk = await tx.user.findUnique({
        where: { email: FRONT_DESK_EMAIL },
        select: { id: true },
      });
      if (!desk) {
        throw new Error(`Demo account ${FRONT_DESK_EMAIL} is missing: run seedDemoService first`);
      }

      added.siteFacts = await setSiteFacts(tx);
      const settings = await tx.venueSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      });
      const timezone = settings?.timezone ?? DEFAULT_TIMEZONE;
      const today = todayIn(now, timezone);

      // ── The new guests' requests ─────────────────────────────────────────
      for (const demo of DEMO_REQUESTS) {
        const phone = phoneOf(demo.phone);
        if (await exists(tx, demo.kind, demo.guestName, phone)) continue;

        const fields =
          demo.kind === "room"
            ? {
                checkInDate: dbDate(addDays(today, demo.checkIn)),
                checkOutDate: dbDate(addDays(today, demo.checkOut)),
                roomTypeId: demo.roomType ? await roomTypeId(tx, demo.roomType) : null,
              }
            : {
                startsAt: zonedInstant(addDays(today, demo.day), demo.time, timezone),
                sectionId: demo.section ? await sectionId(tx, demo.section) : null,
              };
        const createdAt = ago(demo.sent);
        const decision = demo.decision && {
          status: demo.decision.status,
          declineReason: demo.decision.reason,
          decidedById: desk.id,
          decidedAt: ago(demo.decision.at),
          // A decision is one conditional update on status and version (D2).
          version: 1,
        };
        const request = await tx.bookingRequest.create({
          data: {
            kind: demo.kind,
            guestName: demo.guestName,
            phone,
            partySize: demo.partySize,
            note: demo.note ?? null,
            ...fields,
            createdAt,
            ...decision,
          },
          select: {
            id: true,
            kind: true,
            guestName: true,
            partySize: true,
            checkInDate: true,
            checkOutDate: true,
            startsAt: true,
          },
        });
        added.requests += 1;
        if (!decision) {
          await notify(tx, desk.id, request, timezone, createdAt);
          added.notifications += 1;
        }
      }

      // ── Confirmed by linking a booking made by hand (D12) ───────────────
      const live = { in: ["booked", "checked_in"] as ("booked" | "checked_in")[] };
      const booking = await tx.booking.findFirst({
        where: { guest: { fullName: DEMO_LINKED_GUESTS.room }, status: live, request: null },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          guests: true,
          roomTypeId: true,
          checkInDate: true,
          checkOutDate: true,
          createdAt: true,
          guest: { select: { fullName: true, phone: true } },
        },
      });
      if (booking?.guest.phone) {
        const phone = phoneOf(booking.guest.phone);
        if (!(await exists(tx, "room", booking.guest.fullName, phone))) {
          await tx.bookingRequest.create({
            data: {
              kind: "room",
              guestName: booking.guest.fullName,
              phone,
              partySize: booking.guests,
              checkInDate: booking.checkInDate,
              checkOutDate: booking.checkOutDate,
              roomTypeId: booking.roomTypeId,
              ...linkedTimes(booking.createdAt),
              status: "confirmed",
              bookingId: booking.id,
              decidedById: desk.id,
              version: 1,
            },
          });
          added.requests += 1;
        }
      }

      const reservation = await tx.reservation.findFirst({
        where: {
          guestName: DEMO_LINKED_GUESTS.lounge,
          status: { in: ["booked", "seated"] },
          request: null,
        },
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          guestName: true,
          phone: true,
          partySize: true,
          startsAt: true,
          sectionId: true,
          createdAt: true,
          table: { select: { sectionId: true } },
        },
      });
      if (reservation) {
        const phone = phoneOf(reservation.phone);
        if (!(await exists(tx, "lounge", reservation.guestName, phone))) {
          await tx.bookingRequest.create({
            data: {
              kind: "lounge",
              guestName: reservation.guestName,
              phone,
              partySize: reservation.partySize,
              startsAt: reservation.startsAt,
              // A request holds no table (D2): the table's section stands for it.
              sectionId: reservation.sectionId ?? reservation.table?.sectionId ?? null,
              ...linkedTimes(reservation.createdAt),
              status: "confirmed",
              reservationId: reservation.id,
              decidedById: desk.id,
              version: 1,
            },
          });
          added.requests += 1;
        }
      }
    },
    { timeout: 60_000 },
  );

  return added;

  /**
   * Front desk booked the guest on the phone; their website request came in
   * half an hour later and was linked 20 minutes after that, by two days ago
   * at the latest, and never in the future.
   */
  function linkedTimes(bookedAt: Date): { createdAt: Date; decidedAt: Date } {
    const decidedAt = new Date(
      Math.min(Math.max(bookedAt.getTime() + 50 * MINUTE, now.getTime() - 2 * DAY), now.getTime()),
    );
    return { createdAt: new Date(decidedAt.getTime() - 20 * MINUTE), decidedAt };
  }
}

/** Sets each site fact that is null; the count it set. One version step, as an edit takes (D17). */
async function setSiteFacts(tx: Tx): Promise<number> {
  const row = await tx.venueSettings.findUnique({
    where: { id: 1 },
    select: { siteHeadline: true, siteAddress: true, siteHours: true, sitePhone: true },
  });
  if (!row) {
    await tx.venueSettings.create({ data: { id: 1, ...DEMO_SITE_FACTS } });
    return Object.keys(DEMO_SITE_FACTS).length;
  }
  const missing = Object.fromEntries(
    Object.entries(DEMO_SITE_FACTS).filter(([field]) => row[field as keyof typeof row] === null),
  );
  const count = Object.keys(missing).length;
  if (count > 0) {
    await tx.venueSettings.update({
      where: { id: 1 },
      data: { ...missing, version: { increment: 1 } },
    });
  }
  return count;
}

/** The phone as the forms store it (D4), or a refusal for a demo phone that is not one. */
function phoneOf(value: string): string {
  const phone = normalisePhone(value);
  if (!phone) throw new Error(`Demo phone ${value} is not a phone the request forms take`);
  return phone;
}

/** Whether a request of this kind, guest name and phone is there (D23's match). */
async function exists(
  tx: Tx,
  kind: "room" | "lounge",
  guestName: string,
  phone: string,
): Promise<boolean> {
  return (
    (await tx.bookingRequest.findFirst({
      where: { kind, guestName, phone },
      select: { id: true },
    })) !== null
  );
}

async function roomTypeId(tx: Tx, name: string): Promise<string> {
  const type = await tx.roomType.findFirst({ where: { name }, select: { id: true } });
  if (!type) throw new Error(`Demo room type ${name} is missing: run seedDemoInn first`);
  return type.id;
}

async function sectionId(tx: Tx, name: string): Promise<string> {
  const section = await tx.section.findFirst({
    where: { name, removedAt: null },
    select: { id: true },
  });
  if (!section) throw new Error(`Demo section ${name} is missing: run seedDemoData first`);
  return section.id;
}

/**
 * The `booking_request` notice of an open request (D15), as
 * `notifyNewRequest` writes it, but to the demo front desk only (D23), sent
 * when the request was.
 */
async function notify(
  tx: Tx,
  recipientId: string,
  request: {
    id: string;
    kind: "room" | "lounge";
    guestName: string;
    partySize: number;
    checkInDate: Date | null;
    checkOutDate: Date | null;
    startsAt: Date | null;
  },
  timezone: string,
  createdAt: Date,
): Promise<void> {
  const facts =
    request.kind === "room"
      ? {
          kind: "room" as const,
          guestName: request.guestName,
          partySize: request.partySize,
          checkInDate: request.checkInDate!,
          checkOutDate: request.checkOutDate!,
        }
      : {
          kind: "lounge" as const,
          guestName: request.guestName,
          partySize: request.partySize,
          startsAt: request.startsAt!,
        };
  await tx.notification.create({
    data: {
      recipientId,
      title: requestNoticeTitle(facts, timezone),
      href: requestHref(request.id),
      ...requestNotices(request.id),
      createdAt,
    },
  });
}
