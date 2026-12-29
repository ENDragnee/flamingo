import type { StockItemView } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, putFlag, signedInStaff } from "./helpers";
import { call, dataOf, errorOf, listen, menuItem, openDay } from "./service-helpers";

/**
 * Deliveries, waste and counts (FEATURE-0905; EPIC-09/D11, D13, D15, D16,
 * D18) through the mounted `/api` route against a real database: each
 * takes packs or units, moves `onHand` through the ledger, is dated by the
 * open business day or none, writes its audit entry, and accepts an
 * `Idempotency-Key`; waste is scoped to the item's station, and a count
 * started from an amount that has since moved is refused.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-moves-boss@example.et");
const bartender = await signedInStaff("bartender", "stock-moves-bar@example.et");
const kitchen = await signedInStaff("kitchen", "stock-moves-kitchen@example.et");
const waiter = await signedInStaff("waiter", "stock-moves-waiter@example.et");
const cashier = await signedInStaff("cashier", "stock-moves-cashier@example.et");

// Stock is off by default; on, the permissions answer and movements work out the sold out.
const switchedOn = await putFlag("stock", { defaultValue: true }, admin.cookie);
if (switchedOn.status !== 200) throw new Error(`stock flag: ${switchedOn.status}`);

let made = 0;
async function stockItem(
  name: string,
  fields: {
    station?: "bar" | "kitchen";
    unit?: "ml" | "g" | "piece";
    onHand?: number;
    lowAt?: number;
    packSize?: number;
    packLabel?: string;
    archivedAt?: Date;
  } = {},
) {
  made += 1;
  const { station = "bar", unit = "ml", onHand = 0, lowAt = 0, ...rest } = fields;
  return db.stockItem.create({
    data: { name: `${name} ${made}`, station, unit, onHand, lowAt, ...rest },
  });
}

const path = (id: string, what: "receipts" | "waste" | "counts") =>
  `/api/v1/stock/items/${id}/${what}`;
const receive = (id: string, body: unknown, cookie = admin.cookie, key?: string) =>
  call("POST", path(id, "receipts"), cookie, body, key);
const waste = (id: string, body: unknown, cookie = admin.cookie, key?: string) =>
  call("POST", path(id, "waste"), cookie, body, key);
const count = (id: string, body: unknown, cookie = admin.cookie, key?: string) =>
  call("POST", path(id, "counts"), cookie, body, key);

async function itemOf(response: Response): Promise<StockItemView> {
  expect(response.status).toBe(201);
  return dataOf<StockItemView>(response);
}
const onHandOf = async (id: string) =>
  (await db.stockItem.findUniqueOrThrow({ where: { id } })).onHand;
const movementsOf = (id: string) =>
  db.stockMovement.findMany({ where: { stockItemId: id }, orderBy: { id: "asc" } });
const entriesOn = (action: string, id: string) =>
  db.auditEntry.findMany({ where: { action, entityId: id }, orderBy: { id: "asc" } });
const fieldsOf = async (response: Response) =>
  (await errorOf(response)).details?.fields as { field: string; messages: string[] }[] | undefined;
async function deniedReasons(actorId: string) {
  await audit.flush();
  const entries = await auditEntries("auth.denied", actorId);
  return entries.map((entry) => (entry.metadata as { reason: string }).reason);
}

describe("receive (5.1; D13)", () => {
  it("Case of beer delivered: 1 case of 24 adds 24 pieces", async () => {
    const beer = await stockItem("St. George", {
      unit: "piece",
      onHand: 6,
      packSize: 24,
      packLabel: "case",
    });
    const view = await itemOf(await receive(beer.id, { quantity: 1, in: "packs" }));
    expect(view).toMatchObject({ id: beer.id, onHand: 30, packs: { whole: 1, rest: 6 } });
    expect(await onHandOf(beer.id)).toBe(30);
    const [row] = await movementsOf(beer.id);
    expect(row).toMatchObject({ kind: "receive", quantity: 24, actorId: admin.id, reason: null });
  });

  it("Delivery in base units: 2,500 g of a 1 kg pack item adds 2,500 g", async () => {
    const berbere = await stockItem("Berbere", {
      station: "kitchen",
      unit: "g",
      packSize: 1_000,
      packLabel: "pack",
    });
    const view = await itemOf(await receive(berbere.id, { quantity: 2_500, in: "units" }));
    expect(view.onHand).toBe(2_500);
    expect(await onHandOf(berbere.id)).toBe(2_500);
  });

  it("refuses packs on an item with no pack size, on `in`, and records nothing", async () => {
    const lime = await stockItem("Lime juice");
    const response = await receive(lime.id, { quantity: 2, in: "packs" });
    expect(response.status).toBe(422);
    expect(await fieldsOf(response)).toEqual([
      { field: "in", messages: ["This item has no pack size: enter the amount in ml"] },
    ]);
    expect(await movementsOf(lime.id)).toEqual([]);
  });

  it("refuses an archived item with `archived`, and an unknown one with `not_found`", async () => {
    const old = await stockItem("Old rum", { archivedAt: new Date() });
    const archived = await receive(old.id, { quantity: 700, in: "units" });
    expect(archived.status).toBe(409);
    expect(await errorOf(archived)).toMatchObject({
      code: "conflict",
      message: "This stock item is archived",
      details: { reason: "archived" },
    });
    expect(await movementsOf(old.id)).toEqual([]);

    const unknown = await receive(newId(), { quantity: 1, in: "units" });
    expect(unknown.status).toBe(404);
    expect(await errorOf(unknown)).toMatchObject({
      code: "not_found",
      message: "No such stock item",
    });
  });

  it("writes `stock.received` with the amounts and the note", async () => {
    const gin = await stockItem("Gin", { onHand: 410, packSize: 750, packLabel: "bottle" });
    await itemOf(await receive(gin.id, { quantity: 2, in: "packs", note: "  Invoice 112  " }));
    const [entry] = await entriesOn("stock.received", gin.id);
    expect(entry).toMatchObject({
      actorId: admin.id,
      entityType: "stock-item",
      before: { onHand: 410 },
      after: { onHand: 1_910, quantity: 1_500 },
      reason: "Invoice 112",
    });
    const [row] = await movementsOf(gin.id);
    expect(row!.reason).toBe("Invoice 112");
  });

  it("Delivery after an automatic sold out: the item becomes available again", async () => {
    const negroni = await menuItem(admin.cookie, "Negroni", "bar", 32_000);
    const campari = await stockItem("Campari", { packSize: 750, packLabel: "bottle" });
    await db.serveComponent.create({
      data: { serveId: negroni.serveId, stockItemId: campari.id, quantity: 30 },
    });
    // Waste of the last 20 ml sells it out first.
    await itemOf(await receive(campari.id, { quantity: 20, in: "units" }));
    await itemOf(await waste(campari.id, { quantity: 20, in: "units", reason: "Spilt" }));
    const reasonOf = async () =>
      (await db.menuItem.findUniqueOrThrow({ where: { id: negroni.id } })).soldOutReason;
    expect(await reasonOf()).toBe("out_of_stock");

    await itemOf(await receive(campari.id, { quantity: 1, in: "packs" }));
    expect(await reasonOf()).toBeNull();
    const [available] = await entriesOn("menu.available", negroni.id);
    expect(available).toMatchObject({ actorId: null, actorLabel: "Stock" });
    expect(available!.reason).toContain("Campari");
  });

  it("a replayed delivery is recorded once and answers its first result", async () => {
    const keg = await stockItem("Habesha draft", { packSize: 30_000, packLabel: "keg" });
    const key = newId();
    const first = await receive(keg.id, { quantity: 1, in: "packs" }, admin.cookie, key);
    const again = await receive(keg.id, { quantity: 1, in: "packs" }, admin.cookie, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await dataOf<StockItemView>(again)).toEqual(await dataOf<StockItemView>(first));
    expect(await movementsOf(keg.id)).toHaveLength(1);
    expect(await onHandOf(keg.id)).toBe(30_000);
    expect(await entriesOn("stock.received", keg.id)).toHaveLength(1);
  });

  it("refuses kitchen staff, a bartender and a waiter with 403 before the body is read", async () => {
    const vodka = await stockItem("Vodka");
    for (const person of [kitchen, bartender, waiter]) {
      const response = await receive(vodka.id, { quantity: -1, in: "crates" }, person.cookie);
      expect(response.status).toBe(403);
    }
    expect(await deniedReasons(kitchen.id)).toContain("not-granted");
    expect(await movementsOf(vodka.id)).toEqual([]);
  });
});

describe("waste (5.2; D13)", () => {
  it("Dropped glass: a bartender's 40 ml of bar stock lowers on hand, with the reason", async () => {
    const whisky = await stockItem("Johnnie Walker Black", {
      onHand: 4_160,
      packSize: 750,
      packLabel: "bottle",
    });
    const view = await itemOf(
      await waste(
        whisky.id,
        { quantity: 40, in: "units", reason: "Dropped glass" },
        bartender.cookie,
      ),
    );
    expect(view.onHand).toBe(4_120);
    expect(await movementsOf(whisky.id)).toEqual([
      expect.objectContaining({
        kind: "waste",
        quantity: -40,
        reason: "Dropped glass",
        actorId: bartender.id,
      }),
    ]);
    const [entry] = await entriesOn("stock.wasted", whisky.id);
    expect(entry).toMatchObject({
      actorId: bartender.id,
      before: { onHand: 4_160 },
      after: { onHand: 4_120, quantity: -40 },
      reason: "Dropped glass",
    });
  });

  it("takes packs too", async () => {
    const eggs = await stockItem("Eggs", {
      station: "kitchen",
      unit: "piece",
      onHand: 60,
      packSize: 30,
      packLabel: "tray",
    });
    const view = await itemOf(
      await waste(eggs.id, { quantity: 1, in: "packs", reason: "Dropped tray" }, kitchen.cookie),
    );
    expect(view.onHand).toBe(30);
  });

  it("Waste without a reason: nothing is recorded and the reason is flagged", async () => {
    const beef = await stockItem("Beef, lean", { station: "kitchen", unit: "g", onHand: 5_000 });
    for (const reason of [undefined, "", "   "]) {
      const response = await waste(beef.id, { quantity: 500, in: "units", reason }, kitchen.cookie);
      expect(response.status).toBe(422);
      expect(await fieldsOf(response)).toEqual([
        { field: "reason", messages: ["Enter why it was wasted"] },
      ]);
    }
    expect(await movementsOf(beef.id)).toEqual([]);
    expect(await onHandOf(beef.id)).toBe(5_000);
  });

  it("Bartender logs kitchen waste: refused out of scope, and nothing is recorded", async () => {
    const injera = await stockItem("Injera", { station: "kitchen", unit: "piece", onHand: 40 });
    const response = await waste(
      injera.id,
      { quantity: 2, in: "units", reason: "Torn" },
      bartender.cookie,
    );
    expect(response.status).toBe(403);
    expect((await deniedReasons(bartender.id)).at(-1)).toBe("out-of-scope");
    expect(await movementsOf(injera.id)).toEqual([]);
    expect(await onHandOf(injera.id)).toBe(40);
  });

  it("kitchen staff get 403 `out-of-scope` for bar waste after the body is read", async () => {
    const rum = await stockItem("Rum", { onHand: 700 });
    // A bad body is read and refused first: the route passed them on.
    const bad = await waste(rum.id, { quantity: 0, in: "units" }, kitchen.cookie);
    expect(bad.status).toBe(422);
    const response = await waste(
      rum.id,
      { quantity: 40, in: "units", reason: "Spilt" },
      kitchen.cookie,
    );
    expect(response.status).toBe(403);
    expect((await deniedReasons(kitchen.id)).at(-1)).toBe("out-of-scope");
    expect(await movementsOf(rum.id)).toEqual([]);
  });

  it("refuses a waiter and a cashier before the body is read", async () => {
    const rum = await stockItem("Dark rum", { onHand: 700 });
    for (const person of [waiter, cashier]) {
      expect((await waste(rum.id, {}, person.cookie)).status).toBe(403);
    }
    expect((await deniedReasons(waiter.id)).at(-1)).toBe("not-granted");
  });

  it("waste below the low level notifies each holder once; more waste sends nothing more", async () => {
    const tej = await stockItem("Tej", { onHand: 5_000, lowAt: 4_000 });
    const alerts = () =>
      db.notification.findMany({
        where: { kind: "low_stock", entityId: tej.id, dismissedAt: null },
      });
    await itemOf(
      await waste(tej.id, { quantity: 1_200, in: "units", reason: "Gone sour" }, bartender.cookie),
    );
    const first = await alerts();
    const recipients = first.map((alert) => alert.recipientId);
    expect(recipients).toEqual(expect.arrayContaining([admin.id, bartender.id]));
    expect(new Set(recipients).size).toBe(recipients.length);
    expect(recipients).not.toContain(kitchen.id);
    expect(recipients).not.toContain(waiter.id);
    expect(first[0]).toMatchObject({ title: `Low stock: ${tej.name}, 3,800 ml left` });

    await itemOf(
      await waste(tej.id, { quantity: 300, in: "units", reason: "Gone sour" }, bartender.cookie),
    );
    expect(await alerts()).toHaveLength(first.length);
  });
});

describe("count (5.3; D13)", () => {
  it("Count finds less than expected: a −500 ml correction with its reason", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 9_200 });
    const view = await itemOf(
      await count(keg.id, { counted: 8_700, onHandSeen: 9_200, reason: "Keg line flushed" }),
    );
    expect(view.onHand).toBe(8_700);
    expect(view.countedAt).not.toBeNull();
    expect(view.version).toBe(keg.version + 1);
    expect(await movementsOf(keg.id)).toEqual([
      expect.objectContaining({ kind: "count_adjust", quantity: -500, reason: "Keg line flushed" }),
    ]);
  });

  it("refuses a count that differs with no reason, and records nothing", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 9_200 });
    const response = await count(keg.id, { counted: 8_700, onHandSeen: 9_200, reason: "  " });
    expect(response.status).toBe(422);
    expect(await fieldsOf(response)).toEqual([
      { field: "reason", messages: ["Enter why the count differs"] },
    ]);
    const after = await db.stockItem.findUniqueOrThrow({ where: { id: keg.id } });
    expect(after).toMatchObject({ onHand: 9_200, countedAt: null, version: keg.version });
    expect(await movementsOf(keg.id)).toEqual([]);
  });

  it("Count matches: no correction, no reason asked, no audit entry, and countedAt is set", async () => {
    const gin = await stockItem("Gin", { onHand: 1_910 });
    const { heard, stop } = listen(["bar"]);
    try {
      const view = await itemOf(await count(gin.id, { counted: 1_910, onHandSeen: 1_910 }));
      expect(view).toMatchObject({ onHand: 1_910, version: gin.version + 1 });
      expect(view.countedAt).not.toBeNull();
      await expect.poll(() => heard).toContainEqual(["bar", { type: "stock.changed", id: gin.id }]);
    } finally {
      stop();
    }
    expect(await movementsOf(gin.id)).toEqual([]);
    expect(await entriesOn("stock.count-corrected", gin.id)).toEqual([]);
  });

  it("Count during service: refused with the amount it moved to, then saved on resend", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 9_200 });
    // A pint is poured meanwhile (a ticket's use is FEATURE-0904's; any movement will do).
    await itemOf(
      await waste(keg.id, { quantity: 560, in: "units", reason: "Bad pour" }, bartender.cookie),
    );

    const stale = await count(keg.id, {
      counted: 8_700,
      onHandSeen: 9_200,
      reason: "Keg line flushed",
    });
    expect(stale.status).toBe(409);
    expect(await errorOf(stale)).toEqual({
      code: "conflict",
      message: "Stock moved while you counted: it is now 8,640 ml. Save your count anyway?",
      details: { reason: "moved_since_read", onHand: 8_640 },
    });
    const untouched = await db.stockItem.findUniqueOrThrow({ where: { id: keg.id } });
    expect(untouched).toMatchObject({ onHand: 8_640, countedAt: null });

    const view = await itemOf(
      await count(keg.id, { counted: 8_700, onHandSeen: 8_640, reason: "Keg line flushed" }),
    );
    expect(view.onHand).toBe(8_700);
    expect((await movementsOf(keg.id)).map((row) => [row.kind, row.quantity])).toEqual([
      ["waste", -560],
      ["count_adjust", 60],
    ]);
  });

  it("Wrong delivery entered: the delivery stays and a count with a reason corrects it", async () => {
    const keg = await stockItem("Habesha draft", { packSize: 30_000, packLabel: "keg" });
    await itemOf(await receive(keg.id, { quantity: 2, in: "packs" }));
    const view = await itemOf(
      await count(keg.id, {
        counted: 30_000,
        onHandSeen: 60_000,
        reason: "Entered 2 kegs, 1 came",
      }),
    );
    expect(view.onHand).toBe(30_000);
    expect((await movementsOf(keg.id)).map((row) => [row.kind, row.quantity])).toEqual([
      ["receive", 60_000],
      ["count_adjust", -30_000],
    ]);
  });

  it("Count correction audited: the correction, admin, the time and the reason", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 9_200 });
    await itemOf(
      await count(keg.id, { counted: 8_700, onHandSeen: 9_200, reason: "Keg line flushed" }),
    );
    const [entry] = await entriesOn("stock.count-corrected", keg.id);
    expect(entry).toMatchObject({
      actorId: admin.id,
      entityType: "stock-item",
      before: { onHand: 9_200 },
      after: { onHand: 8_700, difference: -500 },
      reason: "Keg line flushed",
    });
    expect(entry!.at).toBeInstanceOf(Date);
  });

  it("refuses an archived item, and anyone but admin before the body is read", async () => {
    const old = await stockItem("Old gin", { archivedAt: new Date(), onHand: 100 });
    const archived = await count(old.id, { counted: 100, onHandSeen: 100 });
    expect(archived.status).toBe(409);
    expect((await errorOf(archived)).details).toEqual({ reason: "archived" });
    expect((await db.stockItem.findUniqueOrThrow({ where: { id: old.id } })).countedAt).toBeNull();
    for (const person of [bartender, kitchen, waiter]) {
      expect((await count(old.id, {}, person.cookie)).status).toBe(403);
    }
  });

  it("a replayed count is recorded once", async () => {
    const keg = await stockItem("Habesha draft", { onHand: 9_200 });
    const key = newId();
    const body = { counted: 8_700, onHandSeen: 9_200, reason: "Keg line flushed" };
    const first = await count(keg.id, body, admin.cookie, key);
    const again = await count(keg.id, body, admin.cookie, key);
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(await dataOf<StockItemView>(again)).toEqual(await dataOf<StockItemView>(first));
    expect(await movementsOf(keg.id)).toHaveLength(1);
  });
});

describe("the business day (D11)", () => {
  it("dates a movement by the open business day, else none, and counts waste in today's figures", async () => {
    const lemons = await stockItem("Lemons", { unit: "piece", onHand: 50 });
    await itemOf(await receive(lemons.id, { quantity: 20, in: "units" }));
    const [before] = await movementsOf(lemons.id);
    expect(before!.businessDayId).toBeNull();

    const day = await openDay(cashier.cookie);
    const view = await itemOf(
      await waste(lemons.id, { quantity: 3, in: "units", reason: "Mouldy" }, bartender.cookie),
    );
    expect(view).toMatchObject({ onHand: 67, wasteToday: 3, usedToday: 0 });
    await itemOf(await count(lemons.id, { counted: 66, onHandSeen: 67, reason: "Recount" }));
    await itemOf(await receive(lemons.id, { quantity: 10, in: "units" }));
    const rows = await movementsOf(lemons.id);
    expect(rows.slice(1).map((row) => row.businessDayId)).toEqual([day.id, day.id, day.id]);
  });
});
