import type { BillView, ServingsLeft } from "@waldo/contracts";
import { markReady, NO_HOOKS } from "@waldo/core/service";
import { countNeeded, useForTicket } from "@waldo/core/stock";
import { withTx } from "@waldo/db";
import { addDays, localDate, localDateOf } from "@waldo/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { guard } from "@/server/auth";
import { contextFor } from "@/server/context";
import { core } from "@/server/core";
import { db } from "@/server/db";
import { venueFlag } from "@/server/feature-flags";
import { putFlag, signedInStaff } from "./helpers";
import { addisInstant, TIME_ZONE } from "./lounge-booking-helpers";
import { addCategory, addItem } from "./menu-helpers";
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
import { addSection, addTable } from "./venue-helpers";

/**
 * Stock used by tickets and servings left (FEATURE-0904; EPIC-09/D2 to D5,
 * D7, D11, D17, D20; stock-usage spec), through the API and `core`, whose
 * hooks are stock's own, against a real database. Recipes are written as
 * rows here, since the recipe routes are another lane's (FEATURE-0903).
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-usage-boss@example.et");
const cashier = await signedInStaff("cashier", "stock-usage-cashier@example.et");
const waiter = await signedInStaff("waiter", "stock-usage-waiter@example.et");
const bartender = await signedInStaff("bartender", "stock-usage-bar@example.et");
const barman = await signedInStaff("bartender", "stock-usage-bar2@example.et");
const kitchen = await signedInStaff("kitchen", "stock-usage-kitchen@example.et");
const day = await openDay(cashier.cookie);
const section = await addSection("Usage terrace", admin.cookie);
const ctxOf = async (headers: Headers) => contextFor(await guard.requirePrincipal(headers));

/** Switches the venue's tracking (the `stock` flag's default) on or off. */
async function track(on: boolean) {
  const flag = await db.featureFlag.findUnique({ where: { key: "stock" } });
  const saved = await putFlag(
    "stock",
    { defaultValue: on, version: flag?.version ?? null },
    admin.cookie,
  );
  expect(saved.status).toBe(200);
  expect(await venueFlag("stock")).toBe(on);
}
beforeAll(() => track(true));

let made = 0;
const unique = () => (made += 1);

async function stockItem(
  name: string,
  fields: {
    onHand?: number;
    lossBp?: number;
    station?: "bar" | "kitchen";
    unit?: "ml" | "g" | "piece";
  } = {},
) {
  return db.stockItem.create({
    data: {
      name: `${name} ${unique()}`,
      station: fields.station ?? "bar",
      unit: fields.unit ?? "ml",
      onHand: fields.onHand ?? 0,
      lossBp: fields.lossBp ?? 0,
    },
  });
}

/** Sets a serve's recipe as rows (FEATURE-0903 owns the route). */
async function recipe(serveId: string, components: [stockItemId: string, quantity: number][]) {
  await db.serveComponent.createMany({
    data: components.map(([stockItemId, quantity]) => ({ serveId, stockItemId, quantity })),
  });
}

/** A bar item with a Single and a Double serve. */
async function singleAndDouble(name: string) {
  const category = await addCategory(admin.cookie, `${name} category ${unique()}`);
  const item = await addItem(admin.cookie, {
    categoryId: category.id,
    name: `${name} ${unique()}`,
    station: "bar",
    serves: [
      { name: "Single", price: 25_000 },
      { name: "Double", price: 48_000 },
    ],
  });
  const [single, double] = item.serves;
  return { item, single: single!.id, double: double!.id };
}

const table = async () =>
  openBill((await addTable(section.id, `U${unique()}`, admin.cookie)).id, waiter.cookie);

/** A ticket of `lines`, sent and approved, queued at its station. */
async function queuedTicket(
  lines: [string, number][],
  { on = "table", station = "bar" }: { on?: "table" | "tab"; station?: "bar" | "kitchen" } = {},
) {
  const bill =
    on === "table" ? await table() : await openTab(`Usage tab ${unique()}`, bartender.cookie);
  const roundId = await sendRound(
    bill.id,
    lines,
    on === "table" ? waiter.cookie : bartender.cookie,
  );
  await approve(roundId, cashier.cookie);
  const ticket = await db.ticket.findFirstOrThrow({ where: { roundId, station } });
  return { ...ticket, billId: bill.id };
}

