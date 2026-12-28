import { hashPassword } from "@waldo/auth/server";
import { folioBalance } from "@waldo/core/inn";
import { newId } from "@waldo/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { DEMO_ROOM_CHARGE, seedDemoInn } from "../../scripts/demo-inn";
import { seedDemoService } from "../../scripts/demo-service";
import { failingChecks, roomOverlaps } from "./demo-inn-helpers";

/**
 * `pnpm db:seed`'s inn on a database whose demo day is closed (EPIC-06/D27):
 * money is taken only on an open day, so the folios keep their balances and
 * the checked-out stay is left out, until a demo day opens.
 */

// 09:00 in Addis Ababa: before the 11:00 check-out time, so last night is
// the night in progress and tonight's is not due yet.
const NOW = new Date("2026-12-26T06:00:00.000Z");

const folioOf = async (fullName: string) => {
  const booking = await db.booking.findFirstOrThrow({
    where: { guest: { fullName } },
    include: { folio: { include: { lines: true } } },
  });
  return booking.folio!;
};

beforeAll(async () => {
  await seedDemoData(db);
  await seedDemoService(db, { hashPassword, generateId: newId, now: NOW });
  // The cashier closes the demo day.
  const day = await db.businessDay.findFirstOrThrow({
    where: { status: "open" },
  });
  await db.businessDay.update({
    where: { id: day.id },
    data: {
      status: "closed",
      closedAt: new Date(NOW.getTime() - 60 * 60_000),
      closedById: day.openedById,
      expectedCash: 0,
      countedCash: 0,
      cashDifference: 0,
    },
  });
});

describe("seedDemoInn without an open demo day", () => {
  it("adds the rooms and the stays with their nights, and no money", async () => {
    expect(await seedDemoInn(db, { now: NOW })).toMatchObject({
      roomTypes: 4,
      rooms: 14,
      // All but Feven Mamo, who checked out.
      bookings: 11,
      // Selam 2, Daniel 3, Sara 1, Robel 2, Ahmed 1: tonight's is not due before 11:00.
      folioLines: 9,
      payments: 0,
      bills: 0,
    });
    expect(await db.booking.count({ where: { guest: { fullName: "Feven Mamo" } } })).toBe(0);
    expect(await db.payment.count()).toBe(0);
    expect(await db.bill.count({ where: { tabName: DEMO_ROOM_CHARGE.tabName } })).toBe(0);
    // 103 has no stay, so it is still ready.
    expect(await db.room.findFirstOrThrow({ where: { number: "103" } })).toMatchObject({
      status: "ready",
    });
    expect(folioBalance((await folioOf("Selam Haile")).lines)).toBe(2 * 240_000);
    for (const line of await db.folioLine.findMany()) expect(line.businessDayId).toBeNull();
    expect(await failingChecks()).toEqual([]);
  });

  it("adds the deposits, Feven Mamo's stay and the room charge once a demo day opens", async () => {
    const cashier = await db.user.findUniqueOrThrow({
      where: { email: "dawit@demo.flamingo.test" },
    });
    const later = new Date(NOW.getTime() + 30 * 60_000);
    await db.businessDay.create({
      data: {
        businessDate: new Date("2026-12-26T00:00:00.000Z"),
        openingFloat: 0,
        openedAt: new Date(NOW.getTime() - 10 * 60_000),
        openedById: cashier.id,
      },
    });

    expect(await seedDemoInn(db, { now: later })).toMatchObject({
      roomTypes: 0,
      rooms: 0,
      bookings: 1,
      // Three deposits, Feven's two payments, and the room charge.
      payments: 6,
      bills: 1,
    });
    expect(folioBalance((await folioOf("Selam Haile")).lines)).toBe(240_000);
    expect(folioBalance((await folioOf("Sara Johnson")).lines)).toBe(0);
    expect(await folioOf("Feven Mamo")).toMatchObject({ status: "closed" });
    expect(await db.room.findFirstOrThrow({ where: { number: "103" } })).toMatchObject({
      status: "dirty",
    });
    expect(await failingChecks()).toEqual([]);
    expect(await roomOverlaps()).toBe(0);

    // And nothing more after that.
    expect(await seedDemoInn(db, { now: later })).toMatchObject({
      bookings: 0,
      folioLines: 0,
      payments: 0,
      bills: 0,
    });
  });
});
