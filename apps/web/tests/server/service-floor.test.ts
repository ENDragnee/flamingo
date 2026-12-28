import type { OpenTabSummary, TableBoard, TicketView } from "@waldo/contracts";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { signedInStaff } from "./helpers";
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
import { addSection, addTable, put } from "./venue-helpers";

/**
 * Serving and the floor (FEATURE-0306, tasks 6.1 to 6.3; table-service
 * spec; EPIC-03/D6, D8, D9) through the mounted `/api` route, against a real
 * database, with a fixed clock for the tab's age.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const admin = await signedInStaff("admin", "floor-boss@example.et");
const cashier = await signedInStaff("cashier", "floor-cashier@example.et");
const waiter = await signedInStaff("waiter", "floor-waiter@example.et");
const other = await signedInStaff("waiter", "floor-other@example.et");
const bartender = await signedInStaff("bartender", "floor-bar@example.et");
const kitchen = await signedInStaff("kitchen", "floor-kitchen@example.et");
await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const garden = await addSection("Garden", admin.cookie);
const lounge = await addSection("Lounge", admin.cookie);

const ticketsOf = async (roundId: string) =>
  Object.fromEntries(
    (await db.ticket.findMany({ where: { roundId } })).map((ticket) => [ticket.station, ticket]),
  );
const ready = (id: string, cookie: string) => call("POST", `/api/v1/tickets/${id}/ready`, cookie);
const served = (id: string, cookie = waiter.cookie, key?: string) =>
  call("POST", `/api/v1/tickets/${id}/served`, cookie, undefined, key);
/** A mixed round on a new lounge table, sent and approved. */
async function mixedRound(label: string) {
  const table = await addTable(lounge.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  const roundId = await sendRound(
    bill.id,
    [
      [beer.serveId, 2],
      [tibs.serveId, 1],
    ],
    waiter.cookie,
  );
  await approve(roundId, cashier.cookie);
  const tickets = await ticketsOf(roundId);
  return { table, bill, roundId, bar: tickets.bar, kitchen: tickets.kitchen };
}
const board = async () => dataOf<TableBoard>(await call("GET", "/api/v1/floor", waiter.cookie));
const onBoard = async (tableId: string) =>
  (await board()).sections.flatMap((section) => section.tables).find((t) => t.id === tableId)!;

describe("Mark served", () => {
  it("Round with drinks and food: the bar ticket served while the kitchen one is prepared leaves the round not served", async () => {
    const { roundId, bar, kitchen: food } = await mixedRound("S1");
    expect((await ready(bar!.id, bartender.cookie)).status).toBe(200);

    const first = listen(["bar", "floor", "cashier"]);
    const response = await served(bar!.id);
    first.stop();
    expect(response.status).toBe(200);
    const view = await dataOf<TicketView>(response);
    expect(view.status).toBe("served");
    expect(view.servedAt).not.toBeNull();
    expect((await db.round.findUniqueOrThrow({ where: { id: roundId } })).status).toBe("approved");
    expect(first.heard).toEqual([
      ["bar", { type: "ticket.changed", id: bar!.id }],
      ["floor", { type: "ticket.changed", id: bar!.id }],
    ]);

    expect((await ready(food!.id, kitchen.cookie)).status).toBe(200);
    const last = listen(["kitchen", "floor", "cashier"]);
    expect((await served(food!.id)).status).toBe(200);
    last.stop();
    // Its last ticket is served, so the round is.
    expect((await db.round.findUniqueOrThrow({ where: { id: roundId } })).status).toBe("served");
    expect(last.heard).toEqual(
      expect.arrayContaining([
        ["kitchen", { type: "ticket.changed", id: food!.id }],
        ["floor", { type: "ticket.changed", id: food!.id }],
        ["cashier", { type: "round.changed", id: roundId }],
        ["floor", { type: "round.changed", id: roundId }],
      ]),
    );
    expect(last.heard).toHaveLength(4);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: food!.id } })).servedById).toBe(
      waiter.id,
    );
  });

  it("is the bill owner's only, and only for a ready ticket", async () => {
    const { bar, kitchen: food } = await mixedRound("S2");
    const notReady = await served(bar!.id);
    expect(notReady.status).toBe(409);
    expect((await errorOf(notReady)).message).toBe("This ticket is not ready yet");

    await ready(bar!.id, bartender.cookie);
    const notOwner = await served(bar!.id, other.cookie);
    expect(notOwner.status).toBe(403);
    expect((await errorOf(notOwner)).message).toBe("Only the bill's owner can do this");
    // Kitchen staff hold no service.ticket.serve.
    await ready(food!.id, kitchen.cookie);
    expect((await served(food!.id, kitchen.cookie)).status).toBe(403);

    expect((await served(bar!.id)).status).toBe(200);
    const again = await served(bar!.id);
    expect(again.status).toBe(409);
    expect((await errorOf(again)).code).toBe("record_changed");
  });

  it("a repeated served with the same Idempotency-Key replays the first answer", async () => {
    const { bar } = await mixedRound("S3");
    await ready(bar!.id, bartender.cookie);
    const first = await served(bar!.id, waiter.cookie, `served-${bar!.id}`);
    const again = await served(bar!.id, waiter.cookie, `served-${bar!.id}`);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
  });
});