const ready = (id: string, cookie = bartender.cookie) =>
  call("POST", `/api/v1/tickets/${id}/ready`, cookie);
const onHandOf = async (id: string) =>
  (await db.stockItem.findUniqueOrThrow({ where: { id } })).onHand;
const consumed = (ticketId: string) =>
  db.stockMovement.findMany({
    where: { ticketId, kind: "consume" },
    orderBy: { stockItemId: "asc" },
  });
const servingsLeft = async (cookie = waiter.cookie) => {
  const response = await call("GET", "/api/v1/stock/servings-left", cookie);
  expect(response.status).toBe(200);
  return { response, body: await dataOf<ServingsLeft>(response) };
};
const leftOf = (body: ServingsLeft, serveId: string) =>
  body.serves.find((serve) => serve.serveId === serveId)?.left;

describe("tickets use stock (4.1)", () => {
  it("Pint of draft with line loss: one pint at 12% takes 560 ml, as one consume row on the ticket's day", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 30_000, lossBp: 1200 });
    const pint = await menuItem(admin.cookie, `Habesha pint ${unique()}`, "bar", 9_000);
    await recipe(pint.serveId, [[keg.id, 500]]);
    const ticket = await queuedTicket([[pint.serveId, 1]]);

    const response = await ready(ticket.id);
    expect(response.status).toBe(200);
    expect(await onHandOf(keg.id)).toBe(29_440);
    expect(await consumed(ticket.id)).toEqual([
      expect.objectContaining({
        stockItemId: keg.id,
        kind: "consume",
        quantity: -560,
        ticketId: ticket.id,
        actorId: bartender.id,
        businessDayId: day.id,
        reason: null,
      }),
    ]);
  });

  it("Mixed kitchen ticket: two Firfir take 4 injera, 20 g berbere and 40 g niter kibbeh", async () => {
    const injera = await stockItem("Injera", { station: "kitchen", unit: "piece", onHand: 50 });
    const berbere = await stockItem("Berbere", { station: "kitchen", unit: "g", onHand: 1_000 });
    const kibbeh = await stockItem("Niter kibbeh", {
      station: "kitchen",
      unit: "g",
      onHand: 1_000,
    });
    const firfir = await menuItem(admin.cookie, `Firfir ${unique()}`, "kitchen", 18_000);
    await recipe(firfir.serveId, [
      [injera.id, 2],
      [berbere.id, 10],
      [kibbeh.id, 20],
    ]);
    const ticket = await queuedTicket([[firfir.serveId, 2]], { station: "kitchen" });

    expect((await ready(ticket.id, kitchen.cookie)).status).toBe(200);
    expect(await onHandOf(injera.id)).toBe(46);
    expect(await onHandOf(berbere.id)).toBe(980);
    expect(await onHandOf(kibbeh.id)).toBe(960);
    const rows = await consumed(ticket.id);
    expect(rows).toHaveLength(3);
    expect(Object.fromEntries(rows.map((row) => [row.stockItemId, row.quantity]))).toEqual({
      [injera.id]: -4,
      [berbere.id]: -20,
      [kibbeh.id]: -40,
    });
  });

  it("sums the lines of one ticket that use the same stock item into one row, each line rounded on its own", async () => {
    const gin = await stockItem("Gordon's", { onHand: 1_000, lossBp: 500 });
    const { single, double } = await singleAndDouble("Gin");
    await recipe(single, [[gin.id, 25]]);
    await recipe(double, [[gin.id, 50]]);
    const ticket = await queuedTicket([
      [single, 1],
      [double, 1],
    ]);
    expect((await ready(ticket.id)).status).toBe(200);
    // ceil(25 × 1.05) = 27 and ceil(50 × 1.05) = 53.
    expect((await consumed(ticket.id)).map((row) => row.quantity)).toEqual([-80]);
    expect(await onHandOf(gin.id)).toBe(920);
  });

  it("Untracked serve: a serve with no recipe uses nothing, beside one that does", async () => {
    const rum = await stockItem("Havana", { onHand: 700 });
    const tracked = await menuItem(admin.cookie, `Rum ${unique()}`, "bar", 20_000);
    const untracked = await menuItem(admin.cookie, `Lemonade ${unique()}`, "bar", 8_000);
    await recipe(tracked.serveId, [[rum.id, 40]]);

    const alone = await queuedTicket([[untracked.serveId, 3]]);
    const before = await db.stockMovement.count();
    expect((await ready(alone.id)).status).toBe(200);
    expect(await db.stockMovement.count()).toBe(before);

    const both = await queuedTicket([
      [untracked.serveId, 1],
      [tracked.serveId, 1],
    ]);
    expect((await ready(both.id)).status).toBe(200);
    expect((await consumed(both.id)).map((row) => [row.stockItemId, row.quantity])).toEqual([
      [rum.id, -40],
    ]);
  });

  it("Bottle not entered as received: a single with 20 ml on hand is ready, and on hand shows −20 ml and Count needed", async () => {
    const spirit = await stockItem("Jameson", { onHand: 700 });
    const single = await menuItem(admin.cookie, `Jameson single ${unique()}`, "bar", 22_000);
    await recipe(single.serveId, [[spirit.id, 40]]);
    const ticket = await queuedTicket([[single.serveId, 1]]);
    // The record says 20 ml by the time it is poured: the new bottle was never entered.
    await db.stockItem.update({ where: { id: spirit.id }, data: { onHand: 20 } });

    expect((await ready(ticket.id)).status).toBe(200);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe("ready");
    expect(await onHandOf(spirit.id)).toBe(-20);
    expect(countNeeded(await onHandOf(spirit.id))).toBe(true);
  });

  it("Venue opens without stock: with tracking off the ticket is ready and no stock entry is recorded", async () => {
    const vodka = await stockItem("Smirnoff", { onHand: 700 });
    const shot = await menuItem(admin.cookie, `Vodka shot ${unique()}`, "bar", 15_000);
    await recipe(shot.serveId, [[vodka.id, 40]]);
    const ticket = await queuedTicket([[shot.serveId, 2]]);

    await track(false);
    try {
      const before = await db.stockMovement.count();
      expect((await ready(ticket.id)).status).toBe(200);
      expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe(
        "ready",
      );
      expect(await db.stockMovement.count()).toBe(before);
      expect(await onHandOf(vodka.id)).toBe(700);
      // Servings left answers nothing, for every role.
      for (const person of [waiter, cashier, bartender, admin]) {
        expect((await servingsLeft(person.cookie)).body).toEqual({ tracking: false, serves: [] });
      }
    } finally {
      await track(true);
    }
  });

  // Just after midnight the venue's date is a day ahead of the UTC one.
  it.each(["00:30", "12:00"])(
    "dates a pour after midnight by the day still open (at %s, venue time)",
    async (time) => {
      const opened = await db.businessDay.findUniqueOrThrow({ where: { id: day.id } });
      const today = localDate(day.businessDate);
      vi.useFakeTimers({ toFake: ["Date"], now: new Date(addisInstant(today, time)) });
      try {
        await db.businessDay.update({
          where: { id: day.id },
          data: {
            businessDate: new Date(addDays(today, -1)),
            openedAt: new Date(Date.now() - 7 * 60 * 60 * 1000),
          },
        });
        const tej = await stockItem("Tej", { onHand: 5_000 });
        const glass = await menuItem(admin.cookie, `Tej glass ${unique()}`, "bar", 6_000);
        await recipe(glass.serveId, [[tej.id, 250]]);
        const ticket = await queuedTicket([[glass.serveId, 1]]);
        expect((await ready(ticket.id)).status).toBe(200);
        const [row] = await consumed(ticket.id);
        expect(row).toMatchObject({ businessDayId: day.id, quantity: -250 });
        // Written now, on the date after the day's own.
        expect(localDateOf(row!.at, TIME_ZONE)).toBe(today);
      } finally {
        vi.useRealTimers();
        await db.businessDay.update({
          where: { id: day.id },
          data: { businessDate: opened.businessDate, openedAt: opened.openedAt },
        });
      }
    },
  );
});

