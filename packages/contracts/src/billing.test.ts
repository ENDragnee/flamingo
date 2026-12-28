import { describe, expect, it } from "vitest";
import {
  applyAdjustmentSchema,
  AUDIT_ACTIONS,
  authorizeChargeSchema,
  chargeActionSchema,
  closeDaySchema,
  realtimeEventSchema,
  recordPaymentSchema,
  signalFor,
  splitBillSchema,
  startChargeSchema,
  updatePaymentSettingsSchema,
  userTopic,
  voidBillSchema,
} from "./index";

/** EPIC-04 contracts (FEATURE-0401, task 1.4). */
const LINE = "0190a7d0-0000-7000-8000-000000000001";
const OTHER = "0190a7d0-0000-7000-8000-000000000002";

const messagesOf = (result: { error?: { issues: { message: string }[] } }) =>
  result.error?.issues.map((issue) => issue.message) ?? [];

describe("recording a payment", () => {
  it("takes cash with an optional tip", () => {
    expect(recordPaymentSchema.parse({ entry: "counter", method: "cash" })).toEqual({
      entry: "counter",
      method: "cash",
    });
    expect(
      recordPaymentSchema.safeParse({ entry: "counter", method: "cash", tip: -1 }).success,
    ).toBe(false);
  });

  it('needs the POS approval reference for a card (spec "Card without approval code")', () => {
    const card = { entry: "pos", method: "card" };
    expect(messagesOf(recordPaymentSchema.safeParse({ ...card, reference: "  " }))).toEqual([
      "Enter the reference",
    ]);
    expect(recordPaymentSchema.safeParse(card).success).toBe(false);
    expect(recordPaymentSchema.parse({ ...card, reference: " APP-48 ", tip: 10000 })).toEqual({
      ...card,
      reference: "APP-48",
      tip: 10000,
    });
  });

  it("takes a reason with a typed card, for when a provider is set for Card (DEC-0043)", () => {
    const card = { entry: "pos", method: "card", reference: "APP-49" };
    expect(recordPaymentSchema.parse({ ...card, reason: " Form would not open " })).toEqual({
      ...card,
      reason: "Form would not open",
    });
    expect(messagesOf(recordPaymentSchema.safeParse({ ...card, reason: " " }))).toEqual([
      "Say why the card is not charged through the provider",
    ]);
  });

  it("needs a reference and a reason by hand, for card or mobile money only", () => {
    const manual = { entry: "manual", method: "telebirr", reference: "TB-1" };
    expect(messagesOf(recordPaymentSchema.safeParse(manual))).not.toEqual([]);
    expect(recordPaymentSchema.safeParse({ ...manual, reason: "Provider down" }).success).toBe(
      true,
    );
    expect(
      recordPaymentSchema.safeParse({ ...manual, method: "cash", reason: "Why" }).success,
    ).toBe(false);
  });

  it("never takes a gateway payment typed in", () => {
    const gateway = { entry: "gateway", method: "telebirr", reference: "CH-1" };
    expect(recordPaymentSchema.safeParse(gateway).success).toBe(false);
  });
});

describe("splitting a bill", () => {
  it("evenly into 2 to 20 parts", () => {
    for (const parts of [2, 20]) {
      expect(splitBillSchema.safeParse({ mode: "even", parts }).success).toBe(true);
    }
    for (const parts of [1, 21, 2.5]) {
      expect(splitBillSchema.safeParse({ mode: "even", parts }).success).toBe(false);
    }
  });

  it("by item, with something in each of 2 parts or more", () => {
    const part = (roundItemId: string, quantity = 1) => ({ lines: [{ roundItemId, quantity }] });
    expect(
      splitBillSchema.safeParse({ mode: "by_item", parts: [part(LINE), part(OTHER)] }).success,
    ).toBe(true);
    expect(splitBillSchema.safeParse({ mode: "by_item", parts: [part(LINE)] }).success).toBe(false);
    expect(
      splitBillSchema.safeParse({ mode: "by_item", parts: [part(LINE), { lines: [] }] }).success,
    ).toBe(false);
    expect(
      splitBillSchema.safeParse({ mode: "by_item", parts: [part(LINE, 0), part(OTHER)] }).success,
    ).toBe(false);
  });

  it("back to one whole part", () => {
    expect(splitBillSchema.parse({ mode: "whole" })).toEqual({ mode: "whole" });
  });
});

describe("discounts and comps", () => {
  it('need a reason (spec "Discount without reason")', () => {
    const result = applyAdjustmentSchema.safeParse({
      kind: "discount_percent",
      percent: 1000,
      reason: " ",
    });
    expect(messagesOf(result)).toEqual(["Enter a reason"]);
  });

  it("take a percentage up to 100% and an amount above zero", () => {
    const percent = (value: number) =>
      applyAdjustmentSchema.safeParse({ kind: "discount_percent", percent: value, reason: "VIP" });
    expect(percent(10_000).success).toBe(true);
    expect(percent(10_001).success).toBe(false);
    expect(percent(0).success).toBe(false);
    expect(
      applyAdjustmentSchema.safeParse({ kind: "discount_amount", amount: 0, reason: "VIP" })
        .success,
    ).toBe(false);
  });

  it("comp a line, never the whole bill", () => {
    expect(
      applyAdjustmentSchema.safeParse({ kind: "comp", roundItemId: LINE, reason: "Birthday" })
        .success,
    ).toBe(true);
    expect(applyAdjustmentSchema.safeParse({ kind: "comp", reason: "Birthday" }).success).toBe(
      false,
    );
  });
});

