import type { PublicMenu, PublicMenuItem } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import { ALL, categoryChoices, chosenCategories, onlyPrice } from "./menu";

const menu: PublicMenu = {
  categories: [
    {
      id: "drinks",
      name: "Drinks",
      items: [],
      children: [{ id: "beer", name: "Beer", items: [] }],
    },
    { id: "food", name: "Food", items: [], children: [] },
  ],
};

it("offers everything, then each top-level category in menu order", () => {
  expect(categoryChoices(menu)).toEqual([
    { value: ALL, label: "All" },
    { value: "drinks", label: "Drinks" },
    { value: "food", label: "Food" },
  ]);
});

it("shows the chosen category, with those inside it", () => {
  expect(chosenCategories(menu, ALL)).toEqual(menu.categories);
  expect(chosenCategories(menu, "drinks")).toEqual([menu.categories[0]]);
});

describe("onlyPrice", () => {
  const item = (...serves: PublicMenuItem["serves"]) =>
    ({ serves }) as Pick<PublicMenuItem, "serves"> as PublicMenuItem;

  it("is the price of an item admin gave just one", () => {
    expect(onlyPrice(item({ name: "Regular", price: 48_000 }))).toBe(48_000);
  });

  it("is nothing when the serves need naming", () => {
    const [glass, bottle] = [
      { name: "Glass", price: 12_000 },
      { name: "Bottle", price: 60_000 },
    ];
    expect(onlyPrice(item(glass!, bottle!))).toBeNull();
    expect(onlyPrice(item(bottle!))).toBeNull();
  });
});
