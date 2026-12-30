import { ApiError } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import {
  closedDayRefusalText,
  closeDayRefusalOf,
  differenceOf,
  drawerText,
  fullDayName,
  readClose,
} from "./day-close";

const EXPECTED = 1_240_000;

it.each([
  [-15_000, "150.00 ETB short"],
  [5, "0.05 ETB over"],
  [0, "Right"],
])("calls a difference of %i santim %j", (difference, text) => {
  expect(drawerText(santim(difference))).toBe(text);
});

describe("differenceOf", () => {
  it.each([
    ["12,250", -15_000],
    ["12400.10", 10],
    ["0", -EXPECTED],
  ])("counts %j against the expected cash", (typed, difference) => {
    expect(differenceOf(typed, EXPECTED)).toBe(difference);
  });

  it.each(["", "12250.555", "-1"])("has none for %j", (typed) => {
    expect(differenceOf(typed, EXPECTED)).toBeNull();
  });
});

describe("readClose", () => {
  it("needs a count, and a note only for a difference", () => {
    expect(readClose({ counted: "", note: "" }, EXPECTED)).toEqual({
      problems: { countedCash: expect.any(String) },
    });
    expect(readClose({ counted: "12250", note: "  " }, EXPECTED)).toEqual({
      problems: { note: "The drawer is short: say why before closing" },
    });
    expect(readClose({ counted: "12500", note: "" }, EXPECTED)).toEqual({
      problems: { note: "The drawer is over: say why before closing" },
    });
    expect(readClose({ counted: "12400", note: "" }, EXPECTED)).toEqual({
      body: { countedCash: EXPECTED },
    });
  });

  it("sends the note trimmed, also when the drawer is right", () => {
    expect(readClose({ counted: "12400", note: " Counted twice " }, EXPECTED)).toEqual({
      body: { countedCash: EXPECTED, note: "Counted twice" },
    });
  });
});

describe("refusals", () => {
  const refused = (status: number, code: string, message: string, details?: object) =>
    new ApiError(status, code, message, details);

  it("says which state of the day a refusal speaks of", () => {
    const openBills = refused(409, "conflict", "Close every bill and tab first: Yonas", {
      reason: "open_bills",
    });
    expect(closeDayRefusalOf(openBills)).toMatchObject({
      about: "open_bills",
      message: "Close every bill and tab first: Yonas",
    });
    const notOpen = refused(409, "conflict", "No business day is open", { reason: "day_not_open" });
    expect(closeDayRefusalOf(notOpen)).toMatchObject({ about: "closed" });
    const lost = refused(409, "record_changed", "This record was already handled");
    expect(closeDayRefusalOf(lost)).toMatchObject({
      about: "closed",
      message: "Someone else just closed the day.",
    });
    expect(closeDayRefusalOf(new TypeError("offline"))).toMatchObject({ about: "count" });
  });

  it("says that no closed day is there", () => {
    expect(closedDayRefusalText(refused(404, "not_found", "No such closed day"))).toBe(
      "There is no closed day at this address.",
    );
  });
});

it("names a closed day with its year", () => {
  expect(fullDayName("2026-12-29")).toBe("Tuesday 29 December 2026");
});