describe("stock used once per ticket (4.2)", () => {
  async function whiskyTicket(onHand: number, lines: number, on: "table" | "tab" = "table") {
    const whisky = await stockItem("Johnnie Walker Black", { onHand });
    const single = await menuItem(admin.cookie, `JW single ${unique()}`, "bar", 30_000);
    await recipe(single.serveId, [[whisky.id, 40]]);
    const ticket = await queuedTicket([[single.serveId, lines]], { on });
    return { whisky, single, ticket };
  }

  it("Ready then served: stock is lowered only when it was marked ready", async () => {
    const { whisky, ticket } = await whiskyTicket(700, 1);
    expect((await ready(ticket.id)).status).toBe(200);
    expect(await onHandOf(whisky.id)).toBe(660);

    const served = await call("POST", `/api/v1/tickets/${ticket.id}/served`, waiter.cookie);
    expect(served.status).toBe(200);
    expect(await onHandOf(whisky.id)).toBe(660);
    expect(await consumed(ticket.id)).toHaveLength(1);
  });

  it("a ticket readied twice is already handled, and its stock is used once", async () => {
    const { whisky, ticket } = await whiskyTicket(700, 2);
    expect((await ready(ticket.id)).status).toBe(200);
    const again = await ready(ticket.id);
    expect(again.status).toBe(409);
    expect(await errorOf(again)).toMatchObject({
      code: "record_changed",
      message: "This ticket was already handled",
    });
    expect(await onHandOf(whisky.id)).toBe(620);
    expect(await consumed(ticket.id)).toHaveLength(1);
  });

  it("Two devices mark the same ticket ready: one succeeds, one is told it was handled, stock is lowered once", async () => {
    const { whisky, ticket } = await whiskyTicket(700, 1);
    const answers = await Promise.all([
      ready(ticket.id, bartender.cookie),
      ready(ticket.id, barman.cookie),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409]);
    const refused = answers.find((answer) => answer.status === 409)!;
    expect(await errorOf(refused)).toMatchObject({
      code: "record_changed",
      message: "This ticket was already handled",
    });
    expect(await consumed(ticket.id)).toHaveLength(1);
    expect(await onHandOf(whisky.id)).toBe(660);
  });

  it("refuses a second use of one ticket in the database: consume once per ticket and stock item", async () => {
    const { ticket } = await whiskyTicket(700, 1);
    expect((await ready(ticket.id)).status).toBe(200);
    const ctx = { ...(await ctxOf(bartender.headers)), stockTracking: async () => true };
    const lines = (await db.roundItem.findMany({ where: { ticketId: ticket.id } })).map((line) => ({
      serveId: line.serveId,
      quantity: line.quantity,
    }));
    await expect(
      withTx(db, (tx) =>
        useForTicket(ctx, tx, {
          id: ticket.id,
          station: "bar",
          businessDayId: day.id,
          lines,
        }),
      ),
    ).rejects.toThrow();
    expect(await consumed(ticket.id)).toHaveLength(1);
  });

  it("Counter serve: two singles served at the counter in one step take 80 ml once", async () => {
    const { whisky, ticket } = await whiskyTicket(700, 2, "tab");
    const served = await call(
      "POST",
      `/api/v1/tickets/${ticket.id}/counter-serve`,
      bartender.cookie,
    );
    expect(served.status).toBe(200);
    expect(await onHandOf(whisky.id)).toBe(620);
    expect((await consumed(ticket.id)).map((row) => row.quantity)).toEqual([-80]);

    // From ready, the counter serve uses nothing more.
    const other = await whiskyTicket(700, 1, "tab");
    expect((await ready(other.ticket.id)).status).toBe(200);
    const handed = await call(
      "POST",
      `/api/v1/tickets/${other.ticket.id}/counter-serve`,
      bartender.cookie,
    );
    expect(handed.status).toBe(200);
    expect(await onHandOf(other.whisky.id)).toBe(660);
    expect(await consumed(other.ticket.id)).toHaveLength(1);
  });

  it("Bill voided after the drink was ready: the ticket is cancelled and the stock it used stays used", async () => {
    const campari = await stockItem("Campari", { onHand: 1_000 });
    const negroni = await menuItem(admin.cookie, `Negroni ${unique()}`, "bar", 35_000);
    await recipe(negroni.serveId, [[campari.id, 30]]);
    const ticket = await queuedTicket([[negroni.serveId, 1]]);
    expect((await ready(ticket.id)).status).toBe(200);
    expect(await onHandOf(campari.id)).toBe(970);

    const voided = await call("POST", `/api/v1/bills/${ticket.billId}/void`, admin.cookie, {
      reason: "Wrong table opened",
    });
    expect(voided.status).toBe(200);
    expect((await db.ticket.findUniqueOrThrow({ where: { id: ticket.id } })).status).toBe(
      "cancelled",
    );
    expect(await onHandOf(campari.id)).toBe(970);
    expect(await consumed(ticket.id)).toHaveLength(1);
    expect(await db.stockMovement.count({ where: { ticketId: ticket.id, kind: "reverse" } })).toBe(
      0,
    );
  });

  it("two tickets taking the last of a bottle at once both land, below zero, and sell the item out once", async () => {
    const aperol = await stockItem("Aperol", { onHand: 60 });
    const spritz = await menuItem(admin.cookie, `Spritz ${unique()}`, "bar", 28_000);
    await recipe(spritz.serveId, [[aperol.id, 40]]);
    const first = await queuedTicket([[spritz.serveId, 1]]);
    const second = await queuedTicket([[spritz.serveId, 1]]);

    const answers = await Promise.all([
      ready(first.id, bartender.cookie),
      ready(second.id, barman.cookie),
    ]);
    expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
    expect(await onHandOf(aperol.id)).toBe(-20);
    const sum = await db.stockMovement.aggregate({
      where: { stockItemId: aperol.id },
      _sum: { quantity: true },
    });
    expect(sum._sum.quantity).toBe(-80);
    expect(await consumed(first.id)).toHaveLength(1);
    expect(await consumed(second.id)).toHaveLength(1);

    const item = await db.menuItem.findUniqueOrThrow({ where: { id: spritz.id } });
    expect(item.soldOutReason).toBe("out_of_stock");
    expect(
      await db.auditEntry.count({ where: { action: "menu.sold-out", entityId: spritz.id } }),
    ).toBe(1);
  });
});

