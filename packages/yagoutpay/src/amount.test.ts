import { describe, expect, it } from "vitest";

import { etbToSantim, santimToEtb } from "./amount";

describe("santimToEtb", () => {
  it.each([
    [0, "0.00"],
    [1, "0.01"],
    [100, "1.00"],
    [110_000, "1100.00"],
    [110_050, "1100.50"],
    [110_001, "1100.01"],
    [Number.MAX_SAFE_INTEGER, "90071992547409.91"],
  ])("%s santim is %s ETB", (santim, etb) => {
    expect(santimToEtb(santim)).toBe(etb);
  });

  it.each([-1, 1.5, Number.NaN, Number.MAX_SAFE_INTEGER + 1])("refuses %s", (santim) => {
    expect(() => santimToEtb(santim)).toThrow(RangeError);
  });
});

describe("etbToSantim", () => {
  it.each([
    [1100, 110_000],
    [1100.5, 110_050],
    [1100.01, 110_001],
    [0.1, 10],
    [0.07, 7],
    ["1100", 110_000],
    ["1100.50", 110_050],
    ["1100.500", 110_050],
    [" 250.00 ", 25_000],
  ] as const)("%j ETB is %s santim", (etb, santim) => {
    expect(etbToSantim(etb)).toBe(santim);
  });

  it.each([
    1100.505,
    -1,
    "-1",
    "1e3",
    "1,100.00",
    "",
    "abc",
    Number.NaN,
    Number.POSITIVE_INFINITY,
    "1100.",
  ])("refuses %j", (etb) => {
    expect(etbToSantim(etb)).toBeNull();
  });

  it("reads back every santim amount it writes, exactly", () => {
    for (let santim = 0; santim <= 200_000; santim += 7) {
      expect(etbToSantim(santimToEtb(santim))).toBe(santim);
      expect(etbToSantim(Number(santimToEtb(santim)))).toBe(santim);
    }
  });
});
