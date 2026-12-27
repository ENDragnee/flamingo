import { describe, expect, it } from "vitest";

import { paymentProviderId, type PaymentResult } from "../port/types";
import { describeSettlementScenarios } from "../testing/settlement-scenarios";
import { createInMemorySettlementStore } from "../testing/settlement-store";
import {
  applySettlement,
  decideSettlement,
  paysExactly,
  timedOutResult,
  type SettlementSubject,
} from "./settlement";

const provider = paymentProviderId("chapa");

const charge = (overrides: Partial<SettlementSubject> = {}): SettlementSubject => ({
  provider,
  reference: "FLM-1",
  amountMinor: 110_000,
  currency: "ETB",
  state: "open",
  ...overrides,
});

const success = (overrides: Partial<Extract<PaymentResult, { status: "succeeded" }>> = {}) =>
  ({
    provider,
    reference: "FLM-1",
    providerReference: "CH-1",
    currency: "ETB",
    method: "telebirr",
    status: "succeeded",
    amountMinor: 110_000,
    feeMinor: null,
    settledAt: new Date("2026-12-26T18:00:00Z"),
    ...overrides,
  }) as const satisfies PaymentResult;

describe("paysExactly", () => {
  it.each([
    [110_000, 110_000, null, true],
    [110_000, 110_000, 3_300, true],
    [110_000, 113_300, 3_300, true],
    [110_000, 113_300, null, false],
    [110_000, 113_300, 3_299, false],
    [110_000, 11_000_000, null, false],
    [110_000, 1_100, null, false],
    [110_000, 109_999, null, false],
    [110_000, 110_000.5, null, false],
    [110_000, 110_000, -1, true],
    [110_000, 109_999, -1, false],
    [0, 0, null, false],
    [-1, -1, null, false],
  ])("charged %s, reported %s with fee %s: %s", (charged, reported, fee, expected) => {
    expect(paysExactly(charged, reported, fee)).toBe(expected);
  });
});

describe("decideSettlement", () => {
  it("settles only an exact success for the right provider and reference", () => {
    expect(decideSettlement(charge(), success())).toEqual({ kind: "settle" });
    expect(decideSettlement(charge(), success({ reference: "FLM-2" }))).toEqual({
      kind: "refuse",
      reason: "wrong_payment",
    });
    expect(
      decideSettlement(charge(), success({ provider: paymentProviderId("yagoutpay") })),
    ).toEqual({ kind: "refuse", reason: "wrong_payment" });
    expect(decideSettlement(charge(), success({ amountMinor: 11_000_000 }))).toEqual({
      kind: "refuse",
      reason: "amount_mismatch",
    });
    expect(decideSettlement(charge({ currency: "USD" }), success())).toEqual({
      kind: "refuse",
      reason: "currency_mismatch",
    });
  });

  it("settles a late success on an ended charge, never a settled one twice", () => {
    expect(decideSettlement(charge({ state: "ended" }), success())).toEqual({ kind: "settle" });
    expect(decideSettlement(charge({ state: "settled" }), success())).toEqual({
      kind: "refuse",
      reason: "already_settled",
    });
  });

  it("records a failure only on an open charge, with the provider's reason", () => {
    const failed = timedOutResult({
      provider,
      reference: "FLM-1",
      providerReference: null,
      amountMinor: 110_000,
    });
    expect(decideSettlement(charge(), failed)).toEqual({
      kind: "record_unpaid",
      status: "failed",
      reason: "timed_out",
    });
    expect(decideSettlement(charge({ state: "ended" }), failed)).toEqual({ kind: "wait" });
  });

  it("waits on a pending answer", () => {
    const pending: PaymentResult = { ...success(), status: "pending", amountMinor: null };
    expect(decideSettlement(charge(), pending)).toEqual({ kind: "wait" });
  });
});

describe("applySettlement", () => {
  it("records the provider's amount, fee and reference with the payment", async () => {
    const store = createInMemorySettlementStore();
    store.seed({
      reference: "FLM-1",
      provider,
      providerReference: null,
      amountMinor: 110_000,
      state: "open",
    });
    const report = await applySettlement(
      store,
      charge(),
      success({ amountMinor: 113_300, feeMinor: 3_300 }),
    );
    expect(report.outcome).toBe("settled");
    expect(store.payments).toEqual([
      {
        reference: "FLM-1",
        record: {
          providerReference: "CH-1",
          settledAt: new Date("2026-12-26T18:00:00Z"),
          reportedAmountMinor: 113_300,
          feeMinor: 3_300,
          method: "telebirr",
        },
      },
    ]);
  });
});

describeSettlementScenarios("the bare rules", {
  provider,
  create() {
    const store = createInMemorySettlementStore();
    return {
      seed: (seeded) => store.seed(seeded),
      async deliver(verified) {
        const subject = store.subject(verified.reference) ?? store.subject("SETTLE-1");
        if (subject === null) throw new Error("No charge seeded");
        await applySettlement(store, subject, verified);
      },
      read: (reference) => store.read(reference),
    };
  },
});
