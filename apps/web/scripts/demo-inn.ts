// Flamingo's demo inn for `pnpm db:seed` (FEATURE-0613, task 13.1,
// EPIC-06/D27): v4's four room types and fourteen rooms, with 105 dirty,
// 106 being cleaned and 205 out of order; and v4's bookings relative to
// today, all made by Ruth Assefa, the demo front desk: five guests in house,
// one checked out today, two arriving today, three later by room and one
// later by type. In-house folios carry their due nights, a cash payment where
// v4 took a deposit, and Ahmed Ali's a room charge from a bar tab that Hana
// Girma served and charged. It needs the demo menu and staff, so it runs
// after `seedDemoData` and `seedDemoService`.
//
// The rows are written as the inn's use cases write them (EPIC-06/D2, D8,
// D11 to D13, D17, D19, D20): each room status change with its log row and
// version step, a check-in with its room, who and when, a folio opened at
// check-in with the nights due then, the later nights as the night-audit job
// posts them (no poster), and a check-out that closes the folio at a zero
// balance and leaves the room dirty. So every CHECK of D25 and
// `booking_room_no_overlap` hold. Like the other demo seeds it writes no
// audit entries.
//
// It creates no table bill and no reservation: the one bill is a tab. Money
// is taken only on the open demo day (`payment_on_open_day`), as the payments
// seed does (FEATURE-0412); without one the folios keep their balances, and
// the checked-out stay, whose folio must be settled, is left out.
//
// One file with no relative imports, so `scripts/seed-demo.mjs` can load it
// with Node's type stripping.
import { reservationPhoneSchema, type IdDocumentType } from "@waldo/contracts";
import { billTotals } from "@waldo/core/billing";
import {
  addDays,
  checkInRefusal,
  dateOf,
  dbDate,
  dueNights,
  firstFullNight,
  folioBalance,
  localDay,
  nightDescription,
  nightsOf,
  surnameFrom,
  type LocalDate,
} from "@waldo/core/inn";
import { zonedInstant } from "@waldo/core/lounge";
import { REGULAR_SERVE } from "@waldo/core/menu";
import { billLabel } from "@waldo/core/service";
import { withTx, type Db, type RoomStatus, type Station, type Tx } from "@waldo/db";
import { etb, santim } from "@waldo/shared";

/** The demo staff `demo-service.ts` adds, as far as this file uses them. */
const STAFF_EMAIL = {
  frontDesk: "ruth@demo.flamingo.test",
  housekeeping: "kebede@demo.flamingo.test",
  waiter: "hana@demo.flamingo.test",
  cashier: "dawit@demo.flamingo.test",
} as const;
type StaffKey = keyof typeof STAFF_EMAIL;

