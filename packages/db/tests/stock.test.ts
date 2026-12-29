import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, withTx, type Tx } from "../src";

/**
 * The stock rules the database holds (FEATURE-0901, task 1.1; EPIC-09/D21):
 * from `init`, the reason a waste or count needs, the positive recipe amount
 * and the append-only ledger; from `stock`, one `consume` row per ticket and
 * stock item, the movement's sign, its ticket and reason, the item's texts,
 * pack and levels, the recipe's cap, the new columns and the "today" index.
 */
const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

const user = (role: string) => {
  const id = newId();
  return db.user.create({ data: { id, name: role, email: `${id}@example.et`, role } });
};
const cashier = await user("cashier");
const bartender = await user("bartender");

const day = await db.businessDay.create({
  data: {
    businessDate: new Date("2026-12-13"),
    openingFloat: 0,
    openedById: cashier.id,
    status: "closed",
    closedAt: new Date(),
    closedById: cashier.id,
    expectedCash: 0,
    countedCash: 0,
    cashDifference: 0,
  },
});

let tickets = 0;
/** An approved round's bar ticket on a tab. */
const ticket = async () => {
  tickets += 1;
  const bill = await db.bill.create({
    data: { kind: "tab", tabName: "Abebe", ownerId: bartender.id, businessDayId: day.id },
  });
  const round = await db.round.create({
    data: { billId: bill.id, seq: 1, status: "approved", createdById: bartender.id },
  });
  return db.ticket.create({
    data: { roundId: round.id, businessDayId: day.id, station: "bar", number: tickets },
  });
};

type ItemOverrides = Partial<{
  name: string;
  category: string | null;
  packSize: number | null;
  packLabel: string | null;
  lowAt: number;
  lossBp: number;
}>;

/** A bar item in ml, a 750 ml bottle, unless `overrides` say otherwise. */
const item = (overrides: ItemOverrides = {}) =>
  db.stockItem.create({
    data: {
      name: `Whisky ${newId()}`,
      station: "bar",
      unit: "ml",
      packSize: 750,
      packLabel: "bottle",
      ...overrides,
    },
  });

type MovementOverrides = Partial<{
  kind: "receive" | "consume" | "waste" | "count_adjust" | "reverse";
  quantity: number;
  reason: string | null;
  ticketId: string | null;
}>;

const movement = (stockItemId: string, overrides: MovementOverrides = {}) =>
  db.stockMovement.create({
    data: { stockItemId, kind: "receive", quantity: 750, actorId: bartender.id, ...overrides },
  });

/** Runs `fn` with the running app's privileges. */
const asApp = <T>(fn: (tx: Tx) => Promise<T>) =>
  withTx(db, async (tx) => {
    await tx.$executeRaw`SET LOCAL ROLE flamingo_app`;
    return fn(tx);
  });

describe("stock rules from init", () => {
  it("needs a reason for waste and a count's correction", async () => {
    const { id } = await item();
    await expect(movement(id, { kind: "waste", quantity: -40 })).rejects.toThrow(
      /stock_movement_reason/,
    );
    await expect(movement(id, { kind: "count_adjust", quantity: -40 })).rejects.toThrow(
      /stock_movement_reason/,
    );
    await expect(
      movement(id, { kind: "waste", quantity: -40, reason: "Dropped glass" }),
    ).resolves.toMatchObject({ quantity: -40 });
  });

  it("refuses the app's and the owner's update and delete of a movement (Wrong delivery entered)", async () => {
    const { id } = await item();
    const row = await movement(id, { quantity: 7500 });
    await expect(
      db.stockMovement.update({ where: { id: row.id }, data: { quantity: 750 } }),
    ).rejects.toThrow("StockMovement is append-only");
    await expect(db.stockMovement.delete({ where: { id: row.id } })).rejects.toThrow(
      "StockMovement is append-only",
    );
    await expect(
      asApp((tx) => tx.stockMovement.update({ where: { id: row.id }, data: { quantity: 750 } })),
    ).rejects.toThrow(/permission denied/i);
    await expect(asApp((tx) => tx.stockMovement.delete({ where: { id: row.id } }))).rejects.toThrow(
      /permission denied/i,
    );
    expect(await db.stockMovement.findUnique({ where: { id: row.id } })).toMatchObject({
      quantity: 7500,
    });
  });
});

