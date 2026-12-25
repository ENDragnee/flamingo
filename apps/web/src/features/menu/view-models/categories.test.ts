import { describe, expect, it } from "vitest";
import type { MenuCategory } from "@/shared/pending-api/menu";
import { moveTo, possibleParents, withOrder } from "./categories";
import { orderCategories } from "./menu-admin";

const category = (id: string, sortOrder: number, parentId: string | null = null): MenuCategory => ({
  id,
  name: id,
  parentId,
  sortOrder,
  version: 0,
});
const categories = [
  category("Mains", 0),
  category("Alcohol", 1),
  category("Cocktails", 0, "Alcohol"),
  category("Beer", 1, "Alcohol"),
];
const ids = (list: readonly MenuCategory[]) => list.map(({ id }) => id);

describe("moveTo", () => {
  it("puts one where another is, going up or down", () => {
    expect(moveTo(["a", "b", "c"], "c", "a")).toEqual(["c", "a", "b"]);
    expect(moveTo(["a", "b", "c"], "a", "c")).toEqual(["b", "c", "a"]);
    expect(moveTo(["a", "b", "c"], "a", "b")).toEqual(["b", "a", "c"]);
  });

  it("changes nothing for an id that is not there", () => {
    expect(moveTo(["a", "b"], "x", "a")).toEqual(["a", "b"]);
    expect(moveTo(["a", "b"], "a", "x")).toEqual(["a", "b"]);
  });
});

describe("withOrder", () => {
  it("shows the order being saved, and moves nested categories with their parent", () => {
    const top = { parentId: null, ids: ["Alcohol", "Mains"] };
    expect(ids(orderCategories(withOrder(categories, top)))).toEqual([
      "Alcohol",
      "Cocktails",
      "Beer",
      "Mains",
    ]);
    const nested = { parentId: "Alcohol", ids: ["Beer", "Cocktails"] };
    expect(ids(orderCategories(withOrder(categories, nested)))).toEqual([
      "Mains",
      "Alcohol",
      "Beer",
      "Cocktails",
    ]);
  });
});

describe("possibleParents", () => {
  it("offers top-level categories, never itself, and none to one with its own", () => {
    expect(ids(possibleParents(categories))).toEqual(["Mains", "Alcohol"]);
    expect(ids(possibleParents(categories, "Mains"))).toEqual(["Alcohol"]);
    expect(possibleParents(categories, "Alcohol")).toEqual([]);
  });
});
