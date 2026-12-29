import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTION_GROUPS,
  AUDIT_ACTIONS,
  countStockSchema,
  createStockItemSchema,
  fillStockMessage,
  realtimeEventSchema,
  receiveStockSchema,
  setRecipeSchema,
  STOCK_CONFLICT_REASONS,
  STOCK_MESSAGES,
  stockItemListQuerySchema,
  stockMovementQuerySchema,
  updateStockItemSchema,
  wasteStockSchema,
} from "./index";

/** The stock contracts (FEATURE-0901 task 1.3; EPIC-09/D12 to D15, D17, D18). */

const ID = "0194f5a0-0000-7000-8000-000000000001";

/** Each issue as `field: message`. */
const issuesOf = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) => result.error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) ?? [];

const whisky = { name: "Johnnie Walker Black", station: "bar", unit: "ml" } as const;

describe("createStockItemSchema", () => {
  it("adds a spirit in ml with a 750 ml bottle, no loss and no level", () => {
    expect(
      createStockItemSchema.parse({
        ...whisky,
        name: "  Johnnie Walker Black ",
        category: "Spirits",
        packSize: 750,
        packLabel: "bottle",
      }),
    ).toEqual({
      ...whisky,
      category: "Spirits",
      packSize: 750,
      packLabel: "bottle",
      lowAt: 0,
      lossBp: 0,
    });
  });

  it("reads lossPercent 12 as lossBp 1200, and 12.5 as 1250", () => {
    expect(createStockItemSchema.parse({ ...whisky, lossPercent: 12 })).toMatchObject({
      lossBp: 1200,
    });
    expect(createStockItemSchema.parse({ ...whisky, lossPercent: 12.5 })).not.toHaveProperty(
      "lossPercent",
    );
    expect(createStockItemSchema.parse({ ...whisky, lossPercent: 12.34 }).lossBp).toBe(1234);
  });

  it("gives D12's messages: a pack size without a name, a loss of 12.345, a name of 81 characters", () => {
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, packSize: 750 }))).toEqual([
      `packLabel: ${STOCK_MESSAGES.packTogether}`,
    ]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, packLabel: "bottle" }))).toEqual([
      `packSize: ${STOCK_MESSAGES.packTogether}`,
    ]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, lossPercent: 12.345 }))).toEqual([
      "lossPercent: Loss is a percentage from 0 to 50",
    ]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, lossPercent: 51 }))).toEqual([
      "lossPercent: Loss is a percentage from 0 to 50",
    ]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, name: "x".repeat(81) }))).toEqual([
      "name: Keep the name under 80 characters",
    ]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, name: "  " }))).toEqual([
      "name: Enter a name",
    ]);
  });

  it("names the unit in the pack and level messages", () => {
    expect(
      issuesOf(
        createStockItemSchema.safeParse({ ...whisky, unit: "g", packSize: 0, packLabel: "sack" }),
      ),
    ).toEqual(["packSize: A pack holds at least 1 g"]);
    expect(issuesOf(createStockItemSchema.safeParse({ ...whisky, lowAt: 2.5 }))).toEqual([
      "lowAt: Enter the low-stock level as a whole number of ml",
    ]);
    expect(
      issuesOf(createStockItemSchema.safeParse({ name: "Injera", station: "lounge", unit: "kg" })),
    ).toEqual(["station: Choose the bar or the kitchen", "unit: Choose ml, g or piece"]);
    expect(
      issuesOf(createStockItemSchema.safeParse({ ...whisky, category: "x".repeat(41) })),
    ).toEqual(["category: Keep the category under 40 characters"]);
  });

  it("reads a blank category or pack name as none", () => {
    expect(createStockItemSchema.parse({ ...whisky, category: "  " })).toMatchObject({
      category: null,
    });
  });
});

describe("updateStockItemSchema", () => {
  it("changes only the fields sent, with the version, and reads the loss as lossBp", () => {
    expect(updateStockItemSchema.parse({ version: 3, lossPercent: 12 })).toEqual({
      version: 3,
      lossBp: 1200,
    });
    expect(updateStockItemSchema.parse({ version: 0, packSize: null, packLabel: null })).toEqual({
      version: 0,
      packSize: null,
      packLabel: null,
    });
  });

  it("takes the pack's size and name together, and refuses a missing version", () => {
    expect(issuesOf(updateStockItemSchema.safeParse({ version: 1, packSize: 750 }))).toEqual([
      `packLabel: ${STOCK_MESSAGES.packTogether}`,
    ]);
    expect(
      issuesOf(updateStockItemSchema.safeParse({ lowAt: 10 })).map((i) => i.split(":")[0]),
    ).toEqual(["version"]);
  });
});

