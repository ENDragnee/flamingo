import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import { setStockSoldOut } from "@waldo/core/menu";
import { applyMovements, type LedgerCtx, type NewMovement } from "@waldo/core/stock";
import { withTx } from "@waldo/db";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { venueFlag } from "@/server/feature-flags";
import { signedInStaff } from "./helpers";
import { menuItem } from "./service-helpers";

/**
 * The ledger (FEATURE-0901 task 1.5; EPIC-09/D1, D5, D8, D17) through direct
 * calls against a real database: `applyMovements` keeps `onHand` equal to
 * the item's movements, locks in `id` order, sends and clears the low-stock
 * alert, and works out the sold out again through `menu.setStockSoldOut`,
 * which never touches a `manual` reason and clears the menu cache only
 * after a commit.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-ledger-boss@example.et");
const bartender = await signedInStaff("bartender", "stock-ledger-bar@example.et");
const barman = await signedInStaff("bartender", "stock-ledger-bar2@example.et");
const kitchen = await signedInStaff("kitchen", "stock-ledger-kitchen@example.et");
const waiter = await signedInStaff("waiter", "stock-ledger-waiter@example.et");

const heard: [RealtimeTopic, RealtimeEvent][] = [];
const invalidate = vi.fn(async () => {});
const ctx = (tracking = true): LedgerCtx => ({
  clock,
  audit,
  events: { add: (topic, event) => void heard.push([topic, event]) },
  cache: { invalidate },
  stockTracking: async () => tracking,
});
beforeEach(() => {
  heard.length = 0;
  invalidate.mockClear();
});

let made = 0;
async function stockItem(
  fields: { onHand?: number; lowAt?: number; station?: "bar" | "kitchen"; unit?: "ml" | "g" } = {},
) {
  made += 1;
  return db.stockItem.create({
    data: {
      name: `Ledger item ${made}`,
      station: fields.station ?? "bar",
      unit: fields.unit ?? "ml",
      onHand: fields.onHand ?? 0,
      lowAt: fields.lowAt ?? 0,
    },
  });
}

/** One movement by admin, outside any day. */
const move = (
  stockItemId: string,
  kind: NewMovement["kind"],
  quantity: number,
  reason: string | null = null,
): NewMovement => ({
  stockItemId,
  kind,
  quantity,
  reason,
  actorId: admin.id,
  businessDayId: null,
});
const apply = (movements: NewMovement[], tracking = true) =>
  withTx(db, (tx) => applyMovements(ctx(tracking), tx, movements));

const onHandOf = async (id: string) =>
  (await db.stockItem.findUniqueOrThrow({ where: { id } })).onHand;
const sumOf = async (id: string) =>
  (await db.stockMovement.aggregate({ where: { stockItemId: id }, _sum: { quantity: true } }))._sum
    .quantity ?? 0;

