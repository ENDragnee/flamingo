import { describe, expect, it } from "vitest";
import { etb, fromBirr, parseEtb, percentOf, santim, splitEven, sum } from "./money";

describe("santim", () => {
  it("rejects fractions of a santim", () => {
    expect(() => santim(10.5)).toThrow(RangeError);
  });

  it("converts typed birr without float drift", () => {
    expect(fromBirr(0.1 + 0.2)).toBe(30);
    expect(fromBirr(1234.5)).toBe(123450);
  });
});

describe("splitEven", () => {
  it("gives the leftover santim to the first shares", () => {
    expect(splitEven(santim(100000), 3)).toEqual([33334, 33333, 33333]);
  });

  it("always adds back up to the total", () => {
    for (const total of [1, 7, 99, 100001]) {
      for (const parts of [1, 2, 3, 7]) {
        expect(sum(splitEven(santim(total), parts))).toBe(total);
      }
    }
  });

  it("refuses zero parts", () => {
    expect(() => splitEven(santim(100), 0)).toThrow(RangeError);
  });
});

describe("percentOf", () => {
  it("rounds half up to the santim", () => {
    expect(percentOf(santim(1000), 15)).toBe(150);
    expect(percentOf(santim(333), 50)).toBe(167);
    expect(percentOf(santim(1999), 12.5)).toBe(250);
  });
});

describe("etb", () => {
  it("formats santim as birr", () => {
    expect(etb(santim(123450))).toBe("1,234.50 ETB");
    expect(etb(santim(-5))).toBe("-0.05 ETB");
  });
});

describe("parseEtb", () => {
  it("reads typed ETB as santim, without float drift", () => {
    expect(parseEtb("350")).toBe(35000);
    expect(parseEtb("350.5")).toBe(35050);
    expect(parseEtb("350.50")).toBe(35050);
    expect(parseEtb(" 5,200 ")).toBe(520000);
    expect(parseEtb("0.07")).toBe(7);
    expect(parseEtb("0")).toBe(0);
  });

  it("refuses fractions of a santim, negatives and anything else", () => {
    for (const text of ["350.555", "-5", "", "abc", "3.", ".5", "1,20", "12e3", "1 000"]) {
      expect(parseEtb(text)).toBeNull();
    }
  });
});