describe("amounts, waste and counts (D13)", () => {
  it("takes 1 to 100,000 packs or 1 to 100,000,000 units", () => {
    expect(receiveStockSchema.parse({ quantity: 2, in: "packs", note: "  " })).toEqual({
      quantity: 2,
      in: "packs",
    });
    expect(issuesOf(receiveStockSchema.safeParse({ quantity: 100_001, in: "packs" }))).toEqual([
      `quantity: ${STOCK_MESSAGES.packsQuantity}`,
    ]);
    expect(issuesOf(receiveStockSchema.safeParse({ quantity: 0, in: "units" }))).toEqual([
      `quantity: ${STOCK_MESSAGES.unitsQuantity}`,
    ]);
    expect(receiveStockSchema.safeParse({ quantity: 100_000_000, in: "units" }).success).toBe(true);
    expect(issuesOf(receiveStockSchema.safeParse({ quantity: 1, in: "crates" }))).toEqual([
      "in: Choose units or packs",
    ]);
  });

  it("refuses waste with a blank reason", () => {
    expect(
      issuesOf(wasteStockSchema.safeParse({ quantity: 40, in: "units", reason: "  " })),
    ).toEqual(["reason: Enter why it was wasted"]);
    expect(issuesOf(wasteStockSchema.safeParse({ quantity: 40, in: "units" }))).toEqual([
      "reason: Enter why it was wasted",
    ]);
    expect(
      wasteStockSchema.parse({ quantity: 40, in: "units", reason: " Dropped glass " }),
    ).toMatchObject({ reason: "Dropped glass" });
  });

  it("takes a count of 0 or more with the amount it started from", () => {
    expect(countStockSchema.parse({ counted: 0, onHandSeen: -20 })).toEqual({
      counted: 0,
      onHandSeen: -20,
    });
    expect(issuesOf(countStockSchema.safeParse({ counted: -1, onHandSeen: 0 }))).toEqual([
      `counted: ${STOCK_MESSAGES.counted}`,
    ]);
  });
});

describe("queries", () => {
  it("reads archived as a boolean and kinds as a list, refusing an unknown kind", () => {
    expect(stockItemListQuerySchema.parse({})).toEqual({ archived: false });
    expect(stockItemListQuerySchema.parse({ archived: "true", station: "bar" })).toEqual({
      archived: true,
      station: "bar",
    });
    expect(stockMovementQuerySchema.parse({ kinds: "waste,count_adjust,waste" })).toEqual({
      kinds: ["waste", "count_adjust"],
    });
    expect(issuesOf(stockMovementQuerySchema.safeParse({ kinds: "waste,spill" }))).toEqual([
      `kinds: ${STOCK_MESSAGES.kinds}`,
    ]);
  });
});

describe("setRecipeSchema", () => {
  it("takes up to 20 components of 1 to 100,000 base units", () => {
    expect(
      setRecipeSchema.parse({ version: 0, components: [{ stockItemId: ID, quantity: 40 }] }),
    ).toEqual({ version: 0, components: [{ stockItemId: ID, quantity: 40 }] });
    expect(setRecipeSchema.parse({ version: 0, components: [] }).components).toEqual([]);
    expect(
      issuesOf(
        setRecipeSchema.safeParse({
          version: 0,
          components: [{ stockItemId: ID, quantity: 100_001 }],
        }),
      ),
    ).toEqual([`components.0.quantity: ${STOCK_MESSAGES.componentQuantity}`]);
    expect(
      issuesOf(
        setRecipeSchema.safeParse({
          version: 0,
          components: Array.from({ length: 21 }, () => ({ stockItemId: ID, quantity: 1 })),
        }),
      ),
    ).toEqual([`components: ${STOCK_MESSAGES.tooManyComponents}`]);
    expect(
      issuesOf(
        setRecipeSchema.safeParse({ version: 0, components: [{ stockItemId: "x", quantity: 1 }] }),
      ),
    ).toEqual([`components.0.stockItemId: ${STOCK_MESSAGES.componentItem}`]);
  });
});

describe("vocabulary", () => {
  it("fills a message's names and leaves unknown ones", () => {
    expect(fillStockMessage("lowStockTitle", { name: "Habesha draft", left: "29,640 ml" })).toBe(
      "Low stock: Habesha draft, 29,640 ml left",
    );
    expect(fillStockMessage("noneLeft", { item: "Campari" })).toBe(
      "Campari, {serve}: none left in stock",
    );
  });

  it("names every conflict reason of D15", () => {
    expect(STOCK_CONFLICT_REASONS).toEqual([
      "name_taken",
      "in_use",
      "in_recipes",
      "archived",
      "moved_since_read",
      "serve_retired",
      "none_left",
    ]);
  });

  it("adds `stock.changed` with an id only", () => {
    expect(realtimeEventSchema.parse({ type: "stock.changed", id: ID })).toEqual({
      type: "stock.changed",
      id: ID,
    });
  });

  it("adds D18's audit actions to the stock group, each action in exactly one group", () => {
    const added = [
      "stock.item-created",
      "stock.item-changed",
      "stock.item-archived",
      "stock.item-restored",
      "stock.received",
      "stock.wasted",
      "stock.count-corrected",
    ] as const;
    for (const action of added) expect(AUDIT_ACTIONS).toContain(action);
    expect(AUDIT_ACTION_GROUPS.stock).toEqual(added);
    // The recipe and the automatic sold out stay in `menu`.
    for (const action of ["menu.recipe-changed", "menu.sold-out", "menu.available"] as const) {
      expect(AUDIT_ACTION_GROUPS.menu).toContain(action);
    }
    const grouped = Object.values(AUDIT_ACTION_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...AUDIT_ACTIONS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});