describe("applyMovements", () => {
  it("keeps onHand equal to the sum of the item's movements after a mix of them", async () => {
    const gin = await stockItem();
    const tonic = await stockItem();
    await apply([move(gin.id, "receive", 4 * 750), move(tonic.id, "receive", 2_000)]);
    await apply([
      move(gin.id, "waste", -40, "Bottle knocked over"),
      move(gin.id, "waste", -25, "Spilt"),
    ]);
    const moved = await apply([
      move(tonic.id, "count_adjust", -150, "Counted after close"),
      move(gin.id, "receive", 750),
    ]);

    expect(moved.map(({ item }) => item.id)).toEqual([gin.id, tonic.id].sort());
    expect(moved.find(({ item }) => item.id === gin.id)).toMatchObject({
      before: 2_935,
      after: 3_685,
    });
    for (const item of [gin, tonic]) expect(await onHandOf(item.id)).toBe(await sumOf(item.id));
    expect(await onHandOf(gin.id)).toBe(3_685);
    expect(await onHandOf(tonic.id)).toBe(1_850);
    // Every row of one call is written at the same instant.
    const rows = await db.stockMovement.findMany({ where: { stockItemId: gin.id } });
    expect(rows).toHaveLength(4);
  });

  it("lands two concurrent calls on the same two items in opposite order", async () => {
    const first = await stockItem();
    const second = await stockItem();
    await Promise.all([
      apply([move(first.id, "receive", 100), move(second.id, "receive", 10)]),
      apply([move(second.id, "receive", 20), move(first.id, "receive", 200)]),
    ]);
    expect(await onHandOf(first.id)).toBe(300);
    expect(await onHandOf(second.id)).toBe(30);
    for (const item of [first, second]) expect(await sumOf(item.id)).toBe(await onHandOf(item.id));
  });

  it("reads the venue's tracking flag through its own transaction, so a full pool never stalls it", async () => {
    // The tests' pool has two connections. Each call holds one and the item's
    // lock; the second waits on that lock. A flag read needing a third
    // connection would wait for one while holding the lock, until the
    // transaction timed out.
    const keg = await stockItem();
    const tracked = { ...ctx(), stockTracking: () => venueFlag("stock") };
    await Promise.all(
      [10, 20].map((quantity) =>
        withTx(db, (tx) => applyMovements(tracked, tx, [move(keg.id, "receive", quantity)])),
      ),
    );
    expect(await onHandOf(keg.id)).toBe(30);
  });

  it("signals stock.changed once per item on its station", async () => {
    const injera = await stockItem({ station: "kitchen", unit: "g" });
    await apply([move(injera.id, "receive", 10), move(injera.id, "receive", 5)]);
    expect(heard).toEqual([["kitchen", { type: "stock.changed", id: injera.id }]]);
  });

  it("refuses an unknown stock item and writes nothing", async () => {
    const before = await db.stockMovement.count();
    await expect(
      apply([move("00000000-0000-4000-8000-00000000dead", "receive", 1)]),
    ).rejects.toThrow(/No stock item/);
    expect(await db.stockMovement.count()).toBe(before);
  });
});

describe("low stock (D8, D17)", () => {
  const alertsFor = (itemId: string, open = true) =>
    db.notification.findMany({
      where: {
        kind: "low_stock",
        entityId: itemId,
        ...(open ? { dismissedAt: null } : {}),
      },
      orderBy: { createdAt: "asc" },
    });

  it("Keg runs low during service: every bartender and admin get one alert, the kitchen and waiters none", async () => {
    const keg = await db.stockItem.create({
      data: {
        name: "Habesha draft",
        station: "bar",
        unit: "ml",
        onHand: 30_200,
        lowAt: 30_000,
        packSize: 30_000,
        packLabel: "keg",
      },
    });
    await apply([move(keg.id, "waste", -560, "Foam")]);

    const alerts = await alertsFor(keg.id);
    const holders = await db.user.findMany({
      where: { role: { in: ["admin", "bartender"] }, banned: { not: true } },
      select: { id: true },
    });
    expect(alerts.map((alert) => alert.recipientId).sort()).toEqual(
      holders.map((holder) => holder.id).sort(),
    );
    for (const person of [admin, bartender, barman]) {
      expect(alerts.filter((alert) => alert.recipientId === person.id)).toHaveLength(1);
    }
    for (const person of [kitchen, waiter]) {
      expect(alerts.some((alert) => alert.recipientId === person.id)).toBe(false);
    }
    expect(alerts[0]).toMatchObject({
      title: "Low stock: Habesha draft, 29,640 ml left",
      href: `/stock?item=${keg.id}`,
      entityType: "stock-item",
    });

    // A further pour while already low sends nothing more.
    await apply([move(keg.id, "waste", -640, "Foam")]);
    expect(await alertsFor(keg.id)).toHaveLength(alerts.length);
  });

  it("Alert after a delivery and a second crossing: the delivery clears the first, the second fall sends one new", async () => {
    const keg = await stockItem({ onHand: 30_200, lowAt: 30_000 });
    await apply([move(keg.id, "waste", -560, "Foam")]);
    const first = await alertsFor(keg.id);
    expect(first.length).toBeGreaterThan(0);

    await apply([move(keg.id, "receive", 30_000)]);
    expect(await alertsFor(keg.id)).toEqual([]);
    const dismissed = await alertsFor(keg.id, false);
    expect(dismissed.every((alert) => alert.dismissedAt !== null)).toBe(true);

    await apply([move(keg.id, "waste", -30_000, "Keg line flushed")]);
    const second = await alertsFor(keg.id);
    expect(second).toHaveLength(first.length);
    expect(second.map((alert) => alert.recipientId).sort()).toEqual(
      first.map((alert) => alert.recipientId).sort(),
    );
    expect(second.every((alert) => !first.some((old) => old.id === alert.id))).toBe(true);
  });

  it("sends nothing when the transaction rolls back", async () => {
    const keg = await stockItem({ onHand: 30_200, lowAt: 30_000 });
    await expect(
      withTx(db, async (tx) => {
        await applyMovements(ctx(), tx, [move(keg.id, "waste", -560, "Foam")]);
        throw new Error("the pour failed");
      }),
    ).rejects.toThrow("the pour failed");
    expect(await alertsFor(keg.id)).toEqual([]);
    expect(await onHandOf(keg.id)).toBe(30_200);
  });
});

