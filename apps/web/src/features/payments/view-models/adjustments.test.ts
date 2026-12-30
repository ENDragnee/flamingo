import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { ADMIN, billOf, LINES, lineOf, partOf, waitingOf } from "../testing/payment-api";
import {
  adjustedText,
  adjustmentRefusalOf,
  adjustmentText,
  canAdjust,
  lineOption,
  OTHER_REASON,
  readAdjustment,
  settledText,
  type TypedAdjustment,
} from "./adjustments";

const typedOf = (typed: Partial<TypedAdjustment> = {}): TypedAdjustment => ({
  unit: "percent",
  amount: "10",
  lineId: "",
  reason: "Long wait",
  otherReason: "",
  ...typed,
});

describe("readAdjustment", () => {
  it("reads a percentage in basis points", () => {
    for (const [amount, percent] of [
      ["10", 1_000],
      ["12.5", 1_250],
      ["100 %", 10_000],
      ["0.01", 1],
    ] as const) {
      expect(readAdjustment("discount", typedOf({ amount }))).toEqual({
        body: { kind: "discount_percent", percent, reason: "Long wait" },
      });
    }
  });

  it("refuses a percentage that is none", () => {
    for (const amount of ["", "0", "100.01", "-5", "12.345", "ten"]) {
      expect(readAdjustment("discount", typedOf({ amount }))).toEqual({
        problems: { amount: "Enter a percentage up to 100, like 10 or 12.5" },
      });
    }
  });

  it("reads birr in santim, on one line", () => {
    const typed = typedOf({ unit: "birr", amount: "1,050.50", lineId: "line-tibs" });
    expect(readAdjustment("discount", typed)).toEqual({
      body: {
        kind: "discount_amount",
        amount: 105_050,
        roundItemId: "line-tibs",
        reason: "Long wait",
      },
    });
    expect(readAdjustment("discount", { ...typed, amount: "0" })).toEqual({
      problems: { amount: "Enter an amount in birr, like 100 or 100.50" },
    });
  });

  it('asks for a reason (spec "Discount without reason")', () => {
    expect(readAdjustment("discount", typedOf({ reason: "" }))).toEqual({
      problems: { reason: "Choose a reason" },
    });
    const other = typedOf({ reason: OTHER_REASON, otherReason: "  " });
    expect(readAdjustment("discount", other)).toEqual({
      problems: { otherReason: "Enter a reason" },
    });
    expect(readAdjustment("discount", { ...other, otherReason: " Power cut " })).toMatchObject({
      body: { reason: "Power cut" },
    });
  });

  it("needs an item for a free item, and no amount", () => {
    const typed = typedOf({ amount: "", reason: "Birthday" });
    expect(readAdjustment("comp", typed)).toEqual({ problems: { lineId: "Choose the item" } });
    expect(readAdjustment("comp", { ...typed, lineId: "line-tibs" })).toEqual({
      body: { kind: "comp", roundItemId: "line-tibs", reason: "Birthday" },
    });
  });
});

it("changes discounts until a part is paid or a charge waits, locked or not", () => {
  expect(canAdjust(billOf())).toBe(true);
  expect(canAdjust(billOf({ lock: "not_served", parts: [] }))).toBe(true);
  expect(canAdjust(billOf({ parts: [partOf(1, 1, { status: "paid" }), partOf(2, 1)] }))).toBe(
    false,
  );
  const pendingCharge = {
    id: "charge-1",
    method: "telebirr" as const,
    amount: 1,
    expiresAt: "2026-12-30T18:00:00.000Z",
  };
  expect(canAdjust(billOf({ parts: [partOf(1, 1, { pendingCharge })] }))).toBe(false);
  const { bill } = billOf();
  expect(canAdjust(billOf({ bill: { ...bill, status: "voided" } }))).toBe(false);
});

it("names what is taken off, and from what", () => {
  const percent = waitingOf({ kind: "discount_percent", value: 1_250 });
  expect(adjustmentText(percent)).toBe("12.5% off the whole bill");
  expect(adjustmentText(waitingOf({ roundItemId: "line-tibs" }), LINES)).toBe(
    "300.00 ETB off 1× Tibs",
  );
  const comp = waitingOf({ kind: "comp", value: 0, roundItemId: "line-mojito" });
  expect(adjustmentText(comp, LINES)).toBe("1× Mojito (No sugar), free");
  expect(adjustmentText({ ...comp, status: "applied" }, LINES)).toBe(
    "1× Mojito (No sugar), free (0.00 ETB)",
  );
  // Until the lines are read.
  expect(adjustmentText(comp)).toBe("one item, free");
});

it("offers a line until it has an adjustment", () => {
  const beer = lineOf("line-beer", "Beer", 2, 20_000);
  expect(lineOption(beer, billOf())).toMatchObject({
    taken: false,
    label: "2× Beer, 200.00 ETB each",
  });
  const adjustments = [waitingOf({ roundItemId: "line-beer" })];
  expect(lineOption(beer, billOf({ adjustments }))).toMatchObject({
    taken: true,
    label: "2× Beer, already has one",
  });
});

describe("what is said after", () => {
  const applied = waitingOf({ status: "applied", amount: 30_000, decidedBy: ADMIN });

  it("says what the API answered, and that a split is gone", () => {
    const sent = {
      type: "apply",
      replaces: "",
      body: { kind: "discount_amount", amount: 50_000, reason: "Complaint" },
      undoesSplit: true,
    } as const;
    expect(adjustedText(sent, billOf({ adjustments: [applied], total: 80_000 }))).toBe(
      "300.00 ETB taken off. The total is now 800.00 ETB. The bill is one part again.",
    );
    expect(
      adjustedText({ ...sent, undoesSplit: false }, billOf({ adjustments: [waitingOf()] })),
    ).toBe("Sent to admin. The total stays the same until it is approved.");
  });

  it("tells what became of one that waited", () => {
    const before = billOf({ adjustments: [waitingOf()] });
    expect(settledText(before, before)).toBeNull();
    expect(settledText(before, billOf({ adjustments: [applied] }))).toBe(
      "Sara Admin approved the discount: 300.00 ETB taken off.",
    );
    expect(settledText(before, billOf())).toBe(
      "The discount that was waiting was declined or removed.",
    );
    expect(settledText(billOf({ adjustments: [applied] }), billOf())).toBeNull();
  });

  it("keeps the API's words for a refusal", () => {
    const words = "Part of this bill is paid";
    expect(adjustmentRefusalOf(new ApiError(409, "conflict", words)).message).toBe(words);
  });
});
