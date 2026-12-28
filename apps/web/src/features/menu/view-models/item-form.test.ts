import { describe, expect, it } from "vitest";
import type { MenuItem } from "@waldo/api-client";
import {
  EMPTY_DETAILS,
  EMPTY_SERVE,
  parsePrice,
  readDetails,
  readServes,
  serveDrafts,
  servesChanged,
  showsServeNames,
} from "./item-form";

const serve = (name: string, price: string, id?: string) => ({
  key: name,
  name,
  price,
  ...(id === undefined ? {} : { id }),
});
const item = (serves: [name: string, price: number][]): MenuItem => ({
  id: "i",
  categoryId: "c",
  name: "Mojito",
  description: null,
  station: "bar",
  tags: [],
  sortOrder: 0,
  soldOutReason: null,
  hiddenAt: null,
  serves: serves.map(([name, price], sortOrder) => ({
    id: `s${sortOrder}`,
    name,
    price,
    sortOrder,
    retiredAt: null,
    version: 0,
  })),
  version: 0,
});

describe("parsePrice", () => {
  it.each([
    ["350", 35000],
    ["350.5", 35050],
    ["350.50", 35050],
    ["5,200", 520000],
    [" 0.29 ", 29],
    ["1.10", 110],
  ])("reads %s as whole santim", (typed, price) => {
    expect(parsePrice(typed)).toEqual({ price });
  });

  it.each([
    ["", /Enter a price$/],
    ["0", /above zero/],
    ["0.00", /above zero/],
    ["-5", /in birr/],
    ["12a", /in birr/],
    ["350.555", /two decimals/],
    ["99999999", /too high/],
  ])("refuses %j", (typed, problem) => {
    expect(parsePrice(typed)).toEqual({ problem: expect.stringMatching(problem) });
  });
});

describe("readServes", () => {
  it("sends one unnamed price as Regular", () => {
    expect(readServes([{ ...EMPTY_SERVE, price: "350" }])).toEqual({
      serves: [{ name: "Regular", price: 35000 }],
    });
  });

  it("keeps the ids of saved serves, in the order shown", () => {
    expect(readServes([serve("Double", "480"), serve("Single", "250", "s1")])).toEqual({
      serves: [
        { name: "Double", price: 48000 },
        { id: "s1", name: "Single", price: 25000 },
      ],
    });
  });

  it("asks for a name on each of several serves, and no name twice", () => {
    expect(readServes([serve("", "10"), serve("Glass", "20"), serve("glass ", "x")])).toEqual({
      problems: {
        "serves.0.name": "Name each serve, like Single or Bottle",
        "serves.2.name": "Another serve has this name",
        "serves.2.price": "Enter a price in birr, like 350 or 350.50",
      },
    });
  });
});

describe("a removed serve's name", () => {
  const whisky = item([
    ["Single", 25000],
    ["Double", 48000],
  ]);
  const problem = { "serves.0.name": "A serve you removed was called Single, so use another name" };

  it("is refused once it was retired", () => {
    const [single, double] = whisky.serves;
    const saved = {
      ...whisky,
      serves: [{ ...single!, retiredAt: "2026-12-01T08:00:00Z" }, double!],
    };
    expect(readServes([serve("Single", "250"), serve("Double", "480", "s1")], saved)).toEqual({
      problems: problem,
    });
  });

  it("can be typed in again before saving, but not given to another serve", () => {
    const again = [serve("Single", "250"), serve("Double", "480", "s1")];
    expect(readServes(again, whisky)).toHaveProperty("serves");
    expect(readServes([serve("Single", "480", "s1")], whisky)).toEqual({ problems: problem });
  });
});

describe("serveDrafts", () => {
  it("starts a lone Regular without a name, and notices edits", () => {
    const mojito = item([["Regular", 35050]]);
    const drafts = serveDrafts(mojito);
    expect(drafts).toEqual([{ key: "s0", id: "s0", name: "", price: "350.50" }]);
    expect(showsServeNames(drafts)).toBe(false);
    expect(servesChanged(drafts, mojito)).toBe(false);
    expect(servesChanged([{ ...drafts[0]!, price: "360" }], mojito)).toBe(true);
  });

  it("shows names for several serves, and counts a new order as a change", () => {
    const whisky = item([
      ["Single", 25000],
      ["Double", 48000],
    ]);
    const drafts = serveDrafts(whisky);
    expect(showsServeNames(drafts)).toBe(true);
    expect(servesChanged([...drafts].reverse(), whisky)).toBe(true);
  });
});

describe("readDetails", () => {
  it("flags what is missing", () => {
    expect(readDetails(EMPTY_DETAILS).problems).toEqual({
      name: "Enter a name",
      categoryId: "Choose a category",
      station: "Choose who prepares it",
    });
  });

  it("trims the text and splits the tags", () => {
    const draft = { name: " Shiro ", categoryId: "c", description: " ", station: "kitchen" };
    expect(readDetails({ ...draft, tags: "Vegan, House,, Vegan" }).details).toEqual({
      name: "Shiro",
      categoryId: "c",
      description: null,
      station: "kitchen",
      tags: ["Vegan", "House"],
    });
  });
});
