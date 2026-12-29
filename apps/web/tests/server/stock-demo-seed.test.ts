import { hashPassword } from "@waldo/auth/server";
import { servingsLeft } from "@waldo/core/stock";
import type { Db } from "@waldo/db";
import { newId } from "@waldo/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { demoHistory } from "../../scripts/demo-history";
import { seedDemoInn } from "../../scripts/demo-inn";
import { seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import { seedDemoRequests } from "../../scripts/demo-requests";
import { seedDemoService } from "../../scripts/demo-service";
import {
  DEMO_RECIPES,
  DEMO_STOCK_ITEMS,
  OPENING_COUNT,
  seedDemoStock,
} from "../../scripts/demo-stock";
import { demoSide, failingChecksOf } from "./demo-history-helpers";

/**
 * `pnpm db:seed`'s demo stock (FEATURE-0911, task 11.1, EPIC-09/D23): v2's
 * 22 bar and 24 kitchen items with their opening counts, and the demo
 * menu's recipes, seeded after the whole demo as `seed-demo.mjs` seeds it.
 */

const NOW = new Date("2026-12-26T12:00:00.000Z");

/** `seed-demo.mjs`'s steps before the stock, the history included. */
async function seedOthers(client: Db) {
  await seedDemoData(client);
  await seedDemoService(client, {
    hashPassword,
    generateId: newId,
    now: NOW,
    beforeDay: demoHistory({ generateId: newId }),
  });
  await seedDemoPayments(client, { generateId: newId, now: NOW });
  await seedDemoLounge(client, { now: NOW });
  await seedDemoInn(client, { now: NOW });
  await seedDemoRequests(client, { now: NOW });
}

/** The other seeds' rows the stock seed must leave as they are. */
async function others() {
  return {
    side: await demoSide(db),
    menuItems: await db.menuItem.findMany({ orderBy: { id: "asc" } }),
    serves: await db.menuServe.findMany({ orderBy: { id: "asc" } }),
    tickets: await db.ticket.findMany({ orderBy: { id: "asc" } }),
    bills: await db.bill.findMany({ orderBy: { id: "asc" } }),
    notifications: await db.notification.findMany({ orderBy: { id: "asc" } }),
    audit: await db.auditEntry.findMany({ orderBy: { id: "asc" } }),
    days: await db.businessDay.findMany({ orderBy: { id: "asc" } }),
  };
}

/** Every stock row. */
async function stock() {
  return {
    items: await db.stockItem.findMany({ orderBy: { id: "asc" } }),
    movements: await db.stockMovement.findMany({ orderBy: { id: "asc" } }),
    recipes: await db.serveComponent.findMany({
      orderBy: [{ serveId: "asc" }, { stockItemId: "asc" }],
    }),
  };
}

/** Servings left of each serve of a menu item, by serve name, from the stored recipes. */
async function servingsOf(itemName: string) {
  const serves = await db.menuServe.findMany({
    where: { item: { name: itemName } },
    select: {
      name: true,
      components: {
        select: {
          stockItemId: true,
          quantity: true,
          stockItem: { select: { onHand: true, lossBp: true } },
        },
      },
    },
  });
  return Object.fromEntries(
    serves.map((serve) => [
      serve.name,
      servingsLeft(
        serve.components.map(({ stockItemId, quantity, stockItem }) => ({
          stockItemId,
          quantity,
          ...stockItem,
        })),
      ),
    ]),
  );
}

const ADMIN_ITEM = "Havana Club 3";

let before: Awaited<ReturnType<typeof others>>;

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeAll(async () => {
  await seedOthers(db);
  before = await others();
}, 180_000);

describe("seedDemoStock", () => {
  it("refuses to run in production and writes nothing", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemoStock(db, { now: NOW })).rejects.toThrow(/not seeded in production/);
    expect(await stock()).toEqual({ items: [], movements: [], recipes: [] });
  });

  it("adds 46 items, their opening counts and the recipes, keeping a recipe an admin set", async () => {
    // Admin set the Mojito's recipe before the seed ran, with an item of their own.
    const rum = await db.stockItem.create({
      data: { name: ADMIN_ITEM, station: "bar", unit: "ml", packLabel: "bottle", packSize: 700 },
    });
    const mojito = await db.menuServe.findFirstOrThrow({
      where: { item: { name: "Mojito" }, name: "Regular" },
    });
    await db.serveComponent.create({
      data: { serveId: mojito.id, stockItemId: rum.id, quantity: 45 },
    });

    expect(DEMO_STOCK_ITEMS.filter((item) => item.station === "bar")).toHaveLength(22);
    expect(DEMO_STOCK_ITEMS.filter((item) => item.station === "kitchen")).toHaveLength(24);
    expect(await seedDemoStock(db, { now: NOW })).toEqual({
      stockItems: 46,
      openingCounts: 46,
      recipes: DEMO_RECIPES.length - 1,
    });

    expect(
      await db.serveComponent.findMany({
        where: { serveId: mojito.id },
        select: { stockItemId: true, quantity: true },
      }),
    ).toEqual([{ stockItemId: rum.id, quantity: 45 }]);
    // Every other demo recipe is there, line for line.
    for (const recipe of DEMO_RECIPES) {
      if (recipe.item === "Mojito") continue;
      const lines = await db.serveComponent.findMany({
        where: { serve: { name: recipe.serve, item: { name: recipe.item } } },
        select: { quantity: true, stockItem: { select: { name: true } } },
      });
      const names = new Map(DEMO_STOCK_ITEMS.map((item) => [item.key, item.name]));
      const label = `${recipe.item} · ${recipe.serve}`;
      expect({
        label,
        lines: lines.map((line) => [line.stockItem.name, line.quantity]).sort(),
      }).toEqual({
        label,
        lines: recipe.components.map(([key, quantity]) => [names.get(key), quantity]).sort(),
      });
    }
  });

  it("passes every CHECK of the stock tables", async () => {
    expect(await failingChecksOf(["StockItem", "StockMovement", "ServeComponent"])).toEqual([]);
  });

  it("gives each item one opening count of its whole amount, so onHand equals its movements", async () => {
    const items = await db.stockItem.findMany({ include: { movements: true } });
    expect(items).toHaveLength(47);
    for (const item of items) {
      const sum = item.movements.reduce((total, movement) => total + movement.quantity, 0);
      expect({ name: item.name, onHand: item.onHand }).toEqual({ name: item.name, onHand: sum });
    }

    const people = new Map(
      (await db.user.findMany({ select: { id: true, email: true } })).map((u) => [u.id, u.email]),
    );
    for (const demo of DEMO_STOCK_ITEMS) {
      const item = items.find((row) => row.name === demo.name)!;
      expect(item).toMatchObject({
        name: demo.name,
        station: demo.station,
        unit: demo.unit,
        category: demo.category,
        packLabel: demo.packLabel,
        packSize: demo.packSize,
        onHand: demo.onHand,
        lowAt: demo.lowAt,
        lossBp: demo.lossBp,
        countedAt: NOW,
        version: 0,
        archivedAt: null,
      });
      expect(item.movements).toHaveLength(1);
      expect(item.movements[0]).toMatchObject({
        kind: "count_adjust",
        quantity: demo.onHand,
        reason: OPENING_COUNT,
        ticketId: null,
        businessDayId: null,
        at: NOW,
      });
      // No admin in the test's demo, so each station's own demo staff counts.
      expect(people.get(item.movements[0]!.actorId)).toBe(
        demo.station === "bar" ? "liya@demo.flamingo.test" : "meron@demo.flamingo.test",
      );
    }
    // The admin's own item is left uncounted.
    expect(items.find((row) => row.name === ADMIN_ITEM)).toMatchObject({
      onHand: 0,
      countedAt: null,
      movements: [],
    });
  });

  it("follows D23's amounts: low Campari, Aperol and cheesecake, cases and kegs", async () => {
    const byName = async (name: string) => db.stockItem.findUniqueOrThrow({ where: { name } });
    expect(await byName("Campari")).toMatchObject({ unit: "ml", onHand: 120, lowAt: 750 });
    expect(await byName("Aperol")).toMatchObject({ unit: "ml", onHand: 790, lowAt: 1400 });
    expect(await byName("Cheesecake")).toMatchObject({
      unit: "piece",
      onHand: 2,
      lowAt: 12,
      packLabel: "cake of 12",
      packSize: 12,
    });
    expect(await byName("St. George")).toMatchObject({
      unit: "piece",
      packLabel: "case",
      packSize: 24,
      onHand: 86,
      lowAt: 48,
    });
    expect(await byName("Eggs")).toMatchObject({ unit: "piece", packLabel: "tray", packSize: 30 });
    expect(await byName("Injera")).toMatchObject({
      unit: "piece",
      packLabel: "batch",
      packSize: 50,
      onHand: 140,
    });
    expect(await byName("Habesha draft")).toMatchObject({
      unit: "ml",
      packLabel: "keg",
      packSize: 50_000,
      onHand: 109_200,
      lossBp: 1200,
    });
    expect(await byName("Wheat flour")).toMatchObject({ unit: "g", onHand: 34_000 });
  });

  it("gives Campari 4 Negronis and Johnnie Walker Black its singles, doubles and bottles", async () => {
    expect(await servingsOf("Negroni")).toEqual({ Regular: 4 });
    // 4,160 ml: 104 singles of 40 ml, 52 doubles of 80 ml, 5 bottles of 750 ml.
    expect(await servingsOf("Johnnie Walker Black")).toEqual({
      Single: 104,
      Double: 52,
      Bottle: 5,
    });
    // 12% loss on a pint: 560 ml of 109,200 ml.
    expect(await servingsOf("Habesha draft")).toMatchObject({ Pint: 195 });
    // Firfir: 2 injera, 10 g berbere and 20 g niter kibbeh; 140 injera.
    expect(await servingsOf("Firfir")).toEqual({ Regular: 70 });
  });

  it("points every recipe at a live serve of a shown item and a stock item of its station", async () => {
    const lines = await db.serveComponent.findMany({
      select: {
        quantity: true,
        serve: { select: { retiredAt: true, item: { select: { station: true, hiddenAt: true } } } },
        stockItem: { select: { station: true, archivedAt: true } },
      },
    });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect(line.serve.retiredAt).toBeNull();
      expect(line.serve.item.hiddenAt).toBeNull();
      expect(line.stockItem.archivedAt).toBeNull();
      expect(line.stockItem.station).toBe(line.serve.item.station);
      expect(line.quantity).toBeGreaterThan(0);
    }
  });

  it("writes no consume row, notification, audit entry or sold out, and leaves the other seeds' rows as they were", async () => {
    expect(await db.stockMovement.count({ where: { kind: { not: "count_adjust" } } })).toBe(0);
    expect(await db.menuItem.count({ where: { soldOutReason: "out_of_stock" } })).toBe(0);
    expect(await others()).toEqual(before);
  });

  it("changes nothing on a second run, nor on a later one", async () => {
    const seeded = await stock();
    const none = { stockItems: 0, openingCounts: 0, recipes: 0 };
    expect(await seedDemoStock(db, { now: NOW })).toEqual(none);
    expect(await seedDemoStock(db, { now: new Date(NOW.getTime() + 86_400_000) })).toEqual(none);
    expect(await stock()).toEqual(seeded);
    expect(await others()).toEqual(before);
  });
});
