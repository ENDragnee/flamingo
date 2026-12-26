import type { NotificationView, RoundView, StationQueue, TicketView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { get, signedInStaff } from "./helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";
import { addSection, addTable, data } from "./venue-helpers";

/**
 * Station tickets (FEATURE-0305, tasks 5.1 to 5.4; station-tickets spec;
 * EPIC-03/D5, D6, D9; DEC-0034) through the mounted `/api` route, against a
 * real database. The tests run in order: the first approval of the file is
 * the day's first, and the last describe opens the next business day.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "tickets-boss@example.et");
const cashier = await signedInStaff("cashier", "tickets-cashier@example.et");
const waiter = await signedInStaff("waiter", "tickets-waiter@example.et");
const bartender = await signedInStaff("bartender", "tickets-bar@example.et");
const kitchen = await signedInStaff("kitchen", "tickets-kitchen@example.et");
await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const lounge = await addSection("Lounge", admin.cookie);
const table = async (label: string) => addTable(lounge.id, label, admin.cookie);

/** A mixed round on a new table, sent and approved; its tickets' labels by station. */
async function approvedMixedRound(label: string) {
  const bill = await openBill((await table(label)).id, waiter.cookie);
  const roundId = await sendRound(
    bill.id,
    [
      [beer.serveId, 2],
      [tibs.serveId, 1],
    ],
    waiter.cookie,
  );
  await approve(roundId, cashier.cookie);
  return { bill, roundId, tickets: await ticketsOf(roundId) };
}
const ticketsOf = async (roundId: string) =>
  Object.fromEntries(
    (await db.ticket.findMany({ where: { roundId } })).map((ticket) => [ticket.station, ticket]),
  );
const labelsOf = async (roundId: string) =>
  (await db.ticket.findMany({ where: { roundId }, orderBy: { station: "asc" } })).map(
    (ticket) => `${ticket.station === "bar" ? "B" : "K"}-${ticket.number}`,
  );
const queueOf = async (station: string, cookie: string) =>
  dataOf<StationQueue>(await call("GET", `/api/v1/stations/${station}/tickets`, cookie));
const ready = (id: string, cookie: string, key?: string) =>
  call("POST", `/api/v1/tickets/${id}/ready`, cookie, undefined, key);
const counterServe = (id: string, cookie: string) =>
  call("POST", `/api/v1/tickets/${id}/counter-serve`, cookie);

describe("Ticket numbers", () => {
  it("First tickets: the day's first mixed round gets B-1 and K-1, the next B-2 and K-2", async () => {
    const first = await approvedMixedRound("N1");
    expect(await labelsOf(first.roundId)).toEqual(["B-1", "K-1"]);
    const second = await approvedMixedRound("N2");
    expect(await labelsOf(second.roundId)).toEqual(["B-2", "K-2"]);
  });

  it("count up with no gap after a failed approval", async () => {
    const bill = await openBill((await table("N3")).id, waiter.cookie);
    const failing = await sendRound(
      bill.id,
      [
        [beer.serveId, 1],
        [tibs.serveId, 1],
      ],
      waiter.cookie,
    );
    // Makes the kitchen ticket's insert fail after the bar ticket was numbered.
    await db.$executeRawUnsafe(`
      CREATE FUNCTION test_fail_kitchen() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."roundId" = '${failing}'::uuid AND NEW.station = 'kitchen' THEN
          RAISE EXCEPTION 'test: kitchen insert fails';
        END IF;
        RETURN NEW;
      END $$`);
    await db.$executeRawUnsafe(
      `CREATE TRIGGER test_fail_kitchen BEFORE INSERT ON "Ticket" FOR EACH ROW EXECUTE FUNCTION test_fail_kitchen()`,
    );
    try {
      const response = await call("POST", `/api/v1/rounds/${failing}/approve`, cashier.cookie);
      expect(response.status).toBe(500);
    } finally {
      await db.$executeRawUnsafe(`DROP TRIGGER test_fail_kitchen ON "Ticket"`);
      await db.$executeRawUnsafe(`DROP FUNCTION test_fail_kitchen()`);
    }
    // Everything rolled back: the round still waits, with no ticket.
    expect((await db.round.findUniqueOrThrow({ where: { id: failing } })).status).toBe("pending");
    expect(await labelsOf(failing)).toEqual([]);

    await approve(failing, cashier.cookie);
    expect(await labelsOf(failing)).toEqual(["B-3", "K-3"]);
  });
});

describe("Station queues", () => {
  it("Bartender opens the bar queue: no kitchen tickets are shown", async () => {
    const bar = await queueOf("bar", bartender.cookie);
    expect(bar.station).toBe("bar");
    expect(bar.lateTicketMinutes).toBe(15);
    expect(bar.queued.length).toBeGreaterThan(0);
    expect(bar.queued.every((ticket) => ticket.station === "bar")).toBe(true);
    expect(bar.queued.map((ticket) => ticket.label)).toEqual(["B-1", "B-2", "B-3"]);
    expect(bar.queued[0]).toMatchObject({
      status: "queued",
      bill: { label: "N1", kind: "table" },
      owner: { id: waiter.id },
      items: [{ itemName: "St. George", serveName: "Regular", quantity: 2, note: null }],
      readyAt: null,
    });

    const kitchenQueue = await queueOf("kitchen", kitchen.cookie);
    expect(kitchenQueue.queued.map((ticket) => ticket.label)).toEqual(["K-1", "K-2", "K-3"]);
  });

  it("is refused for another station and to a waiter", async () => {
    expect((await call("GET", "/api/v1/stations/kitchen/tickets", bartender.cookie)).status).toBe(
      403,
    );
    expect((await call("GET", "/api/v1/stations/bar/tickets", kitchen.cookie)).status).toBe(403);
    expect((await call("GET", "/api/v1/stations/bar/tickets", waiter.cookie)).status).toBe(403);
    expect((await call("GET", "/api/v1/stations/garden/tickets", admin.cookie)).status).toBe(422);
  });
});

describe("Mark ready", () => {
  it("Kitchen marks ready: the ticket moves to Ready for pickup and the bill's owner is notified", async () => {
    const { bill, tickets } = await approvedMixedRound("5");
    const ticket = tickets.kitchen!;
    const label = `K-${ticket.number}`;

    const { heard, stop } = listen(["kitchen", "floor", userTopic(waiter.id)]);
    const response = await ready(ticket.id, kitchen.cookie);
    stop();
    expect(response.status).toBe(200);
    const view = await dataOf<TicketView>(response);
    expect(view).toMatchObject({ id: ticket.id, label, status: "ready" });
    expect(view.readyAt).not.toBeNull();

    const queue = await queueOf("kitchen", kitchen.cookie);
    expect(queue.queued.map((t) => t.id)).not.toContain(ticket.id);
    expect(queue.ready.map((t) => t.id)).toContain(ticket.id);

    const notes = await db.notification.findMany({
      where: { recipientId: waiter.id, kind: "ticket_ready" },
      select: { id: true, title: true, href: true, entityId: true },
    });
    const [written] = await data<NotificationView[]>(
      await get("/api/v1/notifications", waiter.cookie),
    );
    expect(notes).toEqual([
      {
        id: expect.any(String),
        title: `Table 5: ${label} is ready for pickup`,
        href: `/floor/bills/${bill.id}`,
        entityId: ticket.id,
      },
    ]);
    expect(heard).toEqual(
      expect.arrayContaining([
        ["kitchen", { type: "ticket.changed", id: ticket.id }],
        ["floor", { type: "ticket.changed", id: ticket.id }],
        [userTopic(waiter.id), { type: "ticket.changed", id: ticket.id }],
        [
          userTopic(waiter.id),
          { type: "notification.changed", id: notes[0]!.id, notification: written },
        ],
      ]),
    );
    expect(heard).toHaveLength(4);

    const again = await ready(ticket.id, kitchen.cookie);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).message).toBe("This ticket was already handled");
  });

  it("a bartender cannot mark a kitchen ticket ready, nor a waiter any", async () => {
    const { tickets } = await approvedMixedRound("R2");
    const response = await ready(tickets.kitchen!.id, bartender.cookie);
    expect(response.status).toBe(403);
    expect((await ready(tickets.bar!.id, waiter.cookie)).status).toBe(403);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: tickets.kitchen!.id } })).status).toBe(
      "queued",
    );
    // The bartender may mark the bar one.
    expect((await ready(tickets.bar!.id, bartender.cookie)).status).toBe(200);
  });

  it("a repeated ready with the same Idempotency-Key replays the first answer", async () => {
    const { tickets } = await approvedMixedRound("R3");
    const id = tickets.bar!.id;
    const first = await ready(id, bartender.cookie, `ready-${id}`);
    const again = await ready(id, bartender.cookie, `ready-${id}`);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
  });

  it("tells no one when the owner marks their own ticket ready", async () => {
    const tab = await openTab("Own", bartender.cookie);
    const roundId = await sendRound(tab.id, [[beer.serveId, 1]], bartender.cookie);
    await approve(roundId, cashier.cookie);
    const { bar } = await ticketsOf(roundId);
    expect((await ready(bar!.id, bartender.cookie)).status).toBe(200);
    expect(await db.notification.count({ where: { recipientId: bartender.id } })).toBe(0);
  });
});

