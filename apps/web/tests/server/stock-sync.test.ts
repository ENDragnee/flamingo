import { STOCK_MESSAGES } from "@waldo/contracts";
import { withTx } from "@waldo/db";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import { GET } from "@/app/api/[[...route]]/route";
import { stockSync } from "@/server/api/stock/sync";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { ORIGIN, post, putFlag, signedInStaff } from "./helpers";
import { put } from "./menu-helpers";
import { listen, menuItem } from "./service-helpers";

/**
 * The `stock-sync` job (FEATURE-0907, tasks 7.1 and 7.2; stock-usage spec,
 * "Stock tracking switched off", "New serve on a sold-out item", "Sold out
 * by hand stays sold out"; EPIC-09/D5, D19) through the mounted
 * `/api/cron/stock-sync` route and its wiring, against a real database,
 * with the venue's `stock` flag switched through the API. Recipes are
 * written as `ServeComponent` rows. Every test starts with no recipe and no
 * item sold out for stock, so a run's counts are the test's own.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "stock-sync-boss@example.et");

afterEach(async () => {
  await db.serveComponent.deleteMany({});
  await db.menuItem.updateMany({
    where: { soldOutReason: "out_of_stock" },
    data: { soldOutReason: null },
  });
});

const runJob = (authorization = `Bearer ${process.env.CRON_SECRET}`) =>
  GET(new Request(`${ORIGIN}/api/cron/stock-sync`, { headers: { authorization } }));
const run = async () => {
  const response = await runJob();
  expect(response.status).toBe(200);
  return ((await response.json()) as { data: Record<string, unknown> }).data;
};

/** Switches the venue's `stock` flag through the API, as admin does. */
async function tracking(on: boolean) {
  const flag = await db.featureFlag.findUnique({ where: { key: "stock" } });
  const response = await putFlag(
    "stock",
    { defaultValue: on, version: flag?.version ?? null },
    admin.cookie,
  );
  expect(response.status).toBe(200);
}

let made = 0;
/** A bar menu item whose one serve takes `perServe` ml of a stock item holding `onHand`. */
async function trackedDrink(name: string, onHand: number, perServe = 30) {
  made += 1;
  const drink = await menuItem(admin.cookie, name, "bar", 18_000);
  const stock = await db.stockItem.create({
    data: { name: `Sync stock ${made}`, station: "bar", unit: "ml", onHand },
  });
  await db.serveComponent.create({
    data: { serveId: drink.serveId, stockItemId: stock.id, quantity: perServe },
  });
  return { drink, stock };
}

const reasonOf = async (id: string) =>
  (await db.menuItem.findUniqueOrThrow({ where: { id } })).soldOutReason;
/** The item's `menu.sold-out` and `menu.available` entries written by Stock. */
const entriesFor = (id: string) =>
  db.auditEntry.findMany({
    where: {
      entityId: id,
      action: { in: ["menu.sold-out", "menu.available"] },
      actorLabel: "Stock",
    },
    orderBy: { at: "asc" },
  });

