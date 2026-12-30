import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { billOf, lineOf, LINES, partOf } from "../testing/payment-api";
import {
  assignmentOf,
  canSplit,
  countedNames,
  fixedText,
  partItems,
  readByItem,
  readCount,
  splitRefusalOf,
  splitText,
  unassignedOf,
  unitsOf,
} from "./split";

const pendingCharge = {
  id: "charge-1",
  method: "telebirr" as const,
  amount: 100,
  expiresAt: "2026-12-30T18:00:00.000Z",
};

describe("canSplit", () => {
  it("is so only while payment is open, no part is paid and no charge is pending", () => {
    expect(canSplit(billOf())).toBe(true);
    expect(canSplit(billOf({ lock: "not_served" }))).toBe(false);
    expect(canSplit(billOf({ total: 0 }))).toBe(false);
    expect(canSplit(billOf({ parts: [partOf(1, 100, { pendingCharge })] }))).toBe(false);
    const paid = billOf({ parts: [partOf(1, 100, { status: "paid" }), partOf(2, 100)] });
    expect(canSplit(paid)).toBe(false);
    expect(fixedText(paid)).toMatch(/Part of this bill is paid/);
    const charged = billOf({ parts: [partOf(1, 100, { pendingCharge }), partOf(2, 100)] });
    expect(fixedText(charged)).toMatch(/charge is waiting/);
    expect(fixedText(billOf())).toBeNull();
  });
});

describe("readCount", () => {
  it("takes 2 to 20 parts", () => {
    expect(["2", " 20 "].map(readCount)).toEqual([2, 20]);
    expect(["", "1", "21", "2.5", "-3", "x"].map(readCount)).toEqual(Array(6).fill(null));
  });
});

describe("a split by item", () => {
  const units = unitsOf(LINES);
  const [beer1, beer2, mojito, tibs] = units.map(({ key }) => key) as [
    string,
    string,
    string,
    string,
  ];

  it("has every unit apart, numbered over all the lines of an item", () => {
    expect(units.map(({ label }) => label)).toEqual([
      "Beer, 1 of 2",
      "Beer, 2 of 2",
      "Mojito",
      "Tibs",
    ]);
    const twoRounds = [lineOf("a", "Beer", 1, 100), lineOf("b", "Beer", 1, 100)];
    expect(unitsOf(twoRounds).map(({ label }) => label)).toEqual(["Beer, 1 of 2", "Beer, 2 of 2"]);
  });

  it("sends each line's units per part once all are in one", () => {
    const all = { [beer1]: 1, [beer2]: 1, [mojito]: 2, [tibs]: 2 };
    expect(readByItem(units, all, 2)).toEqual({
      body: {
        mode: "by_item",
        parts: [
          { lines: [{ roundItemId: "line-beer", quantity: 2 }] },
          {
            lines: [
              { roundItemId: "line-mojito", quantity: 1 },
              { roundItemId: "line-tibs", quantity: 1 },
            ],
          },
        ],
      },
    });
    expect(readByItem(units, all, 3)).toEqual({
      problem: "Part 3 has no items. Give it one, or enter fewer parts.",
    });
  });

  it("counts a unit whose part is gone as in none", () => {
    const three = { [beer1]: 1, [beer2]: 2, [mojito]: 3, [tibs]: 1 };
    expect(unassignedOf(units, three, 3)).toEqual([]);
    expect(unassignedOf(units, three, 2).map(({ name }) => name)).toEqual(["Mojito"]);
    expect(readByItem(units, three, 2)).toEqual({ problem: "Put every item in a part first." });
  });

  it("starts from how the bill is split now", () => {
    const parts = [
      partOf(1, 1, { lines: [{ roundItemId: "line-beer", quantity: 1 }] }),
      partOf(2, 1, {
        lines: [
          { roundItemId: "line-beer", quantity: 1 },
          { roundItemId: "line-tibs", quantity: 1 },
        ],
      }),
    ];
    expect(assignmentOf(units, parts)).toEqual({ [beer1]: 1, [beer2]: 2, [tibs]: 2 });
    expect(partItems(parts[1]!, LINES)).toBe("1× Beer, 1× Tibs");
    expect(countedNames([])).toBe("");
  });
});

describe("what is said", () => {
  it("names the split that was made", () => {
    const said = (body: Parameters<typeof splitText>[0]["body"]) =>
      splitText({ replaces: "part-1", body });
    expect(said({ mode: "even", parts: 3 })).toBe("Split evenly into 3 parts.");
    expect(said({ mode: "by_item", parts: [{ lines: [] }, { lines: [] }] })).toBe(
      "Split by item into 2 parts.",
    );
    expect(said({ mode: "whole" })).toBe("The bill is one part again.");
  });

  it("gives the API's reason, with the items it names", () => {
    const error = new ApiError(422, "validation", "Put every item in exactly one part", {
      fields: [{ field: "parts", messages: ["Mojito: 1 of 1 in no part"] }],
    });
    expect(splitRefusalOf(error).message).toBe(
      "Put every item in exactly one part. Mojito: 1 of 1 in no part.",
    );
  });
});
