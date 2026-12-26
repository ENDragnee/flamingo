import { beforeEach, describe, expect, it } from "vitest";

import type { PaymentProviderId, PaymentResult } from "../port/types";
import type { SettlementState } from "../settlement/settlement";

/** The charge every scenario starts from: 1,100.00 ETB, in santim. */
export const SCENARIO_REFERENCE = "SETTLE-1";
export const SCENARIO_PROVIDER_REFERENCE = "PRV-SETTLE-1";
export const SCENARIO_AMOUNT_MINOR = 110_000;

/** A stored charge, as each entry point's persistence sees it. */
export interface ScenarioCharge {
  readonly reference: string;
  readonly provider: PaymentProviderId;
  readonly providerReference: string | null;
  readonly amountMinor: number;
  readonly state: SettlementState;
}

/** What the scenario reads back after the entry point ran. */
export interface ScenarioState {
  readonly state: SettlementState | "missing";
  /** Payments recorded for this charge. */
  readonly payments: number;
}

/**
 * One way an app settles a charge (its webhook, its polling, its sweep, or
 * the bare rules), wired to fresh state.
 */
export interface SettlementEntryPoint {
  /** Stores the charge. Called once per scenario, on fresh state. */
  seed(charge: ScenarioCharge): Promise<void> | void;
  /**
   * Runs the entry point once, with `verified` as the provider's server to
   * server view of the charge (each driver feeds it to its entry point as a
   * `verify` answer).
   */
  deliver(verified: PaymentResult): Promise<void>;
  read(reference: string): Promise<ScenarioState> | ScenarioState;
}

export interface SettlementScenarioHarness {
  readonly provider: PaymentProviderId;
  /** A fresh entry point for each scenario. */
  create(): SettlementEntryPoint | Promise<SettlementEntryPoint>;
}

type ResultFor = (provider: PaymentProviderId) => PaymentResult;

interface Scenario {
  readonly name: string;
  readonly startsAs?: SettlementState;
  readonly deliveries: readonly ResultFor[];
  readonly expected: ScenarioState;
}

const base = (provider: PaymentProviderId, reference = SCENARIO_REFERENCE) => ({
  provider,
  reference,
  providerReference: SCENARIO_PROVIDER_REFERENCE,
  currency: "ETB" as const,
  method: "telebirr",
});

/** A verified success for `amountMinor`, with the provider's `feeMinor`. */
export const succeededResult =
  (amountMinor: number, feeMinor: number | null = null, reference?: string): ResultFor =>
  (provider) => ({
    ...base(provider, reference),
    status: "succeeded",
    amountMinor,
    feeMinor,
    settledAt: new Date("2026-12-26T18:00:00.000Z"),
  });

export const unpaidResult =
  (status: "failed" | "cancelled"): ResultFor =>
  (provider) => ({
    ...base(provider),
    status,
    amountMinor: SCENARIO_AMOUNT_MINOR,
    reason: status === "failed" ? "insufficient_balance" : "declined",
    message: null,
  });

export const pendingResult: ResultFor = (provider) => ({
  ...base(provider),
  status: "pending",
  amountMinor: SCENARIO_AMOUNT_MINOR,
});

const SETTLED: ScenarioState = { state: "settled", payments: 1 };
const UNTOUCHED = (state: SettlementState): ScenarioState => ({ state, payments: 0 });

/** The settlement rules every entry point must apply identically. */
export const SETTLEMENT_SCENARIOS: readonly Scenario[] = [
  {
    name: "settles a verified success for exactly the charged amount",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR)],
    expected: SETTLED,
  },
  {
    name: "settles when the reported amount is the charge plus the provider fee",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR + 345, 345)],
    expected: SETTLED,
  },
  {
    name: "settles when a fee is reported but the amount excludes it",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR, 345)],
    expected: SETTLED,
  },
  {
    name: "refuses the ×100 form of the charge (no unit tolerance)",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR * 100)],
    expected: UNTOUCHED("open"),
  },
  {
    name: "refuses the ÷100 form of the charge (no unit tolerance)",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR / 100)],
    expected: UNTOUCHED("open"),
  },
  {
    name: "refuses a success one santim short",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR - 1)],
    expected: UNTOUCHED("open"),
  },
  {
    name: "refuses a success that belongs to another charge's reference",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR, null, "SETTLE-SOMEONE-ELSE")],
    expected: UNTOUCHED("open"),
  },
  {
    name: "records a failure without a payment",
    deliveries: [unpaidResult("failed")],
    expected: UNTOUCHED("ended"),
  },
  {
    name: "records a cancellation without a payment",
    deliveries: [unpaidResult("cancelled")],
    expected: UNTOUCHED("ended"),
  },
  {
    name: "leaves a charge the provider still reports pending untouched",
    deliveries: [pendingResult],
    expected: UNTOUCHED("open"),
  },
  {
    name: "settles a success that arrives after a failure for the same reference",
    deliveries: [unpaidResult("failed"), succeededResult(SCENARIO_AMOUNT_MINOR)],
    expected: SETTLED,
  },
  {
    name: "settles a late success on a charge the app had ended",
    startsAs: "ended",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR)],
    expected: SETTLED,
  },
  {
    name: "records one payment when the same success is delivered twice",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR), succeededResult(SCENARIO_AMOUNT_MINOR)],
    expected: SETTLED,
  },
  {
    name: "never records a payment for a charge already settled",
    startsAs: "settled",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR)],
    expected: UNTOUCHED("settled"),
  },
  {
    name: "never undoes a settled charge with a later failure",
    deliveries: [succeededResult(SCENARIO_AMOUNT_MINOR), unpaidResult("failed")],
    expected: SETTLED,
  },
];

/**
 * The one settlement suite. Every entry point that can settle a charge runs
 * it, so they cannot disagree.
 */
export function describeSettlementScenarios(
  entryPoint: string,
  harness: SettlementScenarioHarness,
): void {
  describe(`settlement scenarios: ${entryPoint}`, () => {
    let subject: SettlementEntryPoint;

    beforeEach(async () => {
      subject = await harness.create();
    });

    it.for(SETTLEMENT_SCENARIOS)("$name", async (scenario) => {
      await subject.seed({
        reference: SCENARIO_REFERENCE,
        provider: harness.provider,
        providerReference: SCENARIO_PROVIDER_REFERENCE,
        amountMinor: SCENARIO_AMOUNT_MINOR,
        state: scenario.startsAs ?? "open",
      });
      for (const delivery of scenario.deliveries) {
        await subject.deliver(delivery(harness.provider));
      }
      expect(await subject.read(SCENARIO_REFERENCE)).toEqual(scenario.expected);
    });
  });
}