describe("GET /api/cron/stock-sync", () => {
  it("needs the cron secret", async () => {
    expect((await runJob("Bearer wrong")).status).toBe(401);
  });

  it("Switching tracking on sells out an item with nothing left, once, by Stock", async () => {
    await tracking(false);
    const { drink, stock } = await trackedDrink("Negroni", 0);
    const stocked = await trackedDrink("Americano", 750);
    expect(await run()).toEqual({ ran: true, tracking: false, soldOut: 0, available: 0 });
    expect(await reasonOf(drink.id)).toBeNull();

    await tracking(true);
    const live = listen(["floor", "cashier", "bar", "kitchen"]);
    expect(await run()).toEqual({ ran: true, tracking: true, soldOut: 1, available: 0 });
    expect(await reasonOf(drink.id)).toBe("out_of_stock");
    expect(await reasonOf(stocked.drink.id)).toBeNull();
    expect(live.heard).toEqual(
      ["floor", "cashier", "bar", "kitchen"].map((topic) => [
        topic,
        { type: "menu.changed", id: drink.id },
      ]),
    );
    const [entry, ...more] = await entriesFor(drink.id);
    expect(more).toEqual([]);
    expect(entry).toMatchObject({
      action: "menu.sold-out",
      actorId: null,
      actorLabel: "Stock",
      reason: `Stock ran out: ${stock.name}`,
      metadata: { cause: "sync" },
    });

    // A second run changes nothing: no write, no entry, no signal.
    live.clear();
    expect(await run()).toEqual({ ran: true, tracking: true, soldOut: 0, available: 0 });
    expect(live.heard).toEqual([]);
    expect(await entriesFor(drink.id)).toHaveLength(1);
    live.stop();
  });

  it("Stock tracking switched off: Negroni is available again, by Stock, and its history is kept", async () => {
    await tracking(true);
    const { drink, stock } = await trackedDrink("Boulevardier", 750);
    await db.stockMovement.create({
      data: {
        stockItemId: stock.id,
        kind: "count_adjust",
        quantity: -750,
        reason: "Counted empty",
        actorId: admin.id,
      },
    });
    await db.stockItem.update({ where: { id: stock.id }, data: { onHand: 0 } });
    expect(await run()).toMatchObject({ soldOut: 1, available: 0 });
    expect(await reasonOf(drink.id)).toBe("out_of_stock");

    await tracking(false);
    expect(await run()).toEqual({ ran: true, tracking: false, soldOut: 0, available: 1 });
    expect(await reasonOf(drink.id)).toBeNull();
    const entries = await entriesFor(drink.id);
    expect(entries.map(({ action }) => action)).toEqual(["menu.sold-out", "menu.available"]);
    expect(entries[1]).toMatchObject({
      actorId: null,
      actorLabel: "Stock",
      reason: STOCK_MESSAGES.trackingOff,
      metadata: { cause: "sync" },
    });
    expect(await db.stockMovement.count({ where: { stockItemId: stock.id } })).toBe(1);
    expect((await db.stockItem.findUniqueOrThrow({ where: { id: stock.id } })).onHand).toBe(0);

    expect(await run()).toEqual({ ran: true, tracking: false, soldOut: 0, available: 0 });
  });

  it("New serve on a sold-out item: a serve with no recipe makes it available on the next run", async () => {
    await tracking(true);
    const { drink } = await trackedDrink("Old fashioned", 0);
    expect(await run()).toMatchObject({ soldOut: 1 });

    const added = await post(
      `/api/v1/menu/items/${drink.id}/serves`,
      { name: "Mocktail", price: 12_000 },
      admin.cookie,
    );
    expect(added.status).toBe(201);
    expect(await run()).toEqual({ ran: true, tracking: true, soldOut: 0, available: 1 });
    expect(await reasonOf(drink.id)).toBeNull();
    const [, back] = await entriesFor(drink.id);
    expect(back).toMatchObject({ action: "menu.available", actorLabel: "Stock" });

    // Retiring the untracked serve sells it out again on the next run.
    const mocktail = await db.menuServe.findFirstOrThrow({
      where: { itemId: drink.id, name: "Mocktail" },
    });
    const retired = await post(
      `/api/v1/menu/items/${drink.id}/serves/${mocktail.id}/retire`,
      {},
      admin.cookie,
    );
    expect(retired.status).toBe(200);
    expect(await run()).toEqual({ ran: true, tracking: true, soldOut: 1, available: 0 });
    expect(await reasonOf(drink.id)).toBe("out_of_stock");
  });

  it("Sold out by hand stays sold out: a manual reason is never touched, on or off", async () => {
    await tracking(true);
    const empty = await trackedDrink("Sazerac", 0);
    const full = await trackedDrink("Manhattan", 750);
    for (const { drink } of [empty, full]) {
      const marked = await put(
        `/api/v1/menu/items/${drink.id}/sold-out`,
        { soldOut: true },
        admin.cookie,
      );
      expect(marked.status).toBe(200);
      expect(await reasonOf(drink.id)).toBe("manual");
    }
    expect(await run()).toEqual({ ran: true, tracking: true, soldOut: 0, available: 0 });
    await tracking(false);
    expect(await run()).toEqual({ ran: true, tracking: false, soldOut: 0, available: 0 });
    for (const { drink } of [empty, full]) {
      expect(await reasonOf(drink.id)).toBe("manual");
      expect(await entriesFor(drink.id)).toEqual([]);
    }
  });

  it("A run that overlaps another's does nothing", async () => {
    await tracking(true);
    const { drink } = await trackedDrink("Gimlet", 0);
    const result = await withTx(db, async (tx) => {
      const [lock] = await tx.$queryRaw<{ locked: boolean }[]>`
        SELECT pg_try_advisory_xact_lock(hashtext('flamingo:cron:stock-sync')) AS locked`;
      expect(lock?.locked).toBe(true);
      return stockSync!();
    });
    expect(result).toEqual({ ran: false });
    expect(await reasonOf(drink.id)).toBeNull();
    expect(await run()).toMatchObject({ ran: true, soldOut: 1 });
  });

  it("Two overlapping runs make one change", async () => {
    await tracking(true);
    const { drink } = await trackedDrink("Daiquiri", 0);
    const results = await Promise.all([run(), run()]);
    expect(
      results.reduce((sum, result) => sum + ((result.soldOut as number | undefined) ?? 0), 0),
    ).toBe(1);
    expect(await reasonOf(drink.id)).toBe("out_of_stock");
    expect(await entriesFor(drink.id)).toHaveLength(1);
  });
});