describe("Bar counter serve", () => {
  it("Drink handed over at the counter: served without a separate ready step", async () => {
    const tab = await openTab("Yonas", bartender.cookie);
    const roundId = await sendRound(tab.id, [[beer.serveId, 2]], bartender.cookie);
    await approve(roundId, cashier.cookie);
    const { bar } = await ticketsOf(roundId);

    const { heard, stop } = listen(["bar", "floor", "cashier"]);
    const response = await counterServe(bar!.id, bartender.cookie);
    stop();
    expect(response.status).toBe(200);
    const served = await dataOf<TicketView>(response);
    expect(served).toMatchObject({ status: "served" });
    expect(served.readyAt).toBe(served.servedAt);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: bar!.id } })).servedById).toBe(
      bartender.id,
    );
    // Its only ticket is served, so the round is too.
    const round = await db.round.findUniqueOrThrow({ where: { id: roundId } });
    expect(round.status).toBe("served");
    expect(heard).toEqual(
      expect.arrayContaining([
        ["bar", { type: "ticket.changed", id: bar!.id }],
        ["floor", { type: "ticket.changed", id: bar!.id }],
        ["cashier", { type: "round.changed", id: roundId }],
        ["floor", { type: "round.changed", id: roundId }],
      ]),
    );
    expect((await queueOf("bar", bartender.cookie)).served.map((t) => t.id)).toContain(bar!.id);
  });

  it("is refused on a waiter's bill, and to kitchen staff", async () => {
    const { tickets } = await approvedMixedRound("C1");
    const response = await counterServe(tickets.bar!.id, bartender.cookie);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).message).toBe(
      "Serve at the counter is only for a bar ticket on your own tab",
    );
    expect((await counterServe(tickets.kitchen!.id, kitchen.cookie)).status).toBe(403);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: tickets.bar!.id } })).status).toBe(
      "queued",
    );
  });
});

describe("Next business day", () => {
  it("restarts the numbers: the next day's first tickets are B-1 and K-1 again", async () => {
    // Day close is `add-bill-payment`'s, so the day is closed straight in the database.
    await db.businessDay.updateMany({
      where: { status: "open" },
      data: {
        status: "closed",
        closedAt: new Date(),
        closedById: cashier.id,
        expectedCash: 0,
        countedCash: 0,
        cashDifference: 0,
      },
    });
    await openDay(cashier.cookie);
    const { roundId } = await approvedMixedRound("D2");
    expect(await labelsOf(roundId)).toEqual(["B-1", "K-1"]);

    // Yesterday's tickets keep their numbers.
    const yesterday = await db.ticket.count({ where: { station: "bar", number: 1 } });
    expect(yesterday).toBe(2);
    const view = await dataOf<{ rounds: RoundView[] }>(
      await call(
        "GET",
        `/api/v1/bills/${(await db.round.findUniqueOrThrow({ where: { id: roundId } })).billId}`,
        waiter.cookie,
      ),
    );
    expect(view.rounds[0]!.status).toBe("approved");
  });
});
