import { billTotals, paymentLock, percentOf, splitByItem, splitEvenly } from "@waldo/core/billing";
import { describe, expect, it } from "vitest";

/** The billing module's pure rules (EPIC-04/D2, D5). */

describe("paymentLock", () => {
  const served = { status: "served" };
  it("is open only when every round is served and nothing waits for admin", () => {
    expect(paymentLock([], [])).toBe("nothing_served");
    expect(paymentLock([served], [])).toBeNull();
    for (const status of ["draft", "pending", "rejected", "approved"]) {
      expect(paymentLock([served, { status }], [])).toBe("not_served");
    }
    expect(paymentLock([served], [{ status: "pending_approval" }])).toBe("adjustment_pending");
    expect(paymentLock([served], [{ status: "applied" }])).toBeNull();
  });
});

describe("billTotals", () => {
  const lines = [
    { id: "a", unitPrice: 30_000, quantity: 2 },
    { id: "b", unitPrice: 40_000, quantity: 1 },
  ];
  it("adds up the lines with no adjustment", () => {
    expect(billTotals(lines, [])).toMatchObject({ subtotal: 100_000, total: 100_000 });
  });

  it("takes item adjustments off their line, then bill adjustments off the rest, in order", () => {
    const totals = billTotals(lines, [
      { id: "comp", kind: "comp", value: 0, roundItemId: "b" },
      { id: "ten", kind: "discount_percent", value: 1_000, roundItemId: null },
      { id: "fixed", kind: "discount_amount", value: 5_000, roundItemId: null },
    ]);
    expect(Object.fromEntries(totals.amounts)).toEqual({ comp: 40_000, ten: 6_000, fixed: 5_000 });
    expect(totals).toMatchObject({
      subtotal: 100_000,
      itemDiscount: 40_000,
      billDiscount: 11_000,
      discountTotal: 51_000,
      total: 49_000,
    });
    expect(totals.lineNet.get("b")).toBe(0);
  });

  it("clamps each adjustment to what is left, so no total goes negative", () => {
    const totals = billTotals(lines, [
      { id: "line", kind: "discount_amount", value: 90_000, roundItemId: "a" },
      { id: "big", kind: "discount_amount", value: 500_000, roundItemId: null },
      { id: "more", kind: "discount_percent", value: 5_000, roundItemId: null },
    ]);
    expect(Object.fromEntries(totals.amounts)).toEqual({ line: 60_000, big: 40_000, more: 0 });
    expect(totals.total).toBe(0);
  });

  it("rounds a percentage half up to the santim", () => {
    expect(percentOf(333, 5_000)).toBe(167);
    expect(percentOf(333, 1_000)).toBe(33);
    expect(percentOf(335, 1_000)).toBe(34);
  });
});

describe("splitEvenly", () => {
  it("gives the santim left over to part 1", () => {
    expect(splitEvenly(100_000, 3)).toEqual([33_334, 33_333, 33_333]);
    expect(splitEvenly(5, 4)).toEqual([2, 1, 1, 1]);
  });
});

describe("splitByItem", () => {
  const lines = [
    { id: "a", quantity: 3, net: 100 },
    { id: "b", quantity: 1, net: 50 },
  ];
  it("shares a line's santim by units, the rest to the lowest part, and adds up exactly", () => {
    const split = splitByItem(lines, 10, [
      [{ roundItemId: "a", quantity: 1 }],
      [
        { roundItemId: "a", quantity: 2 },
        { roundItemId: "b", quantity: 1 },
      ],
    ]);
    if (!split.ok) throw new Error("refused");
    // Nets 34 and 116 (33 + 1 left over to part 1, 66 + 50); bill share 2 and 7, 1 left to part 1.
    expect(split.amounts).toEqual([31, 109]);
  });

  it("lists lines left out, over-assigned and unknown", () => {
    const split = splitByItem(lines, 0, [
      [{ roundItemId: "a", quantity: 4 }],
      [{ roundItemId: "x", quantity: 1 }],
    ]);
    expect(split).toEqual({
      ok: false,
      unassigned: [{ roundItemId: "b", quantity: 1, assigned: 0 }],
      overAssigned: [{ roundItemId: "a", quantity: 3, assigned: 4 }],
      unknown: ["x"],
    });
  });
});