/** `VenueSettings`' column defaults, for a database with no settings row. */
const DEFAULT_SETTINGS = {
  timezone: "Africa/Addis_Ababa",
  checkInTime: "14:00",
  checkOutTime: "11:00",
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

/** v4's room types (D27): the guests a room takes and its rate in santim. */
export const DEMO_ROOM_TYPES = [
  { name: "Standard", maxGuests: 2, nightlyRate: 240_000 },
  { name: "Twin", maxGuests: 2, nightlyRate: 280_000 },
  { name: "Deluxe", maxGuests: 3, nightlyRate: 360_000 },
  { name: "Suite", maxGuests: 4, nightlyRate: 550_000 },
] as const;
type TypeName = (typeof DEMO_ROOM_TYPES)[number]["name"];

interface DemoRoom {
  number: string;
  floor: number;
  type: TypeName;
  /**
   * How a new room is left before the bookings: dirty from before the demo
   * (added dirty, so with no log row), then being cleaned by housekeeping,
   * or out of order. `at` is minutes ago.
   */
  start?:
    | { status: "dirty" }
    | { status: "cleaning"; at: number }
    | { status: "out_of_order"; note: string; at: number };
}

/** v4's fourteen rooms (D27). 103 turns dirty when Feven Mamo checks out. */
export const DEMO_ROOMS: DemoRoom[] = [
  { number: "101", floor: 1, type: "Standard" },
  { number: "102", floor: 1, type: "Standard" },
  { number: "103", floor: 1, type: "Twin" },
  { number: "104", floor: 1, type: "Twin" },
  { number: "105", floor: 1, type: "Standard", start: { status: "dirty" } },
  // v4's housekeeper started on it a quarter of an hour ago.
  {
    number: "106",
    floor: 1,
    type: "Standard",
    start: { status: "cleaning", at: 15 },
  },
  { number: "201", floor: 2, type: "Deluxe" },
  { number: "202", floor: 2, type: "Deluxe" },
  { number: "203", floor: 2, type: "Twin" },
  { number: "204", floor: 2, type: "Deluxe" },
  {
    number: "205",
    floor: 2,
    type: "Standard",
    start: {
      status: "out_of_order",
      note: "Plumbing: shower is leaking",
      at: 180,
    },
  },
  { number: "206", floor: 2, type: "Deluxe" },
  { number: "301", floor: 3, type: "Suite" },
  { number: "302", floor: 3, type: "Suite" },
];

interface DemoBooking {
  guestName: string;
  phone: string;
  guests: number;
  /** A room's number, or a type's name for "any room of the type" (D8). */
  place: { room: string } | { type: TypeName };
  /** Days from today, in the venue's local date. */
  checkIn: number;
  checkOut: number;
  /** Checked in, with the guest's ID (D11); `deposit` is v4's, paid in cash on the demo day. */
  stay?: {
    idDocumentType: IdDocumentType;
    idNumber: string;
    deposit?: number;
    /** Checked out today, the balance paid in cash (D13). Needs the open demo day. */
    checkedOut?: true;
  };
  note?: string;
}

/** v4's bookings (D27), in the order v4 makes them. */
export const DEMO_BOOKINGS: DemoBooking[] = [
  {
    guestName: "Selam Haile",
    phone: "+251 911 223 344",
    guests: 2,
    place: { room: "101" },
    checkIn: -2,
    checkOut: 1,
    stay: {
      idDocumentType: "national_id",
      idNumber: "ET-1984-220713",
      deposit: 240_000,
    },
  },
  {
    // Due out today, nothing paid yet.
    guestName: "Daniel Mekonnen",
    phone: "+251 912 456 780",
    guests: 1,
    place: { room: "102" },
    checkIn: -3,
    checkOut: 0,
    stay: { idDocumentType: "national_id", idNumber: "ET-1990-551208" },
  },
  {
    guestName: "Feven Mamo",
    phone: "+251 913 101 202",
    guests: 2,
    place: { room: "103" },
    checkIn: -2,
    checkOut: 0,
    stay: {
      idDocumentType: "driving_licence",
      idNumber: "AA-3-114520",
      deposit: 280_000,
      checkedOut: true,
    },
  },
  {
    // Arriving today in a dirty room, so housekeeping sees "Arrival today".
    guestName: "Yonas Kebede",
    phone: "+251 914 775 310",
    guests: 1,
    place: { room: "105" },
    checkIn: 0,
    checkOut: 2,
  },
  {
    guestName: "Sara Johnson",
    phone: "+44 7700 900123",
    guests: 2,
    place: { room: "201" },
    checkIn: -1,
    checkOut: 3,
    stay: {
      idDocumentType: "passport",
      idNumber: "GB5201944K",
      deposit: 360_000,
    },
  },
  {
    guestName: "Martha Tadesse",
    phone: "+251 915 640 118",
    guests: 1,
    place: { room: "202" },
    checkIn: 0,
    checkOut: 1,
  },
  {
    guestName: "Robel Girma",
    phone: "+251 916 230 945",
    guests: 2,
    place: { room: "204" },
    checkIn: -2,
    checkOut: 2,
    stay: { idDocumentType: "national_id", idNumber: "ET-1979-330954" },
  },
  {
    guestName: "Ahmed Ali",
    phone: "+971 50 123 4567",
    guests: 2,
    place: { room: "301" },
    checkIn: -1,
    checkOut: 2,
    stay: {
      idDocumentType: "passport",
      idNumber: "AE7731025",
      deposit: 550_000,
    },
  },
  {
    guestName: "Hiwot Lemma",
    phone: "+251 917 550 600",
    guests: 2,
    place: { room: "203" },
    checkIn: 1,
    checkOut: 3,
  },
  {
    guestName: "Kidist and Samuel Bekele",
    phone: "+251 918 909 090",
    guests: 2,
    place: { room: "302" },
    checkIn: 3,
    checkOut: 5,
  },
  {
    guestName: "Elias Worku",
    phone: "+251 919 333 777",
    guests: 1,
    place: { room: "104" },
    checkIn: 2,
    checkOut: 4,
  },
  {
    // By type: front desk picks the Twin at check-in.
    guestName: "Bereket Solomon",
    phone: "+251 922 610 720",
    guests: 2,
    place: { type: "Twin" },
    checkIn: 2,
    checkOut: 4,
  },
];

/** Ahmed Ali's bar tab, charged to room 301 (D19). Minutes are ago, on the demo day. */
export const DEMO_ROOM_CHARGE = {
  guestName: "Ahmed Ali",
  room: "301",
  tabName: "Ahmed Ali (room 301)",
  lines: [
    ["Special tibs", 1],
    ["St. George", 2],
  ] as const,
  tip: 5_000,
  opened: 100,
  served: 75,
  charged: 45,
};

/** Rows `seedDemoInn` added, by kind. All zero when they were already there. */
export interface DemoInnResult {
  roomTypes: number;
  rooms: number;
  bookings: number;
  folioLines: number;
  payments: number;
  bills: number;
  rounds: number;
  tickets: number;
  parts: number;
}

export interface SeedDemoInnOptions {
  /** "Now" for the demo's dates and times: today is its local date in the venue's timezone. */
  now?: Date;
}

/**
 * Adds each demo room type (matched on name), room (on number, among live
 * rooms) and booking (on guest name and check-in date) that is missing, so a
 * second run on the same local day adds nothing. A new room gets its demo
 * status; one that was already there keeps its own. A booking whose room is
 * taken on one of its nights, out of order, or not ready when it would be
 * checked in, or whose type is full, is left out rather than forced (D7,
 * D11). A demo stay whose folio has no payment yet gets v4's deposit, and
 * Ahmed Ali's folio its room charge, once the demo day is open. Refuses to
 * run when NODE_ENV is production, as `seed-demo.mjs` does.
 */
export async function seedDemoInn(
  db: Db,
  { now = new Date() }: SeedDemoInnOptions = {},
): Promise<DemoInnResult> {
  if (process.env.NODE_ENV === "production") {
    throw new Error("The demo inn is demo data; it is not seeded in production.");
  }
  const added: DemoInnResult = {
    roomTypes: 0,
    rooms: 0,
    bookings: 0,
    folioLines: 0,
    payments: 0,
    bills: 0,
    rounds: 0,
    tickets: 0,
    parts: 0,
  };
  const ago = (minutes: number) => new Date(now.getTime() - minutes * MINUTE);

  await withTx(
    db,
    async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('seed-demo-inn'))`;

      const staff = new Map<StaffKey, string>();
      for (const [key, email] of Object.entries(STAFF_EMAIL) as [StaffKey, string][]) {
        const user = await tx.user.findUnique({
          where: { email },
          select: { id: true },
        });
        if (!user) throw new Error(`Demo account ${email} is missing: run seedDemoService first`);
        staff.set(key, user.id);
      }
      const frontDesk = staff.get("frontDesk")!;

      const row = await tx.venueSettings.findUnique({
        where: { id: 1 },
        select: { timezone: true, checkInTime: true, checkOutTime: true },
      });
      const settings = row ?? DEFAULT_SETTINGS;
      const at = (date: LocalDate, time: string) => zonedInstant(date, time, settings.timezone);
      const dayAt = (instant: Date) => localDay(instant, settings.timezone, settings.checkOutTime);
      const { today } = dayAt(now);
      // The last midnight: "today" in instants.
      const startOfToday = at(today, "00:00");

      // The open demo day, as the payments seed finds it; a line's day is
      // whichever was open when it was posted (D12).
      const days = await tx.businessDay.findMany({
        select: {
          id: true,
          status: true,
          openedAt: true,
          closedAt: true,
          openedById: true,
        },
      });
      const demoDay =
        days.find((day) => day.status === "open" && day.openedById === staff.get("cashier")) ??
        null;
      const openDayAt = (instant: Date) =>
        days.find(
          (day) => day.openedAt <= instant && (day.closedAt === null || instant < day.closedAt),
        )?.id ?? null;
      /** `minutes` ago, but not before the demo day opened, so its money is on that day. */
      const onDemoDay = (minutes: number) =>
        new Date(Math.max(demoDay!.openedAt.getTime(), ago(minutes).getTime()));

      // ── Room types and rooms ───────────────────────────────────────────
      const types = new Map<TypeName, { id: string; name: string; nightlyRate: number }>();
      for (const type of DEMO_ROOM_TYPES) {
        let found = await tx.roomType.findUnique({
          where: { name: type.name },
          select: { id: true, name: true, nightlyRate: true },
        });
        if (!found) {
          found = await tx.roomType.create({
            data: { ...type, createdAt: ago(30 * 24 * 60) },
            select: { id: true, name: true, nightlyRate: true },
          });
          added.roomTypes += 1;
        }
        types.set(type.name, found);
      }

      const rooms = new Map<string, { id: string; roomTypeId: string }>();
      for (const room of DEMO_ROOMS) {
        const found = await tx.room.findFirst({
          where: { number: room.number, removedAt: null },
          select: { id: true, roomTypeId: true },
        });
        if (found) {
          rooms.set(room.number, found);
          continue;
        }
        const created = await tx.room.create({
          data: {
            number: room.number,
            floor: room.floor,
            roomTypeId: types.get(room.type)!.id,
            status: room.start && room.start.status !== "out_of_order" ? "dirty" : "ready",
          },
          select: { id: true, roomTypeId: true },
        });
        added.rooms += 1;
        rooms.set(room.number, created);
        if (room.start?.status === "out_of_order") {
          await setStatus(tx, created.id, "ready", "out_of_order", {
            actorId: staff.get("housekeeping")!,
            at: ago(room.start.at),
            note: room.start.note,
          });
        }
        if (room.start?.status === "cleaning") {
          await setStatus(tx, created.id, "dirty", "cleaning", {
            actorId: staff.get("housekeeping")!,
            at: ago(room.start.at),
          });
        }
      }

      // ── Bookings and stays ─────────────────────────────────────────────
      for (const [index, demo] of DEMO_BOOKINGS.entries()) {
        const checkInDate = addDays(today, demo.checkIn);
        const checkOutDate = addDays(today, demo.checkOut);
        const existing = await tx.booking.findFirst({
          where: {
            guest: { fullName: demo.guestName },
            checkInDate: dbDate(checkInDate),
          },
          select: {
            id: true,
            status: true,
            folio: { select: { id: true, status: true } },
          },
        });
        if (existing) {
          // A stay seeded while no demo day was open gets its deposit now.
          if (demoDay && demo.stay?.deposit && existing.folio?.status === "open") {
            await addDeposit(existing.folio.id, demo.stay.deposit, onDemoDay(90 - index));
          }
          continue;
        }
        // The checked-out stay needs its folio settled, so the open demo day.
        if (demo.stay?.checkedOut && !demoDay) continue;

        const room = "room" in demo.place ? rooms.get(demo.place.room)! : null;
        // A room sets the booking's type (D8), whichever type an admin gave it.
        const roomTypeId =
          room?.roomTypeId ?? types.get((demo.place as { type: TypeName }).type)!.id;
        const roomType = await tx.roomType.findUniqueOrThrow({
          where: { id: roomTypeId },
          select: { name: true, nightlyRate: true },
        });
        if (
          !(await fits(tx, {
            roomId: room?.id ?? null,
            roomTypeId,
            checkInDate,
            checkOutDate,
          }))
        ) {
          continue;
        }

        const checkedInAt =
          demo.stay &&
          new Date(at(checkInDate, settings.checkInTime).getTime() + (45 + index) * MINUTE);
        if (checkedInAt) {
          if (checkedInAt > now)
            throw new Error(`Demo stay ${demo.guestName} starts in the future`);
          const refusal = checkInRefusal(
            { status: "booked", checkInDate, checkOutDate },
            dayAt(checkedInAt),
          );
          if (refusal) throw new Error(`Demo stay ${demo.guestName} cannot check in: ${refusal}`);
          const status = await tx.room.findUniqueOrThrow({
            where: { id: room!.id },
            select: { status: true },
          });
          // Only a ready room is checked in (D11); one left dirty is not forced.
          if (status.status !== "ready") continue;
        }

        const guest = await tx.guest.create({
          data: {
            fullName: demo.guestName,
            surname: surnameFrom(demo.guestName),
            phone: reservationPhoneSchema.parse(demo.phone),
            ...(demo.stay && {
              idDocumentType: demo.stay.idDocumentType,
              idNumber: demo.stay.idNumber,
            }),
            createdAt: bookedAt(demo),
          },
          select: { id: true },
        });
        const booking = await tx.booking.create({
          data: {
            guestId: guest.id,
            roomTypeId,
            roomId: room?.id ?? null,
            guests: demo.guests,
            checkInDate: dbDate(checkInDate),
            checkOutDate: dbDate(checkOutDate),
            note: demo.note ?? null,
            createdById: frontDesk,
            createdAt: bookedAt(demo),
          },
          select: { id: true },
        });
        added.bookings += 1;
        if (!demo.stay || !checkedInAt) continue;

        // Check-in (D11): the booking with its room, who and when, in one
        // conditional step; the room ready → occupied; the folio; the due nights.
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: "checked_in",
            checkedInAt,
            checkedInById: frontDesk,
            version: { increment: 1 },
          },
        });
        await setStatus(tx, room!.id, "ready", "occupied", {
          actorId: frontDesk,
          at: checkedInAt,
        });
        const folio = await tx.folio.create({
          data: { bookingId: booking.id, openedAt: checkedInAt },
          select: { id: true },
        });
        const stay = { checkInDate, checkOutDate };
        const night = (date: LocalDate, postedById: string | null, postedAt: Date) => ({
          folioId: folio.id,
          kind: "night" as const,
          nightDate: dbDate(date),
          description: nightDescription(date, roomType.name),
          amount: roomType.nightlyRate,
          postedById,
          businessDayId: openDayAt(postedAt),
          postedAt,
        });
        // Check-in posts the nights due then, the first one included (D11).
        const firstNights = dueNights(stay, [], dayAt(checkedInAt).currentNight, {
          firstNight: true,
        });
        const lines = firstNights.map((date) => night(date, frontDesk, checkedInAt));
        // The job posts each later night soon after the check-out time that
        // starts it, with no poster (D12), up to now or the check-out.
        const end = demo.stay.checkedOut
          ? new Date(Math.max(startOfToday.getTime(), onDemoDay(50).getTime()))
          : now;
        for (const date of dueNights(stay, firstNights, dayAt(end).currentNight)) {
          const postedAt = new Date(
            Math.min(at(date, settings.checkOutTime).getTime() + 5 * MINUTE, end.getTime()),
          );
          lines.push(night(date, null, postedAt));
        }
        await tx.folioLine.createMany({ data: lines });
        added.folioLines += lines.length;

        if (demoDay && demo.stay.deposit) {
          const paidAt = new Date(Math.min(onDemoDay(90 - index).getTime(), end.getTime()));
          await addDeposit(folio.id, demo.stay.deposit, paidAt);
        }
        if (!demo.stay.checkedOut) continue;

        // Check-out (D13): the nights due were posted above; the rest is paid
        // in cash, then the booking, the folio and the room in one step each.
        const balance = folioBalance(
          await tx.folioLine.findMany({
            where: { folioId: folio.id },
            select: { amount: true },
          }),
        );
        if (balance > 0) await addPayment(folio.id, balance, end);
        await tx.booking.update({
          where: { id: booking.id },
          data: {
            status: "checked_out",
            checkedOutAt: end,
            checkedOutById: frontDesk,
            version: { increment: 1 },
          },
        });
        await tx.folio.update({
          where: { id: folio.id },
          data: { status: "closed", closedAt: end },
        });
        await setStatus(tx, room!.id, "occupied", "dirty", {
          actorId: frontDesk,
          at: end,
        });
      }

      // ── Ahmed Ali's room charge (D19) ──────────────────────────────────
      if (demoDay) await addRoomCharge(demoDay.id);

      /** v4's deposit as a cash payment, when the folio has none yet. */
      async function addDeposit(folioId: string, deposit: number, paidAt: Date) {
        if (await tx.folioLine.findFirst({ where: { folioId, kind: "payment" } })) return;
        // At most the balance due then (D17): never a credit balance.
        const due = folioBalance(
          await tx.folioLine.findMany({
            where: { folioId, postedAt: { lte: paidAt } },
            select: { amount: true },
          }),
        );
        const amount = Math.min(deposit, due);
        if (amount > 0) await addPayment(folioId, amount, paidAt);
      }

      /** A cash payment at the counter and its folio line (D17), on the demo day. */
      async function addPayment(folioId: string, amount: number, paidAt: Date) {
        const payment = await tx.payment.create({
          data: {
            folioId,
            method: "cash",
            entry: "counter",
            amount,
            takenById: frontDesk,
            businessDayId: demoDay!.id,
            at: paidAt,
          },
          select: { id: true },
        });
        await tx.folioLine.create({
          data: {
            folioId,
            kind: "payment",
            description: "Cash",
            amount: -amount,
            paymentId: payment.id,
            postedById: frontDesk,
            businessDayId: demoDay!.id,
            postedAt: paidAt,
          },
        });
        added.payments += 1;
        added.folioLines += 1;
      }

      /**
       * The bar tab, served and paid as one part by charge to room (D19):
       * the part's payment with method `room` and the tip, the bill closed,
       * and one `room_charge` line of the part plus the tip on the folio.
       */
      async function addRoomCharge(dayId: string) {
        const charge = DEMO_ROOM_CHARGE;
        const room = rooms.get(charge.room)!;
        const stay = await tx.booking.findFirst({
          where: {
            roomId: room.id,
            status: "checked_in",
            guest: { fullName: charge.guestName },
          },
          select: { folio: { select: { id: true, status: true } } },
        });
        const folio = stay?.folio;
        if (folio?.status !== "open") return;
        if (
          await tx.folioLine.findFirst({
            where: { folioId: folio.id, kind: "room_charge" },
          })
        ) {
          return;
        }
        const waiter = staff.get("waiter")!;
        const cashier = staff.get("cashier")!;
        const opened = onDemoDay(charge.opened);
        const approvedAt = onDemoDay(charge.opened - 2);
        const servedAt = onDemoDay(charge.served);
        const chargedAt = onDemoDay(charge.charged);

        const bill = await tx.bill.create({
          data: {
            kind: "tab",
            tabName: charge.tabName,
            ownerId: waiter,
            businessDayId: dayId,
            openedAt: opened,
          },
          select: { id: true },
        });
        added.bills += 1;
        const round = await tx.round.create({
          data: {
            billId: bill.id,
            seq: 1,
            status: "approved",
            createdById: waiter,
            createdAt: onDemoDay(charge.opened - 1),
            sentAt: onDemoDay(charge.opened - 1),
            decidedAt: approvedAt,
            decidedById: cashier,
          },
          select: { id: true },
        });
        added.rounds += 1;

        const items: {
          id: string;
          station: Station;
          unitPrice: number;
          quantity: number;
        }[] = [];
        for (const [name, quantity] of charge.lines) {
          const serve = await tx.menuServe.findFirst({
            where: { name: REGULAR_SERVE, item: { name } },
            select: {
              id: true,
              name: true,
              price: true,
              item: { select: { id: true, station: true } },
            },
          });
          if (!serve) throw new Error(`Demo menu has no ${name}: run seedDemoData first`);
          const item = await tx.roundItem.create({
            data: {
              roundId: round.id,
              menuItemId: serve.item.id,
              serveId: serve.id,
              itemName: name,
              serveName: serve.name,
              station: serve.item.station,
              unitPrice: serve.price,
              quantity,
            },
            select: { id: true },
          });
          items.push({
            id: item.id,
            station: serve.item.station,
            unitPrice: serve.price,
            quantity,
          });
        }
        for (const station of ["bar", "kitchen"] as const) {
          const ids = items.filter((item) => item.station === station).map((item) => item.id);
          if (ids.length === 0) continue;
          const ticket = await tx.ticket.create({
            data: {
              roundId: round.id,
              businessDayId: dayId,
              station,
              number: await nextNumber(tx, dayId, station),
              status: "served",
              approvedAt,
              readyAt: onDemoDay(charge.served + 3),
              servedAt,
              servedById: waiter,
            },
            select: { id: true },
          });
          added.tickets += 1;
          await tx.roundItem.updateMany({
            where: { id: { in: ids } },
            data: { ticketId: ticket.id },
          });
        }
        await tx.round.update({
          where: { id: round.id },
          data: { status: "served" },
        });

        const { total } = billTotals(items, []);
        const part = await tx.billPart.create({
          data: {
            billId: bill.id,
            index: 1,
            mode: "whole",
            amountDue: total,
            status: "paid",
            paidAt: chargedAt,
            version: 1,
          },
          select: { id: true },
        });
        added.parts += 1;
        const payment = await tx.payment.create({
          data: {
            billPartId: part.id,
            method: "room",
            entry: "room_charge",
            amount: total,
            tip: charge.tip,
            takenById: waiter,
            businessDayId: dayId,
            at: chargedAt,
          },
          select: { id: true },
        });
        added.payments += 1;
        await tx.bill.update({
          where: { id: bill.id },
          data: {
            status: "paid",
            closedAt: chargedAt,
            version: { increment: 1 },
          },
        });
        const label = billLabel({ table: null, tabName: charge.tabName });
        await tx.folioLine.create({
          data: {
            folioId: folio.id,
            kind: "room_charge",
            description:
              charge.tip > 0
                ? `${label} · tip ${etb(santim(charge.tip)).replace(/\.00 ETB$/, " ETB")}`
                : label,
            amount: total + charge.tip,
            paymentId: payment.id,
            postedById: waiter,
            businessDayId: dayId,
            postedAt: chargedAt,
          },
        });
        added.folioLines += 1;
      }

      /** A booking is made a few days before its stay, as v4's are. */
      function bookedAt(demo: DemoBooking): Date {
        return new Date(now.getTime() - Math.max(1, 3 - demo.checkIn) * DAY);
      }
    },
    { timeout: 60_000 },
  );

  return added;
}

/**
 * Whether a booking fits (D7): its room, if any, is live, not out of order
 * and has no live booking on its nights, and its type has a free room on
 * every night. A booking counts in its room's type once it has a room.
 */
async function fits(
  tx: Tx,
  booking: {
    roomId: string | null;
    roomTypeId: string;
    checkInDate: LocalDate;
    checkOutDate: LocalDate;
  },
): Promise<boolean> {
  const live = { in: ["booked", "checked_in"] as ("booked" | "checked_in")[] };
  const meets = {
    checkInDate: { lt: dbDate(booking.checkOutDate) },
    checkOutDate: { gt: dbDate(booking.checkInDate) },
  };
  if (booking.roomId) {
    const room = await tx.room.findUniqueOrThrow({
      where: { id: booking.roomId },
      select: { status: true, removedAt: true },
    });
    if (room.removedAt || room.status === "out_of_order") return false;
    if (
      await tx.booking.findFirst({
        where: { roomId: booking.roomId, status: live, ...meets },
      })
    ) {
      return false;
    }
  }
  const capacity = await tx.room.count({
    where: {
      roomTypeId: booking.roomTypeId,
      removedAt: null,
      status: { not: "out_of_order" },
    },
  });
  const others = await tx.booking.findMany({
    where: {
      status: live,
      ...meets,
      OR: [
        { room: { roomTypeId: booking.roomTypeId } },
        { roomId: null, roomTypeId: booking.roomTypeId },
      ],
    },
    select: { checkInDate: true, checkOutDate: true },
  });
  const nights = nightsOf(booking.checkInDate, booking.checkOutDate);
  const occupancy = new Map<LocalDate, number>();
  for (const other of others) {
    for (const night of nightsOf(dateOf(other.checkInDate), dateOf(other.checkOutDate))) {
      occupancy.set(night, (occupancy.get(night) ?? 0) + 1);
    }
  }
  return firstFullNight(capacity, occupancy, nights) === null;
}

/**
 * A room status change with its log row and version step, as the
 * housekeeping and stay use cases make it (D2, D20). Entering out of order
 * sets the note; leaving it clears it.
 */
async function setStatus(
  tx: Tx,
  roomId: string,
  from: RoomStatus,
  to: RoomStatus,
  change: { actorId: string; at: Date; note?: string },
): Promise<void> {
  const { count } = await tx.room.updateMany({
    where: { id: roomId, status: from },
    data: {
      status: to,
      outOfOrderNote: to === "out_of_order" ? (change.note ?? null) : null,
      version: { increment: 1 },
    },
  });
  if (count !== 1) throw new Error(`Demo room ${roomId} is not ${from}`);
  await tx.roomStatusLog.create({
    data: {
      roomId,
      from,
      to,
      note: change.note ?? null,
      actorId: change.actorId,
      at: change.at,
    },
  });
}

/** The day's next ticket number at `station` (DEC-0034), as round approval takes it. */
async function nextNumber(tx: Tx, businessDayId: string, station: Station): Promise<number> {
  const [row] = await tx.$queryRaw<{ last: number }[]>`
    INSERT INTO "TicketCounter" ("businessDayId", "station", "last")
    VALUES (${businessDayId}::uuid, ${station}::"Station", 1)
    ON CONFLICT ("businessDayId", "station")
    DO UPDATE SET "last" = "TicketCounter"."last" + 1
    RETURNING "last"`;
  return row!.last;
}
