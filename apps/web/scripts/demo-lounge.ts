// Flamingo's demo lounge reservations for `pnpm db:seed` (FEATURE-0507, task
// 7.1, EPIC-05/D17): v4's three bookings without their deposits (DEC-0005),
// two for tonight and one in two days, plus a cancelled one and a no-show
// from yesterday so the Past view has rows. Ruth Assefa, the demo front
// desk, books them all. It needs the demo sections, tables and staff, so it
// runs after `seedDemoData` and `seedDemoService`.
//
// No reservation is on a table that has a demo bill: EPIC-03's seed uses L1,
// L2, L4, T2, T3 and V2, and EPIC-04's L3, L5, T1, V1 and B1. So Henok's VIP
// booking is for any VIP table rather than V1, and Nardos is on L6 rather
// than L3. Nothing here is seated, so no bill is opened.
//
// The rows are written as the booking and ending use cases write them
// (EPIC-05/D2, D3, D10): times from `reservationWindow` in the venue's
// timezone, the phone as `reservationPhoneSchema` stores it, and an ended
// reservation with its `endedAt` and one version step. So every CHECK of
// D15 and `reservation_no_overlap` hold. Like the other demo seeds it writes
// no audit entries.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { reservationPhoneSchema } from "@waldo/contracts";
import {
  canMarkNoShow,
  capacityWarning,
  isLive,
  overlaps,
  reservationWindow,
} from "@waldo/core/lounge";
import { withTx, type Db, type Tx } from "@waldo/db";

/** The demo front desk account `demo-service.ts` adds (Ruth Assefa). */
const FRONT_DESK_EMAIL = "ruth@demo.flamingo.test";

/** `VenueSettings.timezone`'s column default, for a database with no settings row. */
const DEFAULT_TIMEZONE = "Africa/Addis_Ababa";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

interface DemoReservation {
  guestName: string;
  phone: string;
  partySize: number;
  /** A live table's label, or a section's name for "any table in it" (D3). */
  place: { table: string } | { section: string };
  /** Days from today, in the venue's local date. */
  day: number;
  /** Local start time, "HH:MM". */
  time: string;
  minutes: number;
  note?: string;
  /** How it ended, and when, in minutes from its start (negative is before). */
  ended?: { status: "cancelled" | "no_show"; at: number };
}

/** v4's reservations (D17), on tables no demo bill uses, and yesterday's two. */
export const DEMO_RESERVATIONS: DemoReservation[] = [
  {
    guestName: "Henok Tilahun",
    phone: "+251 911 700 800",
    partySize: 8,
    place: { section: "VIP" },
    day: 0,
    time: "20:00",
    minutes: 180,
    note: "Birthday",
  },
  {
    guestName: "Rahel Abebe",
    phone: "+251 912 330 210",
    partySize: 4,
    place: { section: "Lounge" },
    day: 0,
    time: "19:00",
    minutes: 120,
  },
  {
    guestName: "Nardos Yilma",
    phone: "+251 913 808 111",
    partySize: 6,
    place: { table: "L6" },
    day: 2,
    time: "21:00",
    minutes: 180,
  },
  {
    // Called in the afternoon to cancel.
    guestName: "Selam Haile",
    phone: "+251 914 225 640",
    partySize: 2,
    place: { table: "T4" },
    day: -1,
    time: "19:30",
    minutes: 120,
    note: "Window seat if possible",
    ended: { status: "cancelled", at: -240 },
  },
  {
    // Never came; marked a no-show once over 30 minutes late (D10).
    guestName: "Yared Mulugeta",
    phone: "+251 915 462 019",
    partySize: 5,
    place: { table: "L6" },
    day: -1,
    time: "20:30",
    minutes: 120,
    ended: { status: "no_show", at: 45 },
  },
];

/** Rows `seedDemoLounge` added, by kind. Zero when they were already there. */
export interface DemoLoungeResult {
  reservations: number;
}

export interface SeedDemoLoungeOptions {
  /** "Now" for the demo's dates: today is its local date in the venue's timezone. */
  now?: Date;
}

