import { STOCK_MESSAGES } from "@waldo/contracts";
import {
  amountFor,
  changedFields,
  changesStationOrUnit,
  countNeeded,
  decodeStockCursor,
  encodeStockCursor,
  formatAmount,
  isLow,
  lowStockCrossing,
  lowStockTitle,
  packsOf,
  recipeErrors,
  servingsLeft,
  soldOutChange,
  soldOutReason,
  soldOutVerdict,
  stockDayLabel,
  stockItemHref,
  ticketUse,
  toUnits,
  type RecipeStockItem,
} from "@waldo/core/stock";
import { describe, expect, it } from "vitest";

/**
 * The stock domain (FEATURE-0901 task 1.4; EPIC-09/D3 to D9, D11 to D14,
 * D17): amounts with loss, servings left, the automatic sold out, packs, the
 * low-stock crossing, pack amounts, the recipe rules, the history cursor and
 * the notification's title. Pure, no database.
 */
const ITEM = "00000000-0000-4000-8000-0000000000a1";
const OTHER = "00000000-0000-4000-8000-0000000000a2";

describe("amounts (D3)", () => {
  it("adds the item's loss and rounds up: one pint at 12% is 560 ml", () => {
    expect(amountFor(500, 1, 1200)).toBe(560);
    expect(amountFor(330, 1, 0)).toBe(330);
    // Rounded once per line, not per serving: three 25 ml shots at 3% are 78 ml, not 3 × 26.
    expect(amountFor(25, 3, 300)).toBe(78);
  });

  it("two Firfir are 4 injera, 20 g berbere and 40 g niter kibbeh", () => {
    const components = [
      { serveId: "firfir", stockItemId: "injera", quantity: 2, lossBp: 0 },
      { serveId: "firfir", stockItemId: "berbere", quantity: 10, lossBp: 0 },
      { serveId: "firfir", stockItemId: "kibbeh", quantity: 20, lossBp: 0 },
    ];
    expect(ticketUse([{ serveId: "firfir", quantity: 2 }], components)).toEqual([
      { stockItemId: "injera", amount: 4 },
      { stockItemId: "berbere", amount: 20 },
      { stockItemId: "kibbeh", amount: 40 },
    ]);
  });

  it("sums a stock item over a ticket's lines, each line rounded on its own, and skips untracked serves", () => {
    const components = [
      { serveId: "single", stockItemId: "whisky", quantity: 40, lossBp: 250 },
      { serveId: "double", stockItemId: "whisky", quantity: 80, lossBp: 250 },
    ];
    expect(
      ticketUse(
        [
          { serveId: "single", quantity: 1 },
          { serveId: "double", quantity: 1 },
          { serveId: "soda", quantity: 4 },
        ],
        components,
      ),
    ).toEqual([{ stockItemId: "whisky", amount: 41 + 82 }]);
    expect(ticketUse([{ serveId: "soda", quantity: 1 }], components)).toEqual([]);
  });
});

describe("servings left (D4)", () => {
  const whisky = (quantity: number, onHand: number) => ({
    stockItemId: ITEM,
    quantity,
    lossBp: 0,
    onHand,
  });

  it("200 ml gives 5 left of a 40 ml single and 2 left of an 80 ml double", () => {
    expect(servingsLeft([whisky(40, 200)])).toBe(5);
    expect(servingsLeft([whisky(80, 200)])).toBe(2);
  });

  it("−20 ml gives 0 left", () => {
    expect(servingsLeft([whisky(40, -20)])).toBe(0);
  });

  it("is the fewest any component allows, and null for a serve with no components", () => {
    expect(
      servingsLeft([
        whisky(40, 200),
        { stockItemId: OTHER, quantity: 200, lossBp: 0, onHand: 500 },
      ]),
    ).toBe(2);
    expect(servingsLeft([])).toBeNull();
  });
});

describe("the automatic sold out (D5)", () => {
  it("sells out an item only when tracking is on and every live serve is tracked with none left", () => {
    expect(soldOutVerdict(true, [0, 0])).toBe("out_of_stock");
    expect(soldOutVerdict(true, [0, 3])).toBeNull();
    expect(soldOutVerdict(false, [0, 0])).toBeNull();
    expect(soldOutVerdict(true, [])).toBeNull();
  });

  it("never sells out an item with an untracked serve", () => {
    expect(soldOutVerdict(true, [0, null])).toBeNull();
    expect(soldOutVerdict(true, [null])).toBeNull();
  });

  it("changes a stock reason both ways and never a manual one", () => {
    expect(soldOutChange(null, "out_of_stock")).toBe(true);
    expect(soldOutChange("out_of_stock", null)).toBe(false);
    expect(soldOutChange("out_of_stock", "out_of_stock")).toBeNull();
    expect(soldOutChange(null, null)).toBeNull();
    expect(soldOutChange("manual", null)).toBeNull();
    expect(soldOutChange("manual", "out_of_stock")).toBeNull();
  });

  it("names what ran out or came back", () => {
    expect(soldOutReason(true, ["Campari"])).toBe("Stock ran out: Campari");
    expect(soldOutReason(false, ["Campari", "Gin"])).toBe("Stock is back: Campari, Gin");
  });
});