describe("stock rules from stock", () => {
  it("gives each kind its sign (a positive consume and a receive of 0 are refused)", async () => {
    const { id } = await item();
    const { id: ticketId } = await ticket();
    await expect(movement(id, { kind: "consume", quantity: 40, ticketId })).rejects.toThrow(
      /stock_movement_sign/,
    );
    await expect(movement(id, { kind: "receive", quantity: 0 })).rejects.toThrow(
      /stock_movement_sign/,
    );
    await expect(movement(id, { kind: "receive", quantity: -1 })).rejects.toThrow(
      /stock_movement_sign/,
    );
    await expect(movement(id, { kind: "waste", quantity: 40, reason: "Spilt" })).rejects.toThrow(
      /stock_movement_sign/,
    );
    await expect(
      movement(id, { kind: "count_adjust", quantity: 0, reason: "Recount" }),
    ).rejects.toThrow(/stock_movement_sign/);
    await expect(movement(id, { kind: "reverse", quantity: -40, ticketId })).rejects.toThrow(
      /stock_movement_sign/,
    );

    await expect(movement(id, { kind: "consume", quantity: -40, ticketId })).resolves.toBeDefined();
    await expect(movement(id, { kind: "reverse", quantity: 40, ticketId })).resolves.toBeDefined();
    await expect(
      movement(id, { kind: "count_adjust", quantity: 25, reason: "Found a bottle" }),
    ).resolves.toBeDefined();
  });

  it("puts a ticket on consume and reverse rows only (a waste with a ticketId is refused)", async () => {
    const { id } = await item();
    const { id: ticketId } = await ticket();
    await expect(
      movement(id, { kind: "waste", quantity: -40, reason: "Bad pour", ticketId }),
    ).rejects.toThrow(/stock_movement_ticket/);
    await expect(movement(id, { kind: "receive", ticketId })).rejects.toThrow(
      /stock_movement_ticket/,
    );
    await expect(movement(id, { kind: "consume", quantity: -40 })).rejects.toThrow(
      /stock_movement_ticket/,
    );
    await expect(movement(id, { kind: "reverse", quantity: 40 })).rejects.toThrow(
      /stock_movement_ticket/,
    );
  });

  it("keeps a reason trimmed and 1 to 200 characters", async () => {
    const { id } = await item();
    for (const reason of ["", " ", " Spilt", "x".repeat(201)]) {
      await expect(movement(id, { kind: "waste", quantity: -1, reason })).rejects.toThrow(
        /stock_movement_reason/,
      );
    }
    await expect(
      movement(id, { kind: "waste", quantity: -1, reason: "x".repeat(200) }),
    ).resolves.toBeDefined();
    await expect(movement(id, { reason: "Weekly delivery" })).resolves.toBeDefined();
  });

  it("uses a ticket's stock item once: a second consume row fails, waste and other items pass", async () => {
    const whisky = await item();
    const gin = await item({ name: `Gin ${newId()}` });
    const { id: ticketId } = await ticket();
    await movement(whisky.id, { kind: "consume", quantity: -40, ticketId });
    await expect(
      movement(whisky.id, { kind: "consume", quantity: -40, ticketId }),
    ).rejects.toMatchObject({ code: "P2002" });
    await expect(
      movement(gin.id, { kind: "consume", quantity: -40, ticketId }),
    ).resolves.toBeDefined();
    await expect(
      movement(whisky.id, { kind: "reverse", quantity: 40, ticketId }),
    ).resolves.toBeDefined();

    const [index] = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'stock_movement_consume_once'`;
    expect(index?.indexdef).toMatch(
      /UNIQUE INDEX .*\("ticketId", "stockItemId"\) WHERE \(kind = 'consume'/,
    );
  });

  it("keeps an item's name and category trimmed and short", async () => {
    for (const name of ["", " ", " Gin", "x".repeat(81)]) {
      await expect(item({ name })).rejects.toThrow(/stock_item_texts/);
    }
    await expect(item({ name: `${newId()}`.padEnd(80, "x") })).resolves.toBeDefined();
    for (const category of ["", " Spirits", "x".repeat(41)]) {
      await expect(item({ category })).rejects.toThrow(/stock_item_texts/);
    }
    await expect(item({ category: "Spirits" })).resolves.toMatchObject({ category: "Spirits" });
    await expect(item({ category: null })).resolves.toMatchObject({ category: null });
  });

  it("takes a pack's size and name together (a pack size without a name is refused)", async () => {
    await expect(item({ packLabel: null })).rejects.toThrow(/stock_item_pack/);
    await expect(item({ packSize: null })).rejects.toThrow(/stock_item_pack/);
    await expect(item({ packSize: 0 })).rejects.toThrow(/stock_item_pack/);
    await expect(item({ packLabel: " keg" })).rejects.toThrow(/stock_item_pack/);
    await expect(item({ packLabel: "x".repeat(31) })).rejects.toThrow(/stock_item_pack/);
    await expect(item({ packSize: null, packLabel: null })).resolves.toMatchObject({
      packSize: null,
    });
    await expect(item({ packSize: 50_000, packLabel: "keg" })).resolves.toMatchObject({
      packLabel: "keg",
    });
  });

  it("holds the low level at 0 or more and the loss at 0 to 50% (a loss of 5001 is refused)", async () => {
    await expect(item({ lowAt: -1 })).rejects.toThrow(/stock_item_levels/);
    await expect(item({ lossBp: -1 })).rejects.toThrow(/stock_item_levels/);
    await expect(item({ lossBp: 5001 })).rejects.toThrow(/stock_item_levels/);
    await expect(item({ lossBp: 5000, lowAt: 0 })).resolves.toMatchObject({ lossBp: 5000 });
  });

  it("caps a recipe amount at 100,000 (a recipe of 100,001 is refused)", async () => {
    const { id: stockItemId } = await item();
    const category = await db.menuCategory.create({
      data: { name: `Bar ${newId()}`, sortOrder: 0 },
    });
    const menuItem = await db.menuItem.create({
      data: { name: `Whisky ${newId()}`, categoryId: category.id, station: "bar", sortOrder: 0 },
    });
    const serve = (name: string) =>
      db.menuServe.create({ data: { itemId: menuItem.id, name, price: 25_000, sortOrder: 0 } });
    const single = await serve("Single");
    const double = await serve("Double");
    await expect(
      db.serveComponent.create({ data: { serveId: single.id, stockItemId, quantity: 100_001 } }),
    ).rejects.toThrow(/serve_component_max/);
    await expect(
      db.serveComponent.create({ data: { serveId: single.id, stockItemId, quantity: 0 } }),
    ).rejects.toThrow(/serve_component_positive/);
    await expect(
      db.serveComponent.create({ data: { serveId: double.id, stockItemId, quantity: 100_000 } }),
    ).resolves.toMatchObject({ quantity: 100_000 });
  });

  it("adds a category, the last count and the (businessDayId, stockItemId) index", async () => {
    const counted = new Date("2026-12-13T08:00:00.000Z");
    const row = await db.stockItem.update({
      where: { id: (await item()).id },
      data: { countedAt: counted, version: { increment: 1 } },
    });
    expect(row).toMatchObject({ countedAt: counted, category: null, version: 1 });

    const [index] = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes
      WHERE indexname = 'StockMovement_businessDayId_stockItemId_idx'`;
    expect(index?.indexdef).toContain('("businessDayId", "stockItemId")');
  });
});