/**
 * Adds each demo reservation that is missing, matched on guest name and
 * `startsAt` (D17), so a second run on the same local day adds nothing. A
 * reservation whose table already holds a live booking that meets its
 * window is left out rather than broken into (D5). Refuses to run when
 * NODE_ENV is production, as `seed-demo.mjs` does.
 */
export async function seedDemoLounge(
  db: Db,
  { now = new Date() }: SeedDemoLoungeOptions = {},
): Promise<DemoLoungeResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo reservations are demo data; they are not seeded in production.");
  }
  const added: DemoLoungeResult = { reservations: 0 };

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-lounge'))`;

      const creator = await tx.user.findUnique({
        where: { email: FRONT_DESK_EMAIL },
        select: { id: true },
      });
      if (!creator) {
        throw new Error(`Demo account ${FRONT_DESK_EMAIL} is missing: run seedDemoService first`);
      }
      const settings = await tx.venueSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true },
      });
      const timezone = settings?.timezone ?? DEFAULT_TIMEZONE;
      const today = localDate(now, timezone);

      for (const demo of DEMO_RESERVATIONS) {
        const { startsAt, endsAt } = reservationWindow(
          addDays(today, demo.day),
          demo.time,
          demo.minutes,
          timezone,
        );
        if (
          await tx.reservation.findFirst({
            where: { guestName: demo.guestName, startsAt },
            select: { id: true },
          })
        ) {
          continue;
        }

        const place = await placeOf(tx, demo);
        if (place.tableId) {
          const live = await tx.reservation.findMany({
            where: { tableId: place.tableId, startsAt: { lt: endsAt }, endsAt: { gt: startsAt } },
            select: { status: true, startsAt: true, endsAt: true },
          });
          if (live.some((other) => isLive(other.status) && overlaps(other, { startsAt, endsAt }))) {
            continue;
          }
        }

        const ending = demo.ended && {
          status: demo.ended.status,
          endedAt: new Date(startsAt.getTime() + demo.ended.at * MINUTE),
        };
        if (
          ending?.status === "no_show" &&
          !canMarkNoShow({ status: "booked", startsAt, endsAt }, ending.endedAt)
        ) {
          throw new Error(`Demo no-show ${demo.guestName} is marked before it starts`);
        }
        const bookedAt = new Date(
          Math.min(now.getTime(), startsAt.getTime(), ending?.endedAt.getTime() ?? Infinity) - DAY,
        );

        await tx.reservation.create({
          data: {
            guestName: demo.guestName,
            phone: reservationPhoneSchema.parse(demo.phone),
            partySize: demo.partySize,
            startsAt,
            endsAt,
            ...place,
            note: demo.note ?? null,
            createdById: creator.id,
            createdAt: bookedAt,
            // An end is one conditional update on status and version (D2).
            ...(ending && { status: ending.status, endedAt: ending.endedAt, version: 1 }),
          },
        });
        added.reservations += 1;
      }
    },
    { timeout: 60_000 },
  );

  return added;

  async function placeOf(
    tx: Tx,
    demo: DemoReservation,
  ): Promise<{ tableId: string; sectionId?: never } | { sectionId: string; tableId?: never }> {
    if ("section" in demo.place) {
      const section = await tx.section.findFirst({
        where: { name: demo.place.section, removedAt: null },
        select: { id: true },
      });
      if (!section) {
        throw new Error(`Demo section ${demo.place.section} is missing: run seedDemoData first`);
      }
      return { sectionId: section.id };
    }
    const table = await tx.diningTable.findFirst({
      where: { label: demo.place.table, removedAt: null },
      select: { id: true, seats: true },
    });
    if (!table)
      throw new Error(`Demo table ${demo.place.table} is missing: run seedDemoData first`);
    if (capacityWarning(demo.partySize, table.seats)) {
      throw new Error(`Demo table ${demo.place.table} seats fewer than ${demo.guestName}'s party`);
    }
    return { tableId: table.id };
  }
}

/** `instant`'s local date in `timeZone`, "YYYY-MM-DD". */
function localDate(instant: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(instant);
}

/** The calendar date `days` after `date` ("YYYY-MM-DD"). */
function addDays(date: string, days: number): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}