describe("Table board", () => {
  it("Ready and preparing at one table: the board shows that table as Ready to serve", async () => {
    const { table, bill, bar } = await mixedRound("B1");
    await ready(bar!.id, bartender.cookie);
    expect((await onBoard(table.id)).bill).toEqual({
      id: bill.id,
      owner: { id: waiter.id, name: "floor-waiter" },
      total: 2 * 12_000 + 45_000,
      status: "ready_to_serve",
    });
  });

  it("shows the most urgent status of each table, in D8's order", async () => {
    const table = (label: string) => addTable(garden.id, label, admin.cookie);
    const status = async (tableId: string) => (await onBoard(tableId)).bill?.status ?? null;

    const free = await table("G1");
    expect(await status(free.id)).toBeNull();

    const seated = await table("G2");
    await openBill(seated.id, waiter.cookie);
    expect(await status(seated.id)).toBe("seated");

    const notSent = await table("G3");
    const draftBill = await openBill(notSent.id, waiter.cookie);
    await call("POST", `/api/v1/bills/${draftBill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect(await status(notSent.id)).toBe("not_sent");

    const awaiting = await table("G4");
    const pending = await openBill(awaiting.id, waiter.cookie);
    await sendRound(pending.id, [[beer.serveId, 1]], waiter.cookie);
    expect(await status(awaiting.id)).toBe("awaiting_cashier");
    // Not yet approved, so not in the total.
    expect((await onBoard(awaiting.id)).bill!.total).toBe(0);

    const preparing = await table("G5");
    const cooking = await openBill(preparing.id, waiter.cookie);
    await approve(await sendRound(cooking.id, [[tibs.serveId, 1]], waiter.cookie), cashier.cookie);
    expect(await status(preparing.id)).toBe("preparing");
    // A draft on top does not hide the kitchen's work.
    await call("POST", `/api/v1/bills/${cooking.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    expect(await status(preparing.id)).toBe("preparing");

    const sentBack = await table("G6");
    const rejected = await openBill(sentBack.id, waiter.cookie);
    const roundId = await sendRound(rejected.id, [[beer.serveId, 1]], waiter.cookie);
    await call("POST", `/api/v1/rounds/${roundId}/reject`, cashier.cookie, {
      reason: "wrong_table",
    });
    expect(await status(sentBack.id)).toBe("sent_back");
  });

  it("lists sections in floor order and tables by label, with the waiter and an open call", async () => {
    const t10 = await addTable(garden.id, "G10", admin.cookie);
    await put(
      `/api/v1/venue/tables/${t10.id}/waiter`,
      { waiterId: other.id, version: t10.version },
      admin.cookie,
    );
    const callRow = await db.tableCall.create({ data: { tableId: t10.id } });

    const sections = (await board()).sections;
    expect(sections.map((section) => section.name)).toEqual(["Garden", "Lounge"]);
    const labels = sections[0]!.tables.map((t) => t.label);
    expect(labels.indexOf("G6")).toBeLessThan(labels.indexOf("G10"));
    expect(sections[0]!.tables.find((t) => t.id === t10.id)).toMatchObject({
      waiter: { id: other.id },
      bill: null,
      call: { id: callRow.id },
    });
  });

  it("is for the floor and the cashier, not the kitchen", async () => {
    expect((await call("GET", "/api/v1/floor", cashier.cookie)).status).toBe(200);
    expect((await call("GET", "/api/v1/floor", kitchen.cookie)).status).toBe(403);
  });
});

describe("Open tab age", () => {
  it("Long-running tab: a tab opened 5 hours ago shows as open for 5 hours", async () => {
    const opened = new Date("2026-12-26T15:00:00.000Z");
    vi.spyOn(clock, "now").mockReturnValue(opened);
    const tab = await openTab("Yonas", bartender.cookie);
    await approve(await sendRound(tab.id, [[beer.serveId, 3]], bartender.cookie), cashier.cookie);

    const now = new Date(opened.getTime() + 5 * 60 * 60 * 1000);
    vi.spyOn(clock, "now").mockReturnValue(now);
    const tabs = await dataOf<OpenTabSummary[]>(
      await call("GET", "/api/v1/tabs", bartender.cookie),
    );
    const listed = tabs.find((summary) => summary.id === tab.id)!;
    expect(listed).toEqual({
      id: tab.id,
      tabName: "Yonas",
      owner: { id: bartender.id, name: "floor-bar" },
      total: 36_000,
      openedAt: opened.toISOString(),
    });
    expect((now.getTime() - Date.parse(listed.openedAt)) / 3_600_000).toBe(5);
  });

  it("lists open tabs only, oldest first, and leaves out a tab moved to a table", async () => {
    const first = await openTab("Sara", waiter.cookie);
    const second = await openTab("Dawit", waiter.cookie);
    const table = await addTable(lounge.id, "T1", admin.cookie);
    const moved = await openTab("Moved", waiter.cookie);
    await call("POST", `/api/v1/tabs/${moved.id}/move`, waiter.cookie, { tableId: table.id });

    const ids = (
      await dataOf<OpenTabSummary[]>(await call("GET", "/api/v1/tabs", waiter.cookie))
    ).map((tab) => tab.id);
    expect(ids.indexOf(first.id)).toBeLessThan(ids.indexOf(second.id));
    expect(ids).not.toContain(moved.id);
    expect((await call("GET", "/api/v1/tabs", kitchen.cookie)).status).toBe(403);
  });
});
