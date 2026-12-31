import { describe, expect, it } from "vitest";
import { stockOf } from "../testing/stock-api";
import {
  isItemChanged,
  itemChanges,
  itemDraft,
  newItemDraft,
  readItem,
  savedMeanwhileText,
  type ItemDraft,
} from "./item-form";

const NEW: ItemDraft = {
  ...newItemDraft("bar"),
  name: " Johnnie Walker Black ",
  unit: "ml",
  packSize: "750",
  packLabel: "bottle",
  lowAt: "1,500",
};

describe("reading the item form", () => {
  it("reads a new item, with no category and no loss (Add a spirit)", () => {
    expect(readItem(NEW).details).toEqual({
      name: "Johnnie Walker Black",
      station: "bar",
      category: null,
      unit: "ml",
      packSize: 750,
      packLabel: "bottle",
      lowAt: 1_500,
      lossPercent: 0,
    });
  });

  it("asks for a name and a unit", () => {
    expect(readItem(newItemDraft("kitchen")).problems).toEqual({
      name: "Enter a name",
      unit: "Choose ml, g or piece",
    });
  });

  it.each<[string, Partial<ItemDraft>, Record<string, string>]>([
    [
      "a pack with no size",
      { packSize: "" },
      { packSize: "Enter the pack's size and name together" },
    ],
    [
      "a size with no pack",
      { packLabel: " " },
      { packLabel: "Enter the pack's size and name together" },
    ],
    ["an empty pack", { packSize: "0" }, { packSize: "A pack holds at least 1 ml" }],
    [
      "a low level of 1.5",
      { lowAt: "1.5" },
      { lowAt: "Enter the low-stock level as a whole number of ml" },
    ],
    [
      "a loss over 50",
      { lossPercent: "50.01" },
      { lossPercent: "Loss is a percentage from 0 to 50" },
    ],
    [
      "a loss of three decimals",
      { lossPercent: "1.234" },
      { lossPercent: "Loss is a percentage from 0 to 50" },
    ],
  ])("refuses %s", (_case, over, problems) => {
    expect(readItem({ ...NEW, ...over }).problems).toEqual(problems);
  });
});

describe("editing", () => {
  const saved = stockOf("Campari", { version: 3, lossPercent: 2.5 });
  const details = (over: Partial<ItemDraft>) => readItem({ ...itemDraft(saved), ...over }).details!;

  it("sends only what changed, and a pack's size and name together", () => {
    expect(itemChanges(details({ lowAt: "900" }), saved)).toEqual({ version: 3, lowAt: 900 });
    expect(itemChanges(details({ packSize: "1000" }), saved)).toEqual({
      version: 3,
      packSize: 1_000,
      packLabel: "bottle",
    });
    expect(itemChanges(details({ packSize: "", packLabel: "" }), saved)).toEqual({
      version: 3,
      packSize: null,
      packLabel: null,
    });
  });

  it("knows when nothing would change", () => {
    expect(isItemChanged({ ...itemDraft(saved), name: " Campari " }, saved)).toBe(false);
    expect(isItemChanged({ ...itemDraft(saved), category: "" }, saved)).toBe(true);
    expect(isItemChanged({ ...itemDraft(saved), name: "" }, saved)).toBe(true);
  });

  it("names what someone else saved in the same field only", () => {
    const now = { ...saved, lowAt: 1_000, category: null };
    expect(savedMeanwhileText({ lowAt: "900" }, saved, now)).toBe(
      "It now has low-stock level 1000.",
    );
    expect(savedMeanwhileText({ name: "Campari 1L" }, saved, now)).toBeNull();
  });
});