describe("servings left at the draft and the send (4.3)", () => {
  it("Serve with none left: adding it from an old screen is refused with none_left", async () => {
    const whisky = await stockItem("Black Label", { onHand: 60 });
    const { item, single, double } = await singleAndDouble("Black Label");
    await recipe(single, [[whisky.id, 40]]);
    await recipe(double, [[whisky.id, 80]]);
    const bill = await table();

    const refused = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: double,
      quantity: 1,
    });
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toEqual({
      code: "conflict",
      message: `${item.name}, Double: none left in stock`,
      details: { reason: "none_left" },
    });

    const single1 = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: single,
      quantity: 1,
    });
    expect(single1.status).toBe(200);
  });

  it("adds 3 doubles with 2 left: stock never blocks beyond zero", async () => {
    const whisky = await stockItem("Glenfiddich", { onHand: 200 });
    const { double } = await singleAndDouble("Glenfiddich");
    await recipe(double, [[whisky.id, 80]]);
    const bill = await table();
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: double,
      quantity: 3,
    });
    expect(added.status).toBe(200);
    const sent = await call(
      "POST",
      `/api/v1/rounds/${(await dataOf<BillView>(added)).rounds.find((r) => r.status === "draft")!.id}/send`,
      waiter.cookie,
    );
    expect(sent.status).toBe(200);
  });

  it("None left at send: the last double's worth is poured before the round is sent, so the send is refused", async () => {
    const whisky = await stockItem("Chivas", { onHand: 100 });
    const { item, single, double } = await singleAndDouble("Chivas");
    await recipe(single, [[whisky.id, 40]]);
    await recipe(double, [[whisky.id, 80]]);
    const bill = await table();
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: double,
      quantity: 1,
    });
    expect(added.status).toBe(200);
    const draft = (await dataOf<BillView>(added)).rounds.find((round) => round.status === "draft")!;

    // The bartender pours a single elsewhere: 60 ml left, one single and no double.
    const pour = await queuedTicket([[single, 1]]);
    expect((await ready(pour.id)).status).toBe(200);
    expect(leftOf((await servingsLeft()).body, double)).toBe(0);
    expect(leftOf((await servingsLeft()).body, single)).toBe(1);

    const sent = await call("POST", `/api/v1/rounds/${draft.id}/send`, waiter.cookie);
    expect(sent.status).toBe(409);
    expect(await errorOf(sent)).toMatchObject({
      code: "conflict",
      message: `Not available any more: ${item.name}. Remove them and send again`,
      details: { reason: "unavailable" },
    });
    expect((await db.round.findUniqueOrThrow({ where: { id: draft.id } })).status).toBe("draft");
  });

  it("refuses nothing with tracking off", async () => {
    const whisky = await stockItem("Dewar's", { onHand: 0 });
    const { single } = await singleAndDouble("Dewar's");
    await recipe(single, [[whisky.id, 40]]);
    await track(false);
    try {
      const bill = await table();
      const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
        serveId: single,
        quantity: 1,
      });
      expect(added.status).toBe(200);
      const draft = (await dataOf<BillView>(added)).rounds.find((r) => r.status === "draft")!;
      expect((await call("POST", `/api/v1/rounds/${draft.id}/send`, waiter.cookie)).status).toBe(
        200,
      );
    } finally {
      await track(true);
    }
  });
});