describe("charges", () => {
  it("take an Ethiopian mobile number, spaces and country code allowed", () => {
    const start = (phone: string) => startChargeSchema.safeParse({ method: "telebirr", phone });
    for (const phone of ["0911234567", "0911 234 567", "+251911234567", "251711234567"]) {
      expect(start(phone).success).toBe(true);
    }
    for (const phone of ["0811234567", "091123456", "+1 202 555 0100", ""]) {
      expect(start(phone).success).toBe(false);
    }
    expect(start("0911-234-567").data?.phone).toBe("0911234567");
  });

  it("charge Telebirr, CBE Birr and card only, M-Pesa waiting for Q-10", () => {
    for (const method of ["cash", "mpesa", "room"]) {
      expect(startChargeSchema.safeParse({ method, phone: "0911234567" }).success).toBe(false);
    }
    expect(startChargeSchema.safeParse({ method: "cbe_birr", phone: "0911234567" }).success).toBe(
      true,
    );
  });

  it("need a phone for mobile money and none for a card (DEC-0043)", () => {
    expect(messagesOf(startChargeSchema.safeParse({ method: "telebirr" }))).toEqual([
      "Enter the guest's phone number",
    ]);
    expect(startChargeSchema.parse({ method: "card", tip: 10_000 })).toEqual({
      method: "card",
      tip: 10_000,
    });
    expect(
      messagesOf(startChargeSchema.safeParse({ method: "card", phone: "0911234567" })),
    ).toEqual(["A card takes no phone number"]);
  });

  it("keep a card's form as what the guest must do", () => {
    expect(
      chargeActionSchema.parse({ kind: "redirect", url: "https://pay.example.test/card" }),
    ).toEqual({ kind: "redirect", url: "https://pay.example.test/card" });
  });

  it("take a code of 4 to 8 digits", () => {
    expect(authorizeChargeSchema.safeParse({ code: "123456" }).success).toBe(true);
    expect(authorizeChargeSchema.safeParse({ code: "12a4" }).success).toBe(false);
  });

  it("carry the charge on the requester's own topic only (charge.changed)", () => {
    const charge = {
      id: LINE,
      billPartId: OTHER,
      method: "telebirr",
      provider: "simulated",
      amount: 110000,
      tip: 0,
      phoneMasked: "09•••••567",
      status: "pending",
      failure: null,
      action: { kind: "ussd_push" },
      providerRef: null,
      createdAt: "2026-12-26T18:00:00.000+03:00",
      expiresAt: "2026-12-26T18:01:30.000+03:00",
      settledAt: null,
    };
    const event = realtimeEventSchema.parse({ type: "charge.changed", id: LINE, charge });
    expect(signalFor(userTopic("u1"), event)).toMatchObject({ charge: { status: "pending" } });
    expect(signalFor("cashier", event)).toEqual({ type: "charge.changed", id: LINE });
  });
});

describe("void, day close and settings", () => {
  it("need a reason to void", () => {
    expect(voidBillSchema.safeParse({ reason: "" }).success).toBe(false);
    expect(voidBillSchema.parse({ reason: " Test order " })).toEqual({ reason: "Test order" });
  });

  it("count the drawer in whole santim, with an optional note", () => {
    expect(closeDaySchema.safeParse({ countedCash: 1_225_000 }).success).toBe(true);
    expect(closeDaySchema.safeParse({ countedCash: -1 }).success).toBe(false);
    expect(closeDaySchema.parse({ countedCash: 0, note: " Short 150 " })).toEqual({
      countedCash: 0,
      note: "Short 150",
    });
  });

  it("set a limit of zero or more and a provider per method", () => {
    const settings = (discountLimit: number, provider: string | null) =>
      updatePaymentSettingsSchema.safeParse({
        discountLimit,
        methods: [{ method: "telebirr", provider }],
        version: 0,
      });
    expect(settings(20_000, "chapa").success).toBe(true);
    expect(settings(0, null).success).toBe(true);
    expect(settings(-1, "chapa").success).toBe(false);
    expect(settings(20_000, "yagout").success).toBe(false);
  });

  it("audit what EPIC-04/D5, D7, D10 and D12 say", () => {
    expect(AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        "adjustment.requested",
        "adjustment.approved",
        "adjustment.declined",
        "adjustment.removed",
        "bill.voided",
        "payment.manual",
        "payment.reviewed",
        "day.closed",
        "settings.payments-changed",
      ]),
    );
  });
});
