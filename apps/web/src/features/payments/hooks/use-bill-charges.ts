"use client";

import {
  getBillPaymentQueryKey,
  startCharge,
  type BillPayment,
  type StartCharge,
} from "@waldo/api-client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useCharges, type Charging } from "@/shared/use-charges.client";
import { paymentRefusalOf } from "../view-models/payments";
import { paidBillKeys, pathOf } from "./use-payment";

/** A bill's charges, as its sheet shows and changes them. */
export type BillCharging = Charging<StartCharge>;

interface BillChargesOptions {
  payment: BillPayment | undefined;
  open: boolean;
  onOutcome: (outcome: QueueOutcome) => void;
  onOver: (outcome: QueueOutcome) => void;
}

/**
 * Charges the guest for one part of a bill (FEATURE-0410, task 10.9;
 * EPIC-04/D8). It belongs beside `useRecordPayment`.
 */
export const useBillCharges = (
  billId: string,
  { payment, ...options }: BillChargesOptions,
): BillCharging =>
  useCharges<StartCharge>({
    ...options,
    targets: payment?.parts,
    send: async ({ targetId, body }, headers) =>
      (await startCharge({ ...pathOf(targetId), body, headers })).data.data,
    refusalOf: paymentRefusalOf,
    queryKey: getBillPaymentQueryKey(pathOf(billId)),
    paidKeys: paidBillKeys(billId),
  });