describe("GET /stock/servings-left (4.4)", () => {
  it("Last singles in the bottle: 200 ml is 5 singles and 2 doubles, read by a waiter, uncached", async () => {
    const whisky = await stockItem("JW Black", { onHand: 200 });
    const { single, double } = await singleAndDouble("JW Black");
    await recipe(single, [[whisky.id, 40]]);
    await recipe(double, [[whisky.id, 80]]);

    const { response, body } = await servingsLeft(waiter.cookie);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.tracking).toBe(true);
    expect(leftOf(body, single)).toBe(5);
    expect(leftOf(body, double)).toBe(2);
    // The cashier reads it too.
    expect(leftOf((await servingsLeft(cashier.cookie)).body, double)).toBe(2);
  });

  it("leaves out untracked serves, hidden items and retired serves, and counts below zero as none", async () => {
    const rum = await stockItem("Bacardi", { onHand: -30 });
    const { single, double } = await singleAndDouble("Bacardi");
    await recipe(single, [[rum.id, 40]]);
    const hidden = await singleAndDouble("Hidden rum");
    await recipe(hidden.single, [[rum.id, 40]]);
    await db.menuItem.update({ where: { id: hidden.item.id }, data: { hiddenAt: new Date() } });
    const retired = await singleAndDouble("Retired rum");
    await recipe(retired.single, [[rum.id, 40]]);
    await recipe(retired.double, [[rum.id, 80]]);
    await db.menuServe.update({ where: { id: retired.double }, data: { retiredAt: new Date() } });

    const { body } = await servingsLeft();
    expect(leftOf(body, single)).toBe(0);
    expect(leftOf(body, double)).toBeUndefined();
    expect(leftOf(body, hidden.single)).toBeUndefined();
    expect(leftOf(body, retired.single)).toBe(0);
    expect(leftOf(body, retired.double)).toBeUndefined();
  });

  it("is refused to the signed out", async () => {
    const out = await call("GET", "/api/v1/stock/servings-left", "");
    expect(out.status).toBe(401);
  });

  it("Last pour empties the bottle: the item goes sold out for stock, is audited, and menu.changed is heard", async () => {
    const campari = await stockItem("Campari", { onHand: 50 });
    const negroni = await menuItem(admin.cookie, `Negroni ${unique()}`, "bar", 35_000);
    await recipe(negroni.serveId, [[campari.id, 30]]);
    const ticket = await queuedTicket([[negroni.serveId, 1]]);

    const { heard, stop } = listen(["floor", "cashier", "bar", "kitchen"]);
    expect((await ready(ticket.id)).status).toBe(200);
    stop();

    expect(await onHandOf(campari.id)).toBe(20);
    expect((await db.menuItem.findUniqueOrThrow({ where: { id: negroni.id } })).soldOutReason).toBe(
      "out_of_stock",
    );
    const entry = await db.auditEntry.findFirstOrThrow({
      where: { action: "menu.sold-out", entityId: negroni.id },
    });
    expect(entry).toMatchObject({
      actorId: null,
      actorLabel: "Stock",
      reason: `Stock ran out: ${campari.name}`,
    });
    const menuChanged = heard.filter(([, event]) => event.type === "menu.changed");
    expect(menuChanged.map(([topic]) => topic).sort()).toEqual(
      ["bar", "cashier", "floor", "kitchen"].sort(),
    );
    // Waiters see it as sold out: adding it is refused.
    const bill = await table();
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: negroni.serveId,
      quantity: 1,
    });
    expect(added.status).toBe(409);
    expect((await errorOf(added)).message).toBe(`${negroni.name} is sold out`);
  });

  it("Servings left update live: stock.changed on floor and cashier only when servings left changed", async () => {
    const gin = await stockItem("Tanqueray", { onHand: 200 });
    const tonic = await menuItem(admin.cookie, `G&T ${unique()}`, "bar", 25_000);
    await recipe(tonic.serveId, [[gin.id, 40]]);
    const stockHeard = (heard: ReturnType<typeof listen>["heard"]) =>
      heard
        .filter(([, event]) => event.type === "stock.changed")
        .map(([topic, event]) => [topic, (event as { id: string }).id]);

    const first = await queuedTicket([[tonic.serveId, 1]]);
    const second = await queuedTicket([[tonic.serveId, 1]]);
    const live = listen(["floor", "cashier", "bar", "kitchen"]);
    expect((await ready(first.id)).status).toBe(200);
    live.stop();
    expect(stockHeard(live.heard).sort()).toEqual(
      [
        ["bar", gin.id],
        ["cashier", gin.id],
        ["floor", gin.id],
      ].sort(),
    );

    // Below zero already: servings left stays 0, so only the station hears.
    await db.stockItem.update({ where: { id: gin.id }, data: { onHand: -10 } });
    const quiet = listen(["floor", "cashier", "bar", "kitchen"]);
    expect((await ready(second.id)).status).toBe(200);
    quiet.stop();
    expect(stockHeard(quiet.heard)).toEqual([["bar", gin.id]]);
  });
});

