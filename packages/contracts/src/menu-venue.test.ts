import { describe, expect, it } from "vitest";
import {
  assignWaiterSchema,
  createDiningTableSchema,
  createMenuCategorySchema,
  createMenuItemSchema,
  MAX_PRICE_SANTIM,
  priceSchema,
  realtimeEventSchema,
  reorderMenuCategoriesSchema,
  updateMenuServeSchema,
} from "./index";

const CATEGORY = "0194f5a0-0000-7000-8000-000000000001";
const SECTION = "0194f5a0-0000-7000-8000-000000000002";

const mojito = { categoryId: CATEGORY, name: "Mojito", station: "bar" };

describe("prices", () => {
  it("accepts whole santim above zero and refuses zero, negatives and fractions", () => {
    expect(priceSchema.parse(35_000)).toBe(35_000);
    expect(priceSchema.parse(MAX_PRICE_SANTIM)).toBe(MAX_PRICE_SANTIM);
    for (const price of [0, -100, 35_050.5, MAX_PRICE_SANTIM + 1, "35000"]) {
      expect(priceSchema.safeParse(price).success).toBe(false);
    }
  });

  it("are checked on a serve's price change too", () => {
    expect(updateMenuServeSchema.safeParse({ name: "Single", price: 0, version: 0 }).success).toBe(
      false,
    );
  });
});

describe("createMenuItemSchema", () => {
  it("takes a price alone, or serves", () => {
    expect(createMenuItemSchema.parse({ ...mojito, price: 35_000 })).toMatchObject({
      price: 35_000,
      tags: [],
    });
    const whisky = {
      ...mojito,
      name: "Johnnie Walker Black",
      serves: [
        { name: "Single", price: 25_000 },
        { name: "Double", price: 48_000 },
        { name: "Bottle", price: 520_000 },
      ],
    };
    expect(createMenuItemSchema.parse(whisky).serves).toHaveLength(3);
  });

  it("refuses an item with no price, with both, without a station, or with a serve twice", () => {
    const issues = (input: object) =>
      createMenuItemSchema.safeParse(input).error?.issues.map(({ path, message }) => ({
        path: path.join("."),
        message,
      }));
    expect(issues(mojito)).toEqual([{ path: "price", message: "Enter a price" }]);
    expect(issues({ ...mojito, price: 1, serves: [{ name: "Single", price: 1 }] })).toEqual([
      { path: "price", message: "Give a price or serves, not both" },
    ]);
    expect(issues({ ...mojito, station: undefined, price: 1 })).toEqual([
      { path: "station", message: "Choose a station" },
    ]);
    const twice = [
      { name: "Single", price: 1 },
      { name: "single", price: 2 },
    ];
    expect(issues({ ...mojito, serves: twice })).toEqual([
      { path: "serves.1.name", message: "Already listed" },
    ]);
  });

  it("refuses an id that is not a UUID", () => {
    expect(createMenuItemSchema.safeParse({ ...mojito, categoryId: "7", price: 1 }).success).toBe(
      false,
    );
  });
});

describe("categories", () => {
  it("are top-level unless given a parent", () => {
    expect(createMenuCategorySchema.parse({ name: " Cocktails " })).toEqual({
      name: "Cocktails",
      parentId: null,
    });
  });

  it("refuse a reorder that names a category twice", () => {
    expect(reorderMenuCategoriesSchema.safeParse({ ids: [CATEGORY, CATEGORY] }).success).toBe(
      false,
    );
  });
});

describe("tables", () => {
  it("need at least one seat", () => {
    const table = { label: "V1", sectionId: SECTION };
    expect(createDiningTableSchema.safeParse({ ...table, seats: 4 }).success).toBe(true);
    expect(createDiningTableSchema.safeParse({ ...table, seats: 0 }).success).toBe(false);
  });

  it("are unassigned with a null waiter", () => {
    expect(assignWaiterSchema.parse({ waiterId: null, version: 3 })).toEqual({
      waiterId: null,
      version: 3,
    });
  });
});

describe("live updates", () => {
  it("carry menu and venue changes as signals", () => {
    for (const type of ["menu.changed", "venue.changed"]) {
      expect(realtimeEventSchema.parse({ type, id: CATEGORY })).toEqual({ type, id: CATEGORY });
    }
  });
});
