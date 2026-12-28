import { hashPassword } from "@waldo/auth/server";
import { dateOf, dueNights, folioBalance } from "@waldo/core/inn";
import { newId } from "@waldo/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import {
  DEMO_BOOKINGS,
  DEMO_ROOM_CHARGE,
  DEMO_ROOMS,
  DEMO_ROOM_TYPES,
  seedDemoInn,
} from "../../scripts/demo-inn";
import { seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import { seedDemoService } from "../../scripts/demo-service";
import { failingChecks, roomOverlaps } from "./demo-inn-helpers";

/**
 * `pnpm db:seed`'s inn (FEATURE-0613, task 13.1, EPIC-06/D27): v4's room
 * types, rooms and bookings relative to today, the in-house folios with their
 * nights and payments on the open demo day, and Ahmed Ali's room charge.
 */

// 15:00 in Addis Ababa (UTC+3), the venue's default timezone: past the
// 11:00 check-out time, so tonight (26 Dec) is the night in progress.
const NOW = new Date("2026-12-26T12:00:00.000Z");
const TODAY = "2026-12-26";
const ETB = 100;

const byGuest = (fullName: string) =>
  db.booking.findFirstOrThrow({
    where: { guest: { fullName } },
    include: {
      guest: true,
      room: { select: { number: true } },
      roomType: { select: { name: true } },
      folio: {
        include: { lines: { orderBy: [{ postedAt: "asc" }, { id: "asc" }] } },
      },
    },
  });

/** Every row the seed may touch, to compare two runs. */
async function snapshot() {
  return {
    types: await db.roomType.findMany({ orderBy: { id: "asc" } }),
    rooms: await db.room.findMany({ orderBy: { id: "asc" } }),
    log: await db.roomStatusLog.findMany({ orderBy: { id: "asc" } }),
    guests: await db.guest.findMany({ orderBy: { id: "asc" } }),
    bookings: await db.booking.findMany({ orderBy: { id: "asc" } }),
    folios: await db.folio.findMany({ orderBy: { id: "asc" } }),
    lines: await db.folioLine.findMany({ orderBy: { id: "asc" } }),
    payments: await db.payment.findMany({ orderBy: { id: "asc" } }),
    bills: await db.bill.findMany({ orderBy: { id: "asc" } }),
    reservations: await db.reservation.count(),
  };
}

afterEach(() => {
  vi.unstubAllEnvs();
});

let before: { tableBills: number; reservations: number };

beforeAll(async () => {
  await seedDemoData(db);
  await seedDemoService(db, { hashPassword, generateId: newId, now: NOW });
  await seedDemoPayments(db, { generateId: newId, now: NOW });
  await seedDemoLounge(db, { now: NOW });
  before = {
    tableBills: await db.bill.count({ where: { kind: "table" } }),
    reservations: await db.reservation.count(),
  };
});

describe("seedDemoInn", () => {
  it("refuses to run in production and writes nothing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemoInn(db, { now: NOW })).rejects.toThrow(/not seeded in production/);
    expect(await db.roomType.count()).toBe(0);
    expect(await db.booking.count()).toBe(0);
  });

  it("adds the inn, and a second run on the same day changes nothing", async () => {
    expect(await seedDemoInn(db, { now: NOW })).toEqual({
      roomTypes: 4,
      rooms: 14,
      bookings: 12,
      // Nights: Selam 3, Daniel 3, Feven 2, Sara 2, Robel 3, Ahmed 2; five
      // cash payments; the room charge.
      folioLines: 15 + 5 + 1,
      // Four deposits, Feven's balance at check-out, and the room charge.
      payments: 6,
      bills: 1,
      rounds: 1,
      tickets: 2,
      parts: 1,
    });
    const rows = await snapshot();

    const none = {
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
    expect(await seedDemoInn(db, { now: NOW })).toEqual(none);
    // Later the same local day: the same dates, so the same bookings.
    expect(await seedDemoInn(db, { now: new Date(NOW.getTime() + 6 * 60 * 60_000) })).toEqual(none);
    expect(await snapshot()).toEqual(rows);
  });

  it("holds every CHECK of the tables it writes, and no room is booked twice", async () => {
    expect(await failingChecks()).toEqual([]);
    expect(await roomOverlaps()).toBe(0);
  });

  it("adds v4's four types and fourteen rooms, each status with its log row", async () => {
    const types = await db.roomType.findMany({
      orderBy: { nightlyRate: "asc" },
    });
    expect(
      types.map(({ name, maxGuests, nightlyRate }) => ({
        name,
        maxGuests,
        nightlyRate,
      })),
    ).toEqual(DEMO_ROOM_TYPES.map((type) => ({ ...type })));

    const rooms = await db.room.findMany({
      orderBy: { number: "asc" },
      include: {
        roomType: { select: { name: true } },
        statusLog: { orderBy: { id: "asc" } },
      },
    });
    expect(rooms.map((room) => [room.number, room.floor, room.roomType.name])).toEqual(
      DEMO_ROOMS.map((room) => [room.number, room.floor, room.type]),
    );
    const status = Object.fromEntries(rooms.map((room) => [room.number, room.status]));
    expect(status).toEqual({
      "101": "occupied",
      "102": "occupied",
      "103": "dirty",
      "104": "ready",
      "105": "dirty",
      "106": "cleaning",
      "201": "occupied",
      "202": "ready",
      "203": "ready",
      "204": "occupied",
      "205": "out_of_order",
      "206": "ready",
      "301": "occupied",
      "302": "ready",
    });

    const kebede = await db.user.findUniqueOrThrow({
      where: { email: "kebede@demo.flamingo.test" },
    });
    const ruth = await db.user.findUniqueOrThrow({
      where: { email: "ruth@demo.flamingo.test" },
    });
    const room = (number: string) => rooms.find((row) => row.number === number)!;
    expect(room("205")).toMatchObject({
      outOfOrderNote: "Plumbing: shower is leaking",
      version: 1,
    });
    expect(room("205").statusLog).toMatchObject([
      {
        from: "ready",
        to: "out_of_order",
        note: "Plumbing: shower is leaking",
        actorId: kebede.id,
      },
    ]);
    expect(room("106").statusLog).toMatchObject([
      { from: "dirty", to: "cleaning", actorId: kebede.id },
    ]);
    expect(room("105").statusLog).toEqual([]);
    expect(room("103").statusLog).toMatchObject([
      { from: "ready", to: "occupied", actorId: ruth.id },
      { from: "occupied", to: "dirty", actorId: ruth.id },
    ]);
    expect(room("103").version).toBe(2);
    expect(room("301").statusLog).toMatchObject([
      { from: "ready", to: "occupied", actorId: ruth.id },
    ]);
    for (const row of rooms) {
      // Each logged change is one version step, and the last one is the room's status.
      expect(row.version).toBe(row.statusLog.length);
      expect(row.statusLog.at(-1)?.to ?? row.status).toBe(row.status);
      for (const entry of row.statusLog)
        expect(entry.at.getTime()).toBeLessThanOrEqual(NOW.getTime());
    }
  });

  it("books v4's guests relative to today, all made by the demo front desk", async () => {
    const ruth = await db.user.findUniqueOrThrow({
      where: { email: "ruth@demo.flamingo.test" },
    });
    const bookings = await db.booking.findMany({
      include: {
        guest: true,
        room: { select: { number: true, roomTypeId: true } },
        roomType: true,
      },
    });
    expect(bookings).toHaveLength(DEMO_BOOKINGS.length);
    const view = Object.fromEntries(
      bookings.map((booking) => [
        booking.guest.fullName,
        [
          booking.status,
          booking.room?.number ?? booking.roomType.name,
          dateOf(booking.checkInDate),
          dateOf(booking.checkOutDate),
        ],
      ]),
    );
    expect(view).toEqual({
      "Selam Haile": ["checked_in", "101", "2026-12-24", "2026-12-27"],
      "Daniel Mekonnen": ["checked_in", "102", "2026-12-23", TODAY],
      "Feven Mamo": ["checked_out", "103", "2026-12-24", TODAY],
      "Yonas Kebede": ["booked", "105", TODAY, "2026-12-28"],
      "Sara Johnson": ["checked_in", "201", "2026-12-25", "2026-12-29"],
      "Martha Tadesse": ["booked", "202", TODAY, "2026-12-27"],
      "Robel Girma": ["checked_in", "204", "2026-12-24", "2026-12-28"],
      "Ahmed Ali": ["checked_in", "301", "2026-12-25", "2026-12-28"],
      "Hiwot Lemma": ["booked", "203", "2026-12-27", "2026-12-29"],
      "Kidist and Samuel Bekele": ["booked", "302", "2026-12-29", "2026-12-31"],
      "Elias Worku": ["booked", "104", "2026-12-28", "2026-12-30"],
      "Bereket Solomon": ["booked", "Twin", "2026-12-28", "2026-12-30"],
    });

    for (const booking of bookings) {
      expect(booking.createdById).toBe(ruth.id);
      expect(booking.createdAt.getTime()).toBeLessThan(NOW.getTime());
      expect(booking.guests).toBeLessThanOrEqual(booking.roomType.maxGuests);
      // The phone as the booking form stores it, and the surname its last word (D8).
      expect(booking.guest.phone).toMatch(/^\+?\d+$/);
      expect(booking.guest.surname).toBe(booking.guest.fullName.split(" ").at(-1));
      // A room sets the booking's type (D8).
      expect(booking.room?.roomTypeId ?? booking.roomTypeId).toBe(booking.roomTypeId);
    }
    for (const booking of bookings.filter(({ status }) => status === "booked")) {
      expect(booking).toMatchObject({ checkedInAt: null, checkedInById: null, version: 0 });
      expect(booking.guest).toMatchObject({ idDocumentType: null, idNumber: null });
    }
    for (const booking of bookings.filter(({ status }) => status !== "booked")) {
      expect(booking.checkedInById).toBe(ruth.id);
      expect(booking.checkedInAt!.getTime()).toBeGreaterThan(booking.createdAt.getTime());
      expect(booking.guest.idDocumentType).not.toBeNull();
      expect(booking.version).toBe(booking.status === "checked_out" ? 2 : 1);
    }
    expect((await byGuest("Sara Johnson")).guest).toMatchObject({
      phone: "+447700900123",
      surname: "Johnson",
      idDocumentType: "passport",
    });
    expect((await byGuest("Kidist and Samuel Bekele")).guest.surname).toBe("Bekele");
  });

  it("posts each in-house folio's due nights: the first at check-in, the rest by the job", async () => {
    const ruth = await db.user.findUniqueOrThrow({
      where: { email: "ruth@demo.flamingo.test" },
    });
    const day = await db.businessDay.findFirstOrThrow({
      where: { status: "open" },
    });
    const stays = await db.booking.findMany({
      where: { status: "checked_in" },
      include: {
        roomType: true,
        folio: {
          include: {
            lines: { where: { kind: "night" }, orderBy: { nightDate: "asc" } },
          },
        },
      },
    });
    expect(stays).toHaveLength(5);
    for (const stay of stays) {
      const dates = {
        checkInDate: dateOf(stay.checkInDate),
        checkOutDate: dateOf(stay.checkOutDate),
      };
      expect(stay.folio).toMatchObject({
        status: "open",
        closedAt: null,
        openedAt: stay.checkedInAt,
      });
      const nights = stay.folio!.lines;
      // Every night due now (D3, D12), none missing: tonight's is due at 15:00.
      expect(nights.map((line) => dateOf(line.nightDate!))).toEqual(dueNights(dates, [], TODAY));
      expect(
        dueNights(
          dates,
          nights.map((line) => dateOf(line.nightDate!)),
          TODAY,
        ),
      ).toEqual([]);
      const [first, ...later] = nights;
      expect(first).toMatchObject({
        postedById: ruth.id,
        postedAt: stay.checkedInAt,
      });
      for (const line of later) expect(line.postedById).toBeNull();
      for (const line of nights) {
        expect(line.amount).toBe(stay.roomType.nightlyRate);
        expect(line.description).toMatch(new RegExp(` · ${stay.roomType.name}$`));
        expect(line.postedAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
        // Tonight's night was posted on the demo day; the earlier ones before it opened.
        expect(line.businessDayId).toBe(line.postedAt >= day.openedAt ? day.id : null);
      }
    }
    expect((await byGuest("Robel Girma")).folio!.lines.map((line) => line.description)).toEqual([
      "Night of 24 Dec · Deluxe",
      "Night of 25 Dec · Deluxe",
      "Night of 26 Dec · Deluxe",
    ]);
  });

  it("takes v4's deposits in cash on the demo day and leaves the balances due", async () => {
    const ruth = await db.user.findUniqueOrThrow({
      where: { email: "ruth@demo.flamingo.test" },
    });
    const day = await db.businessDay.findFirstOrThrow({
      where: { status: "open" },
    });
    const balance = async (guest: string) => folioBalance((await byGuest(guest)).folio!.lines);
    expect(await balance("Selam Haile")).toBe((3 * 2_400 - 2_400) * ETB);
    expect(await balance("Daniel Mekonnen")).toBe(3 * 2_400 * ETB);
    expect(await balance("Sara Johnson")).toBe((2 * 3_600 - 3_600) * ETB);
    expect(await balance("Robel Girma")).toBe(3 * 3_600 * ETB);

    const payments = await db.payment.findMany({
      where: { folioId: { not: null } },
      include: { folioLines: true },
    });
    expect(payments).toHaveLength(5);
    for (const payment of payments) {
      expect(payment).toMatchObject({
        method: "cash",
        entry: "counter",
        tip: 0,
        takenById: ruth.id,
        businessDayId: day.id,
      });
      expect(payment.at.getTime()).toBeGreaterThanOrEqual(day.openedAt.getTime());
      expect(payment.at.getTime()).toBeLessThanOrEqual(NOW.getTime());
      expect(payment.folioLines).toMatchObject([
        {
          kind: "payment",
          amount: -payment.amount,
          folioId: payment.folioId,
          postedById: ruth.id,
        },
      ]);
    }
    // No folio was ever paid past its balance (D17).
    for (const folio of await db.folio.findMany({ include: { lines: true } })) {
      for (const line of folio.lines.filter((row) => row.kind === "payment")) {
        const earlier = folio.lines.filter((row) => row.postedAt <= line.postedAt);
        expect(folioBalance(earlier)).toBeGreaterThanOrEqual(0);
      }
    }
  });

  it("checks Feven Mamo out today with a settled, closed folio", async () => {
    const ruth = await db.user.findUniqueOrThrow({
      where: { email: "ruth@demo.flamingo.test" },
    });
    const feven = await byGuest("Feven Mamo");
    expect(feven).toMatchObject({
      status: "checked_out",
      checkedOutById: ruth.id,
    });
    const checkedOutAt = feven.checkedOutAt!;
    // Today in Addis Ababa: after its midnight (21:00 UTC the day before).
    expect(checkedOutAt.getTime()).toBeGreaterThanOrEqual(Date.parse("2026-12-25T21:00:00Z"));
    expect(checkedOutAt.getTime()).toBeLessThanOrEqual(NOW.getTime());
    expect(feven.folio).toMatchObject({
      status: "closed",
      closedAt: checkedOutAt,
    });
    expect(feven.folio!.lines.map((line) => [line.kind, line.amount])).toEqual([
      ["night", 2_800 * ETB],
      ["night", 2_800 * ETB],
      ["payment", -2_800 * ETB],
      ["payment", -2_800 * ETB],
    ]);
    expect(folioBalance(feven.folio!.lines)).toBe(0);
  });

  it("charges Ahmed Ali's bar tab to room 301, served and charged by Hana Girma", async () => {
    const hana = await db.user.findUniqueOrThrow({
      where: { email: "hana@demo.flamingo.test" },
    });
    const bill = await db.bill.findFirstOrThrow({
      where: { tabName: DEMO_ROOM_CHARGE.tabName },
      include: {
        rounds: { include: { items: true, tickets: true } },
        parts: { include: { payments: { include: { folioLines: true } } } },
      },
    });
    expect(bill).toMatchObject({
      kind: "tab",
      tableId: null,
      ownerId: hana.id,
      status: "paid",
    });
    const [round] = bill.rounds;
    expect(round).toMatchObject({ status: "served", createdById: hana.id });
    for (const ticket of round!.tickets) {
      expect(ticket).toMatchObject({ status: "served", servedById: hana.id });
    }
    const due = round!.items.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);

    const [part] = bill.parts;
    expect(part).toMatchObject({
      index: 1,
      mode: "whole",
      amountDue: due,
      status: "paid",
    });
    const [payment] = part!.payments;
    expect(payment).toMatchObject({
      method: "room",
      entry: "room_charge",
      amount: due,
      tip: DEMO_ROOM_CHARGE.tip,
      takenById: hana.id,
      folioId: null,
    });

    const ahmed = await byGuest("Ahmed Ali");
    expect(payment!.folioLines).toMatchObject([
      {
        folioId: ahmed.folio!.id,
        kind: "room_charge",
        amount: due + DEMO_ROOM_CHARGE.tip,
        description: "Ahmed Ali (room 301) · tip 50.00 ETB",
        postedById: hana.id,
      },
    ]);
    // Two nights at 5,500, the 5,500 deposit, and the tab with its tip.
    expect(folioBalance(ahmed.folio!.lines)).toBe(5_500 * ETB + due + DEMO_ROOM_CHARGE.tip);
  });

  it("adds no table bill and no reservation", async () => {
    expect(await db.bill.count({ where: { kind: "table" } })).toBe(before.tableBills);
    expect(
      await db.bill.count({
        where: { kind: "tab", tabName: DEMO_ROOM_CHARGE.tabName },
      }),
    ).toBe(1);
    expect(await db.reservation.count()).toBe(before.reservations);
  });
});