describe("Ready stays fast (4.5; D20)", () => {
  const p95 = (times: number[]) => {
    const sorted = [...times].sort((a, b) => a - b);
    return sorted[Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1)]!;
  };
  const median = (times: number[]) =>
    [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)]!;

  it("a 10-line kitchen ticket's stock use adds under 50 ms at p95 to marking it ready", async () => {
    const dishes: string[] = [];
    for (let n = 0; n < 10; n += 1) {
      const first = await stockItem(`Speed A${n}`, { station: "kitchen", unit: "g", onHand: 1e6 });
      const second = await stockItem(`Speed B${n}`, { station: "kitchen", unit: "g", onHand: 1e6 });
      const dish = await menuItem(admin.cookie, `Speed dish ${unique()}`, "kitchen", 10_000);
      await recipe(dish.serveId, [
        [first.id, 50],
        [second.id, 20],
      ]);
      dishes.push(dish.serveId);
    }
    const lines = dishes.map((serveId): [string, number] => [serveId, 2]);
    const runs = 15;
    const ctx = await ctxOf(kitchen.headers);
    const timed = async (withHook: boolean) => {
      const ticket = await queuedTicket(lines, { station: "kitchen" });
      const started = performance.now();
      const result = withHook
        ? await core.service.markReady(ctx, ticket.id)
        : await markReady(ctx, NO_HOOKS, ticket.id);
      const took = performance.now() - started;
      expect(result.ok).toBe(true);
      expect(await consumed(ticket.id)).toHaveLength(withHook ? 20 : 0);
      return took;
    };
    // One of each first, so connections and plans are warm.
    await timed(false);
    await timed(true);
    const without: number[] = [];
    const withHook: number[] = [];
    for (let run = 0; run < runs; run += 1) {
      without.push(await timed(false));
      withHook.push(await timed(true));
    }
    const added = p95(withHook) - p95(without);
    process.stderr.write(
      `markReady, 10-line kitchen ticket, ${runs} runs each: without the hook median ${median(without).toFixed(1)} ms, p95 ${p95(without).toFixed(1)} ms; with it median ${median(withHook).toFixed(1)} ms, p95 ${p95(withHook).toFixed(1)} ms; added at p95 ${added.toFixed(1)} ms\n`,
    );
    // D20's 50 ms is for the venue's server. A shared CI runner is several
    // times slower and noisier, so there the test still runs every step and
    // logs its timing, and holds the mark only when STOCK_TIMING=1.
    const limit = !process.env.CI || process.env.STOCK_TIMING === "1" ? 50 : Infinity;
    expect(added).toBeLessThan(limit);
  });
});
