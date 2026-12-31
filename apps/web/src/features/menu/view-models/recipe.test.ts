import type { RecipeComponent, StockItem } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  amountLabel,
  componentDrafts,
  emptyComponent,
  readRecipe,
  recipeChanged,
  servingsLeftText,
  stockChoices,
  withStockItem,
} from "./recipe";

const component = (id: string, change: Partial<RecipeComponent> = {}): RecipeComponent => ({
  stockItemId: id,
  name: `Stock ${id}`,
  unit: "ml",
  archived: false,
  quantity: 40,
  ...change,
});

const stock = (id: string, change: Partial<StockItem> = {}) =>
  ({ id, name: `Stock ${id}`, unit: "ml", archivedAt: null, ...change }) as StockItem;

describe("readRecipe", () => {
  const read = (quantity: string) =>
    readRecipe([{ ...componentDrafts([component("a")])[0]!, quantity }]);

  it("reads whole amounts from 1 to 100,000", () => {
    expect(read("40")).toEqual({ components: [{ stockItemId: "a", quantity: 40 }] });
    expect(read(" 100,000 ")).toEqual({ components: [{ stockItemId: "a", quantity: 100_000 }] });
    expect(readRecipe([])).toEqual({ components: [] });
  });

  it.each(["", "0", "2.5", "-1", "100001", "forty"])("refuses the amount %j", (typed) => {
    expect(read(typed)).toEqual({
      problems: { "components.0.quantity": "Enter the amount as a whole number from 1 to 100,000" },
    });
  });

  it("asks for the stock item, at its own row", () => {
    const rows = [
      ...componentDrafts([component("a")]),
      { ...emptyComponent("added-0"), quantity: "5" },
    ];
    expect(readRecipe(rows)).toEqual({
      problems: { "components.1.stockItemId": "Choose a stock item from the list" },
    });
  });
});

describe("recipeChanged", () => {
  const saved = [component("a"), component("b")];

  it("sees no change in another order or another way to write the amount", () => {
    const [a, b] = componentDrafts(saved);
    expect(recipeChanged([b!, { ...a!, quantity: " 40" }], saved)).toBe(false);
  });

  it("sees a new amount, a removed row and an unfinished one", () => {
    const [a, b] = componentDrafts(saved);
    expect(recipeChanged([a!, { ...b!, quantity: "80" }], saved)).toBe(true);
    expect(recipeChanged([a!], saved)).toBe(true);
    expect(recipeChanged([a!, b!, emptyComponent("added-0")], saved)).toBe(true);
  });
});

describe("choosing a stock item", () => {
  it("keeps the amount in the same unit, and clears it in another", () => {
    const typed = { ...emptyComponent("added-0"), quantity: "40" };
    const whisky = withStockItem(typed, stock("a"));
    expect(whisky).toMatchObject({ stockItemId: "a", unit: "ml", quantity: "40" });
    expect(withStockItem(whisky, stock("b")).quantity).toBe("40");
    expect(withStockItem(whisky, stock("c", { unit: "piece" })).quantity).toBe("");
  });

  it("offers the stock by name, and still the row's own when it is no longer listed", () => {
    const items = [stock("b", { name: "Campari" }), stock("a", { name: "Areke" })];
    const names = (row: Parameters<typeof stockChoices>[0]) =>
      stockChoices(row, items).map(({ label }) => label);
    expect(names(emptyComponent("added-0"))).toEqual(["Areke", "Campari"]);
    const [gone] = componentDrafts([component("z", { name: "Hennessy", archived: true })]);
    expect(names(gone!)).toEqual(["Hennessy (archived)", "Areke", "Campari"]);
  });
});

it("says the unit and the servings left", () => {
  expect(amountLabel("piece")).toBe("Amount (pieces)");
  expect(amountLabel("g")).toBe("Amount (g)");
  expect(amountLabel(null)).toBe("Amount");
  expect(servingsLeftText(null)).toBeNull();
  expect(servingsLeftText(0)).toBe("0 servings left");
  expect(servingsLeftText(1)).toBe("1 serving left");
});
