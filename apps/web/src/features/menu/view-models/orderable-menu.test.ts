import type { OrderableItem, OrderableMenu } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  findOrderable,
  itemQuantity,
  lowestPrice,
  orderableCategories,
  serveLabel,
} from "./orderable-menu";

const item = (name: string, prices: Record<string, number> = { Regular: 100 }): OrderableItem => ({
  id: name,
  name,
  description: null,
  station: "bar",
  tags: [],
  soldOut: false,
  serves: Object.entries(prices).map(([serve, price]) => ({
    id: `${name}-${serve}`,
    name: serve,
    price,
  })),
});

const wine = item("Red", { Glass: 280, Bottle: 1350 });
const tej = item("Tej");
const menu: OrderableMenu = {
  categories: [
    {
      id: "drinks",
      name: "Drinks",
      items: [tej],
      children: [
        { id: "wine", name: "Wine", items: [wine] },
        { id: "beer", name: "Beer", items: [] },
      ],
    },
    { id: "food", name: "Food", items: [], children: [] },
  ],
};
const found = (search: string, categoryId: string | null) =>
  findOrderable(menu, { search, categoryId }).map(({ name, items }) => [
    name,
    ...items.map((each) => each.name),
  ]);

describe("the orderable menu", () => {
  it("offers only the categories with something to order", () => {
    expect(orderableCategories(menu).map(({ name }) => name)).toEqual(["Drinks", "Wine"]);
  });

  it("finds a category's items with those inside it", () => {
    expect(found("", null)).toEqual([
      ["Drinks", "Tej"],
      ["Wine", "Red"],
    ]);
    expect(found("", "drinks")).toHaveLength(2);
    expect(found("", "wine")).toEqual([["Wine", "Red"]]);
    expect(found(" tej ", null)).toEqual([["Drinks", "Tej"]]);
  });

  it("names a serve only when there is something to tell apart", () => {
    expect(serveLabel(tej, tej.serves[0]!)).toBe("Tej");
    expect(serveLabel(wine, wine.serves[1]!)).toBe("Red, Bottle");
  });

  it("counts an item over its serves, and finds its lowest price", () => {
    expect(itemQuantity(wine, { "Red-Glass": 2, "Red-Bottle": 1, "Tej-Regular": 4 })).toBe(3);
    expect(lowestPrice(wine)).toBe(280);
  });
});
