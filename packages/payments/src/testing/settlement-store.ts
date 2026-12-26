import type {
  SettlementRecord,
  SettlementState,
  SettlementStore,
  SettlementSubject,
  UnpaidRecord,
} from "../settlement/settlement";
import type { ScenarioCharge, ScenarioState } from "./settlement-scenarios";

export interface InMemorySettlementStore extends SettlementStore {
  /** Every payment recorded, in order. */
  readonly payments: Array<{ reference: string; record: SettlementRecord }>;
  seed(charge: ScenarioCharge): void;
  subject(reference: string): SettlementSubject | null;
  read(reference: string): ScenarioState;
}

/**
 * Charges and their payments in memory, with the guards a database store
 * needs: only a charge that is not settled settles, and only an open one
 * records a failure.
 */
export function createInMemorySettlementStore(): InMemorySettlementStore {
  const rows = new Map<string, ScenarioCharge & { state: SettlementState }>();
  const payments: Array<{ reference: string; record: SettlementRecord }> = [];

  return {
    payments,
    seed(charge) {
      rows.set(charge.reference, { ...charge });
    },
    subject(reference) {
      const row = rows.get(reference);
      return row
        ? {
            provider: row.provider,
            reference: row.reference,
            amountMinor: row.amountMinor,
            currency: "ETB",
            state: row.state,
          }
        : null;
    },
    read(reference) {
      return {
        state: rows.get(reference)?.state ?? "missing",
        payments: payments.filter((payment) => payment.reference === reference).length,
      };
    },
    async settle(charge, record) {
      const row = rows.get(charge.reference);
      if (!row || row.state === "settled") return false;
      row.state = "settled";
      payments.push({ reference: charge.reference, record });
      return true;
    },
    async recordUnpaid(charge, _record: UnpaidRecord) {
      const row = rows.get(charge.reference);
      if (!row || row.state !== "open") return false;
      row.state = "ended";
      return true;
    },
  };
}