describe("packs (D6) and pack amounts (D13)", () => {
  it("4,160 ml of a 750 ml bottle is 5 bottles and 410 ml", () => {
    expect(packsOf(4160, 750)).toEqual({ whole: 5, rest: 410 });
  });

  it("has no packs with no pack size or below zero", () => {
    expect(packsOf(4160, null)).toBeNull();
    expect(packsOf(-20, 750)).toBeNull();
  });

  it("turns packs into base units, and refuses packs with no pack size", () => {
    expect(toUnits({ quantity: 2, in: "packs" }, 30_000)).toBe(60_000);
    expect(toUnits({ quantity: 750, in: "units" }, null)).toBe(750);
    expect(toUnits({ quantity: 2, in: "packs" }, null)).toBeNull();
  });
});

describe("low stock (D7, D8, D17)", () => {
  it("30,200 to 29,640 under a 30,000 level is a crossing and 29,640 to 29,000 is not", () => {
    expect(lowStockCrossing(30_200, 29_640, 30_000)).toBe("down");
    expect(lowStockCrossing(29_640, 29_000, 30_000)).toBeNull();
  });

  it("crosses back up above the level, and is low at the level itself", () => {
    expect(lowStockCrossing(29_000, 59_000, 30_000)).toBe("up");
    expect(lowStockCrossing(30_200, 30_000, 30_000)).toBe("down");
    expect(isLow(30_000, 30_000)).toBe(true);
    expect(isLow(30_001, 30_000)).toBe(false);
  });

  it("needs a count only below zero", () => {
    expect(countNeeded(-1)).toBe(true);
    expect(countNeeded(0)).toBe(false);
  });

  it("titles the notification with the amount left, and opens the item's sheet", () => {
    expect(lowStockTitle("Habesha draft", 29_640, "ml")).toBe(
      "Low stock: Habesha draft, 29,640 ml left",
    );
    expect(formatAmount(1, "piece")).toBe("1 piece");
    expect(formatAmount(12, "piece")).toBe("12 pieces");
    expect(stockItemHref(ITEM)).toBe(`/stock?item=${ITEM}`);
  });
});

describe("the recipe rules (D9)", () => {
  const items = new Map<string, RecipeStockItem>([
    ["gin", { id: "gin", name: "Gin", station: "bar", archivedAt: null }],
    ["tonic", { id: "tonic", name: "Tonic", station: "bar", archivedAt: new Date() }],
    ["injera", { id: "injera", name: "Injera", station: "kitchen", archivedAt: null }],
  ]);

  it("accepts live stock items of the item's station, each once", () => {
    expect(recipeErrors("bar", [{ stockItemId: "gin" }], items)).toEqual([]);
  });

  it("refuses an unknown, a repeated, an archived and another station's stock item, each on its own field", () => {
    const errors = recipeErrors(
      "bar",
      [
        { stockItemId: "gin" },
        { stockItemId: "missing" },
        { stockItemId: "gin" },
        { stockItemId: "tonic" },
        { stockItemId: "injera" },
      ],
      items,
    );
    expect(errors.map((error) => error.field)).toEqual([
      "components.1.stockItemId",
      "components.2.stockItemId",
      "components.3.stockItemId",
      "components.4.stockItemId",
    ]);
    expect(errors[0]!.messages).toEqual([STOCK_MESSAGES.componentItem]);
    expect(errors[3]!.messages[0]).toBe(
      "Injera is kitchen stock; a bar drink can only use bar stock",
    );
  });
});

describe("the item rules (D12)", () => {
  it("sees a station or unit change, and lists the fields that changed", () => {
    expect(changesStationOrUnit({ station: "bar", unit: "ml" }, { unit: "ml" })).toBe(false);
    expect(changesStationOrUnit({ station: "bar", unit: "ml" }, { station: "kitchen" })).toBe(true);
    const before = {
      name: "Gin",
      station: "bar" as const,
      category: null,
      unit: "ml" as const,
      packSize: 750,
      packLabel: "bottle",
      lowAt: 1500,
      lossBp: 0,
    };
    expect(changedFields(before, { lowAt: 1500, lossBp: 300 })).toEqual({
      before: { lossBp: 0 },
      after: { lossBp: 300 },
    });
  });
});

describe("the history cursor (D14)", () => {
  const key = { at: new Date("2026-12-13T20:15:00.000Z"), id: "1234" };

  it("reads back what it wrote", () => {
    expect(decodeStockCursor(ITEM, encodeStockCursor(ITEM, key))).toEqual(key);
  });

  it("refuses a foreign cursor: another item's, another list's, or not a cursor", () => {
    expect(decodeStockCursor(OTHER, encodeStockCursor(ITEM, key))).toBeNull();
    const requests = Buffer.from(JSON.stringify({ k: "requests", at: key.at, id: "1" })).toString(
      "base64url",
    );
    expect(decodeStockCursor(ITEM, requests)).toBeNull();
    expect(decodeStockCursor(ITEM, "not a cursor!")).toBeNull();
    const badId = Buffer.from(
      JSON.stringify({ k: "stock-history", item: ITEM, at: key.at, id: "12a" }),
    ).toString("base64url");
    expect(decodeStockCursor(ITEM, badId)).toBeNull();
  });
});

describe("the screen's day (D11)", () => {
  it("is the open day's date, or a closed day's with a note", () => {
    expect(stockDayLabel({ businessDate: "2026-12-13", open: true })).toBe("13 Dec");
    expect(stockDayLabel({ businessDate: "2026-12-13", open: false })).toMatch(/^13 Dec/);
    expect(stockDayLabel(null)).toBeNull();
  });
});
