import type { ApprovalQueueEntry, BillView, RoundView } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { signedInStaff } from "./helpers";
import { approve, call, dataOf, menuItem, openBill, openDay, sendRound } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Each round's tickets on the bill (FEATURE-0306, task 6.9; table-service
 * spec "Mark served"; EPIC-03/D5, D8, D10) through the mounted `/api`
 * route, against a real database: the bill screen shows which tickets are
 * ready, by their number, for "Mark served".
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "round-tickets-boss@example.et");
const cashier = await signedInStaff("cashier", "round-tickets-cashier@example.et");
const waiter = await signedInStaff("waiter", "round-tickets-waiter@example.et");
const bartender = await signedInStaff("bartender", "round-tickets-bar@example.et");
const kitchen = await signedInStaff("kitchen", "round-tickets-kitchen@example.et");
await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const terrace = await addSection("Terrace", admin.cookie);

const readBill = async (id: string) =>
  dataOf<BillView>(await call("GET", `/api/v1/bills/${id}`, waiter.cookie));
const roundOf = async (billId: string, roundId: string) =>
  (await readBill(billId)).rounds.find((round) => round.id === roundId)!;
const ready = (id: string, cookie: string) => call("POST", `/api/v1/tickets/${id}/ready`, cookie);
const served = (id: string) => call("POST", `/api/v1/tickets/${id}/served`, waiter.cookie);

/** A new terrace table's bill with a mixed round sent to the cashier. */
async function sentMixedRound(label: string) {
  const table = await addTable(terrace.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  const roundId = await sendRound(
    bill.id,
    [
      [tibs.serveId, 1],
      [beer.serveId, 2],
    ],
    waiter.cookie,
  );
  return { bill, roundId };
}

/** A sent mixed round, approved; its round as the bill shows it, bar ticket first. */
async function approvedMixedRound(label: string) {
  const { bill, roundId } = await sentMixedRound(label);
  await approve(roundId, cashier.cookie);
  const round = await roundOf(bill.id, roundId);
  const [bar, food] = round.tickets;
  return { bill, roundId, round, bar: bar!, food: food! };
}

describe("Round tickets on the bill", () => {
  it("a draft, pending or rejected round has no tickets", async () => {
    const table = await addTable(terrace.id, "T1", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    const draft = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    const drafted = (await dataOf<BillView>(draft)).rounds[0]!;
    expect(drafted).toMatchObject({ status: "draft", tickets: [] });

    const sent = await call("POST", `/api/v1/rounds/${drafted.id}/send`, waiter.cookie);
    expect((await dataOf<BillView>(sent)).rounds[0]).toMatchObject({
      status: "pending",
      tickets: [],
    });
    const queue = await dataOf<ApprovalQueueEntry[]>(
      await call("GET", "/api/v1/approvals", cashier.cookie),
    );
    expect(queue.find((entry) => entry.round.id === drafted.id)?.round.tickets).toEqual([]);

    const rejected = await call("POST", `/api/v1/rounds/${drafted.id}/reject`, cashier.cookie, {
      reason: "wrong_table",
    });
    expect(rejected.status).toBe(200);
    expect(await dataOf<RoundView>(rejected)).toMatchObject({ status: "rejected", tickets: [] });
    expect(await roundOf(bill.id, drafted.id)).toMatchObject({ status: "rejected", tickets: [] });
  });

  it("an approved round with drinks and food has one bar and one kitchen ticket, both queued", async () => {
    const { bill, roundId } = await sentMixedRound("T2");
    const approved = await dataOf<RoundView>(await approve(roundId, cashier.cookie));
    const stored = await db.ticket.findMany({ where: { roundId } });
    const number = (station: string) => stored.find((t) => t.station === station)!.number;

    const expected = [
      {
        station: "bar",
        label: `B-${number("bar")}`,
        status: "queued",
        readyAt: null,
        servedAt: null,
      },
      {
        station: "kitchen",
        label: `K-${number("kitchen")}`,
        status: "queued",
        readyAt: null,
        servedAt: null,
      },
    ];
    // Bar comes first although the kitchen line was added first.
    expect(approved.tickets).toMatchObject(expected);
    const round = await roundOf(bill.id, roundId);
    expect(round.tickets).toEqual(approved.tickets);
    // Every line is on one of the round's tickets.
    const ids = round.tickets.map((ticket) => ticket.id);
    expect(round.items.every((item) => ids.includes(item.ticketId!))).toBe(true);
    expect(round.items.find((item) => item.station === "bar")!.ticketId).toBe(ids[0]);
  });

  it("shows a ticket the kitchen marked ready, with readyAt, while the bar ticket is still queued", async () => {
    const { bill, roundId, bar, food } = await approvedMixedRound("T3");
    expect((await ready(food.id, kitchen.cookie)).status).toBe(200);

    const round = await roundOf(bill.id, roundId);
    expect(round.tickets[1]).toMatchObject({ id: food.id, status: "ready", servedAt: null });
    expect(round.tickets[1]!.readyAt).not.toBeNull();
    expect(round.tickets[0]).toMatchObject({ id: bar.id, status: "queued", readyAt: null });
  });

  it("Round with drinks and food: the bar ticket served and the kitchen one queued, then both served", async () => {
    const { bill, roundId, bar, food } = await approvedMixedRound("T4");
    expect((await ready(bar.id, bartender.cookie)).status).toBe(200);
    expect((await served(bar.id)).status).toBe(200);

    const partly = await roundOf(bill.id, roundId);
    expect(partly.status).toBe("approved");
    expect(partly.tickets.map(({ id, status }) => ({ id, status }))).toEqual([
      { id: bar.id, status: "served" },
      { id: food.id, status: "queued" },
    ]);
    expect(partly.tickets[0]!.servedAt).not.toBeNull();

    expect((await ready(food.id, kitchen.cookie)).status).toBe(200);
    expect((await served(food.id)).status).toBe(200);
    const done = await roundOf(bill.id, roundId);
    expect(done.status).toBe("served");
    expect(done.tickets.map((ticket) => ticket.status)).toEqual(["served", "served"]);
  });
});
