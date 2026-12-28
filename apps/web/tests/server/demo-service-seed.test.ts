import { hashPassword } from "@waldo/auth/server";
import { newId } from "@waldo/shared";
import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { DEMO_PASSWORD, DEMO_STAFF, seedDemoService } from "../../scripts/demo-service";
import { get, signIn } from "./helpers";

/**
 * `pnpm db:seed`'s service data (FEATURE-0309, task 9.1): the demo staff, an
 * open business day and v2's open bills, tickets, notifications and call.
 */

const NOW = new Date("2026-12-26T19:30:00.000Z");
const options = { hashPassword, generateId: newId, now: NOW };

const emailOf = (key: (typeof DEMO_STAFF)[number]["key"]) =>
  DEMO_STAFF.find((member) => member.key === key)!.email;

async function counts() {
  return {
    staff: await db.user.count({ where: { email: { in: DEMO_STAFF.map((m) => m.email) } } }),
    days: await db.businessDay.count(),
    bills: await db.bill.count(),
    rounds: await db.round.count(),
    tickets: await db.ticket.count(),
    notifications: await db.notification.count(),
    calls: await db.tableCall.count(),
  };
}

/** A board's data, as text, for a signed-in demo account. */
async function board(key: (typeof DEMO_STAFF)[number]["key"], path: string): Promise<string> {
  const { cookie, status } = await signIn(emailOf(key), DEMO_PASSWORD);
  expect(status).toBe(200);
  const response = await get(path, cookie);
  expect(response.status).toBe(200);
  return JSON.stringify(((await response.json()) as { data: unknown }).data);
}

const first = {
  staff: 11,
  days: 1,
  bills: 9,
  rounds: 12,
  tickets: 15,
  notifications: 4,
  calls: 1,
};

// The file shares one database: start from no service data, menu or floor.
beforeAll(async () => {
  await db.notification.deleteMany();
  await db.tableCall.deleteMany();
  await db.roundItem.deleteMany();
  await db.ticket.deleteMany();
  await db.round.deleteMany();
  await db.bill.deleteMany();
  await db.ticketCounter.deleteMany();
  await db.businessDay.deleteMany();
  await db.diningTable.deleteMany();
  await db.section.deleteMany();
  await db.menuItem.deleteMany();
  await db.menuCategory.deleteMany({ where: { parentId: { not: null } } });
  await db.menuCategory.deleteMany();
  await db.user.deleteMany({ where: { email: { in: DEMO_STAFF.map((m) => m.email) } } });

  await seedDemoData(db);
});

describe("seedDemoService", () => {
  it("adds the staff, the day and v2's bills, and a second run adds nothing", async () => {
    expect(await seedDemoService(db, options)).toEqual(first);
    expect(await counts()).toEqual(first);

    expect(await seedDemoService(db, options)).toEqual({
      staff: 0,
      days: 0,
      bills: 0,
      rounds: 0,
      tickets: 0,
      notifications: 0,
      calls: 0,
    });
    expect(await counts()).toEqual(first);
  });

  it("numbers the day's tickets from B-1 and K-1 in approval order (DEC-0034)", async () => {
    const tickets = await db.ticket.findMany({
      orderBy: [{ station: "asc" }, { number: "asc" }],
      select: { station: true, number: true },
    });
    const numbers = (station: "bar" | "kitchen") =>
      tickets.filter((ticket) => ticket.station === station).map((ticket) => ticket.number);
    expect(numbers("bar")).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(numbers("kitchen")).toEqual([1, 2, 3, 4, 5, 6]);
    const counters = await db.ticketCounter.findMany({ orderBy: { station: "asc" } });
    expect(counters.map(({ station, last }) => [station, last])).toEqual([
      ["bar", 9],
      ["kitchen", 6],
    ]);
  });

  it("closes a round whose tickets are all served, and links every line to its ticket", async () => {
    expect(await db.round.count({ where: { status: "served" } })).toBe(3);
    expect(
      await db.roundItem.count({ where: { ticketId: null, round: { status: "approved" } } }),
    ).toBe(0);
  });

  it("gives every board data on a fresh database", async () => {
    expect(await board("C1", "/api/v1/day")).toContain('"status":"open"');

    const approvals = await board("C1", "/api/v1/approvals");
    expect(approvals).toContain("L4");
    expect(approvals).toContain("L1");

    const bar = await board("X1", "/api/v1/stations/bar/tickets");
    for (const label of ["B-4", "B-5", "B-6", "B-8", "B-9"]) expect(bar).toContain(label);
    const kitchen = await board("K1", "/api/v1/stations/kitchen/tickets");
    for (const label of ["K-3", "K-4", "K-6"]) expect(kitchen).toContain(label);

    const floor = await board("W1", "/api/v1/floor");
    for (const label of ["L1", "L2", "L4", "T2", "T3", "V2"]) expect(floor).toContain(label);
    const tabs = await board("W1", "/api/v1/tabs");
    for (const name of ["Yonas", "Dawit", "Marta and friends"]) expect(tabs).toContain(name);

    const inbox = await board("W1", "/api/v1/notifications");
    expect(inbox).toContain("Table L2: B-6 is ready for pickup");
    expect(inbox).toContain("Table L2 is calling");
    expect(await board("X1", "/api/v1/notifications")).toContain(
      "Marta and friends: round 1 was sent back",
    );
    expect(await board("W1", "/api/v1/calls")).toContain("L2");
  });
});