describe("the sold out (D5, D18)", () => {
  /** A bar menu item whose one serve uses `perServe` ml of a new stock item. */
  async function trackedDrink(name: string, onHand: number, perServe: number) {
    const drink = await menuItem(admin.cookie, name, "bar", 15_000);
    const stock = await stockItem({ onHand });
    await db.serveComponent.create({
      data: { serveId: drink.serveId, stockItemId: stock.id, quantity: perServe },
    });
    return { drink, stock };
  }
  const reasonOf = async (id: string) =>
    (await db.menuItem.findUniqueOrThrow({ where: { id } })).soldOutReason;

  it("sells out an item whose last serving was used, and makes it available on a delivery", async () => {
    const { drink, stock } = await trackedDrink("Campari soda", 50, 40);
    await apply([move(stock.id, "waste", -20, "Spilt")]);
    expect(await reasonOf(drink.id)).toBe("out_of_stock");
    expect(invalidate).toHaveBeenCalledWith({ kind: "menu" });
    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", { type: "stock.changed", id: stock.id }],
        ["cashier", { type: "stock.changed", id: stock.id }],
        ["floor", { type: "menu.changed", id: drink.id }],
      ]),
    );
    const soldOut = await db.auditEntry.findFirstOrThrow({
      where: { action: "menu.sold-out", entityId: drink.id },
    });
    expect(soldOut).toMatchObject({ actorId: null, actorLabel: "Stock" });

    await apply([move(stock.id, "receive", 750)]);
    expect(await reasonOf(drink.id)).toBeNull();
  });

  it("changes nothing on the menu while tracking is off", async () => {
    const { drink, stock } = await trackedDrink("Aperol spritz", 50, 40);
    await apply([move(stock.id, "waste", -20, "Spilt")], false);
    expect(await reasonOf(drink.id)).toBeNull();
    expect(invalidate).not.toHaveBeenCalled();
    expect(heard).toEqual([["bar", { type: "stock.changed", id: stock.id }]]);
  });

  it("Sold out by hand stays sold out: setStockSoldOut never changes a manual reason", async () => {
    const { drink, stock } = await trackedDrink("Negroni", 0, 30);
    await db.menuItem.update({ where: { id: drink.id }, data: { soldOutReason: "manual" } });

    const changed = await withTx(db, (tx) =>
      setStockSoldOut(ctx(), tx, [
        { itemId: drink.id, soldOut: false, reason: "Stock is back: Campari", cause: "movement" },
      ]),
    );
    expect(changed).toEqual([]);
    await apply([move(stock.id, "receive", 750)]);
    expect(await reasonOf(drink.id)).toBe("manual");
    expect(invalidate).not.toHaveBeenCalled();
  });

  it("clears the menu cache after a commit and not after a rollback", async () => {
    const drink = await menuItem(admin.cookie, "Ouzo", "bar", 9_000);
    await expect(
      withTx(db, async (tx) => {
        await setStockSoldOut(ctx(), tx, [
          { itemId: drink.id, soldOut: true, reason: "Stock ran out: Ouzo", cause: "sync" },
        ]);
        expect(invalidate).not.toHaveBeenCalled();
        throw new Error("rolled back");
      }),
    ).rejects.toThrow("rolled back");
    expect(invalidate).not.toHaveBeenCalled();
    expect(await reasonOf(drink.id)).toBeNull();

    await withTx(db, async (tx) => {
      await setStockSoldOut(ctx(), tx, [
        { itemId: drink.id, soldOut: true, reason: "Stock ran out: Ouzo", cause: "sync" },
      ]);
      expect(invalidate).not.toHaveBeenCalled();
    });
    expect(invalidate).toHaveBeenCalledExactlyOnceWith({ kind: "menu" });
    expect(await reasonOf(drink.id)).toBe("out_of_stock");
  });
});
