import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { stockOf } from "../testing/stock-api";
import {
  amountDoneText,
  countDoneText,
  countedUnits,
  differenceText,
  emptyAmount,
  movedText,
  movedTo,
  onHandText,
  packsHint,
  readAmount,
  readCount,
  wholeNumber,
} from "./movements";
import { stockWriteRefusalOf } from "./refusals";

const WHISKY = stockOf("Whisky");
const BEEF = stockOf("Beef, lean", {
  station: "kitchen",
  unit: "g",
  packSize: null,
  packLabel: null,
});
const BEER = stockOf("St. George", { unit: "piece", packSize: 24, packLabel: "case" });

describe("numbers as typed", () => {
  it.each([
    ["1500", 1_500],
    [" 1,500 ", 1_500],
    ["12,345,678", 12_345_678],
    ["0", 0],
    ["1,5", null],
    ["1.5", null],
    ["-3", null],
    ["", null],
  ])("reads %j as %j", (typed, number) => {
    expect(wholeNumber(typed)).toBe(number);
  });
});

describe("waste and deliveries", () => {
  it("measures waste, and takes deliveries in packs", () => {
    expect(emptyAmount("waste").in).toBe("units");
    expect(emptyAmount("receive").in).toBe("packs");
  });

  it("sends the preset, or what was typed for Other (Dropped glass)", () => {
    const draft = { ...emptyAmount("waste"), quantity: "40" };
    expect(readAmount("waste", { ...draft, preset: "Dropped glass" }, WHISKY).amount?.body).toEqual(
      { quantity: 40, in: "units", reason: "Dropped glass" },
    );
    const other = { ...draft, preset: "Other", text: " Tasting " } as const;
    expect(readAmount("waste", other, WHISKY).amount?.body).toMatchObject({ reason: "Tasting" });
  });

  it("asks why and how much (Waste without a reason)", () => {
    const none = readAmount("waste", { ...emptyAmount("waste"), quantity: "500" }, BEEF);
    expect(none.problems).toEqual({ reason: "Enter why it was wasted" });
    const blank = { ...emptyAmount("waste"), preset: "Other", text: "  " } as const;
    expect(Object.keys(readAmount("waste", blank, BEEF).problems!)).toEqual(["quantity", "reason"]);
    const tooMany = { ...emptyAmount("receive"), quantity: "100,001" };
    expect(readAmount("receive", tooMany, BEER).problems?.["quantity"]).toMatch(/number of packs/);
  });

  it("receives packs, with a note only when there is one (Case of beer delivered)", () => {
    const draft = { ...emptyAmount("receive"), quantity: "1" };
    const { amount } = readAmount("receive", draft, BEER);
    expect(amount?.body).toEqual({ quantity: 1, in: "packs" });
    expect(amountDoneText(amount!, BEER)).toBe("Received 24 pieces");
    expect(packsHint({ ...draft, quantity: "" }, BEER)).toBe("1 case is 24 pieces");
    expect(packsHint({ ...draft, quantity: "2" }, BEER)).toBe("That is 48 pieces");
    expect(packsHint({ ...draft, in: "units" }, BEER)).toBeNull();
  });

  it("uses base units for an item with no pack size, whatever was chosen", () => {
    const draft = { ...emptyAmount("receive"), quantity: "500", text: "From the market" };
    expect(readAmount("receive", draft, BEEF).amount?.body).toEqual({
      quantity: 500,
      in: "units",
      note: "From the market",
    });
  });
});

describe("counts", () => {
  const count = (packs: string, units: string, reason = "") => ({ packs, units, reason });

  it("adds the packs and the rest", () => {
    expect(countedUnits(count("5", "410"), WHISKY)).toBe(4_160);
    expect(countedUnits(count("2", ""), WHISKY)).toBe(1_500);
    expect(countedUnits(count("", "8,700"), WHISKY)).toBe(8_700);
    expect(countedUnits(count("", ""), WHISKY)).toBeNull();
    expect(countedUnits(count("x", "10"), WHISKY)).toBeNull();
    expect(countedUnits(count("5", "410"), BEEF)).toBe(410);
    expect(countedUnits(count("", "100,000,001"), BEEF)).toBeNull();
  });

  it("asks for a reason only when it differs (Count matches)", () => {
    expect(readCount(count("2", "0"), WHISKY, 1_500).count?.body).toEqual({
      counted: 1_500,
      onHandSeen: 1_500,
    });
    expect(readCount(count("1", ""), WHISKY, 1_500).problems).toEqual({
      reason: "Enter why the count differs",
    });
    expect(readCount(count("1", "", "Spilt"), WHISKY, 1_500).count?.body).toEqual({
      counted: 750,
      onHandSeen: 1_500,
      reason: "Spilt",
    });
    expect(readCount(count("", ""), WHISKY, 0).problems?.["counted"]).toMatch(/whole number/);
  });

  it("says what was expected, found and corrected", () => {
    expect(onHandText(1_700, WHISKY)).toBe("1,700 ml (2 bottles + 200 ml)");
    expect(onHandText(-90, WHISKY)).toBe("-90 ml");
    expect(differenceText(8_700, 9_200, "ml")).toBe("That is 8,700 ml: 500 ml less than expected");
    expect(differenceText(25, 24, "piece")).toBe("That is 25 pieces: 1 piece more than expected");
    expect(differenceText(24, 24, "piece")).toBe("That is 24 pieces, as expected");
    const done = (counted: number, onHandSeen: number) =>
      countDoneText({ itemId: "x", body: { counted, onHandSeen } }, WHISKY);
    expect(done(8_700, 9_200)).toBe("Counted. Corrected by -500 ml");
    expect(done(750, 0)).toBe("Counted. Corrected by +750 ml");
    expect(done(750, 750)).toBe("Counted, and it matches");
  });

  it("knows where the stock moved to (Count during service)", () => {
    const moved = new ApiError(409, "conflict", "Stock moved", {
      reason: "moved_since_read",
      onHand: 8_640,
    });
    expect(movedTo(moved)).toBe(8_640);
    expect(movedTo(new ApiError(409, "conflict", "Archived", { reason: "archived" }))).toBeNull();
    expect(movedTo(new Error("no answer"))).toBeNull();
    expect(movedText(8_640, "ml")).toBe(
      "Stock moved while you counted: it is now 8,640 ml. Save your count anyway?",
    );
  });
});

describe("refusals", () => {
  it.each([
    ["stock is off or not theirs", new ApiError(403, "forbidden", "No"), /switched off for you/],
    ["it changed", new ApiError(409, "record_changed", "Handled"), /changed or counted this item/],
    [
      "it is archived",
      new ApiError(409, "conflict", "This stock item is archived", { reason: "archived" }),
      /has been archived, so nothing was saved/,
    ],
    ["there is no connection", new ApiError(0, "network", ""), /Can't reach the server/],
  ])("says so when %s", (_case, error, message) => {
    expect(stockWriteRefusalOf(error).message).toMatch(message);
  });
});
