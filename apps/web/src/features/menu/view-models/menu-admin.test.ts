import { describe, expect, it } from "vitest";
import type { MenuCategory, MenuItem } from "@waldo/api-client";
import { itemStatus, menuSections, orderCategories, servePrices } from "./menu-admin";

const category = (id: string, sortOrder: number, parentId: string | null = null): MenuCategory => ({
  id,
  name: id,
  parentId,
  sortOrder,
  version: 0,
});
const item = (name: string, categoryId: string, over: Partial<MenuItem> = {}): MenuItem => ({
  id: name,
  categoryId,
  name,
  description: null,
  station: "bar",
  tags: [],
  sortOrder: 0,
  soldOutReason: null,
  hiddenAt: null,
  serves: [
    { id: `${name}-1`, name: "Regular", price: 35000, sortOrder: 0, retiredAt: null, version: 0 },
  ],
  version: 0,
  ...over,
});

const categories = [
  category("Spirits", 1, "Alcohol"),
  category("Mains", 1),
  category("Cocktails", 0, "Alcohol"),
  category("Alcohol", 0),
];
const items = [
  item("Tibs", "Mains", { tags: ["Spicy"] }),
  item("Mojito", "Cocktails", { description: "Rum, lime and mint" }),
  item("Areke", "Spirits"),
];
const names = (search: string, categoryId: string | null = null) =>
  menuSections(categories, items, { search, categoryId }).map((section) => [
    section.name,
    ...section.items.map(({ name }) => name),
  ]);

describe("orderCategories", () => {
  it("puts each category's own categories right after it", () => {
    expect(orderCategories(categories).map(({ id }) => id)).toEqual([
      "Alcohol",
      "Cocktails",
      "Spirits",
      "Mains",
    ]);
  });
});

describe("menuSections", () => {
  it("lists items under their categories in menu order, without empty ones", () => {
    expect(names("")).toEqual([
      ["Cocktails", "Mojito"],
      ["Spirits", "Areke"],
      ["Mains", "Tibs"],
    ]);
  });

  it("includes the categories inside the chosen one", () => {
    expect(names("", "Alcohol").map(([name]) => name)).toEqual(["Cocktails", "Spirits"]);
    expect(names("", "Spirits")).toEqual([["Spirits", "Areke"]]);
  });

  it("finds words in the name, description and tags, in any case", () => {
    expect(names("MINT moj")).toEqual([["Cocktails", "Mojito"]]);
    expect(names("spicy")).toEqual([["Mains", "Tibs"]]);
    expect(names("spicy", "Alcohol")).toEqual([]);
  });

  it("sorts items by their order, then name", () => {
    const beers = [item("B", "Mains"), item("C", "Mains"), item("A", "Mains", { sortOrder: 1 })];
    const [section] = menuSections(categories, beers, { search: "", categoryId: null });
    expect(section?.items.map(({ name }) => name)).toEqual(["B", "C", "A"]);
  });
});

describe("servePrices", () => {
  it("hides the name of a lone Regular serve, names several, and leaves out retired ones", () => {
    expect(servePrices(item("Mojito", "Cocktails"))).toMatchObject([{ name: null, price: 35000 }]);
    const serves = [
      { id: "2", name: "Double", price: 48000, sortOrder: 1, retiredAt: null, version: 0 },
      {
        id: "3",
        name: "Shot",
        price: 9000,
        sortOrder: 2,
        retiredAt: "2026-12-01T08:00:00Z",
        version: 1,
      },
      { id: "1", name: "Single", price: 25000, sortOrder: 0, retiredAt: null, version: 0 },
    ];
    expect(servePrices(item("Whisky", "Spirits", { serves })).map(({ name }) => name)).toEqual([
      "Single",
      "Double",
    ]);
  });
});

describe("itemStatus", () => {
  it("tells sold out, out of stock and hidden apart", () => {
    const status = (over: Partial<MenuItem>) => itemStatus(item("x", "Mains", over)).label;
    expect(status({})).toBe("Available");
    expect(status({ soldOutReason: "manual" })).toBe("Sold out");
    expect(status({ soldOutReason: "out_of_stock" })).toBe("Out of stock");
    expect(status({ soldOutReason: "manual", hiddenAt: "2026-12-01" })).toBe("Hidden");
  });
});
