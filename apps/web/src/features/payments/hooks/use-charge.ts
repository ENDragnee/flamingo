"use client";

import { useQueries, useQueryClient } from "@tanstack/react-query";
import {
  authorizeCharge,
  cancelCharge,
  getChargeOptions,
  getChargeQueryKey,
  getBillPaymentQueryKey,
  startCharge,
  type BillPart,
  type BillPayment,
  type Charge,
  type GetChargeResponse,
} from "@waldo/api-client";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { isUnanswered, refusalReason, type Refusal } from "@/shared/api-refusal";
import type { QueueOutcome } from "@/shared/queue-action.client";
import {
  chargeRefusalOf,
  codeSentText,
  followCharges,
  overText,
  partCharge,
  READ_EVERY_MS,
  unreadText,
  type Followed,
  type PartCharge,
  type SentCharge,
  type SentCode,
} from "../view-models/charges";
import { paymentRefusalOf } from "../view-models/payments";
import { pathOf, paidBillKeys, useSheetAction } from "./use-payment";

/** The guest's charges on a bill, as the sheet shows and changes them. */
export interface Charging {
  /** The part's last charge, and why it can't be read now. */
  of: (part: BillPart) => { shown: PartCharge | null; unread: string | null };
  start: (charge: Omit<SentCharge, "after">) => void;
  enterCode: (code: SentCode) => void;
  cancel: (chargeId: string) => void;
  clear: () => void;
  pending: boolean;
  startRefusal: Refusal | null;
  /** The method has no provider now, so it is entered by hand (EPIC-04/D10). */
  unavailable: boolean;
  codeRefusal: Refusal | null;
  cancelRefusal: Refusal | null;
}

interface ChargesOptions {
  payment: BillPayment | undefined;
  open: boolean;
  onOutcome: (outcome: QueueOutcome) => void;
  /** A charge came to its end, however that was learned. */
  onOver: (outcome: QueueOutcome) => void;
}

/**
 * Charges the guest's phone, or a card on the provider's form (FEATURE-0411),
 * for one part of a bill (FEATURE-0410, task 10.9; EPIC-04/D8). It follows every charge that waits on the bill, whoever started
 * it, until the API says it is over. It belongs beside `useRecordPayment`.
 */
export function useCharges(
  billId: string,
  { payment, open, onOutcome, onOver }: ChargesOptions,
): Charging {
  const queryClient = useQueryClient();
  const [followed, setFollowed] = useState<Followed>({});
  const following = payment ? followCharges(followed, payment.parts) : followed;
  if (following !== followed) setFollowed(following);

  const charges = useQueries({
    queries: Object.values(following).map((id) => ({
      ...getChargeOptions(pathOf(id)),
      enabled: open,
      staleTime: 0,
      refetchInterval: ({
        state: { data, error },
      }: {
        state: { data: GetChargeResponse | undefined; error: unknown };
      }) => {
        if (data && data.data.status !== "pending") return false;
        return error && !isUnanswered(error) ? false : READ_EVERY_MS;
      },
    })),
  });

  // Next keeps this screen when it is left; how a charge ended is old by then.
  useLayoutEffect(() => () => setFollowed({}), []);

  const told = useRef(new Set<string>());
  const tell = useEffectEvent((charge: Charge) => {
    // One cancelled can still turn out to be paid (EPIC-04/D9).
    const end = `${charge.id} ${charge.status}`;
    if (charge.status === "pending" || told.current.has(end)) return;
    told.current.add(end);
    for (const queryKey of charge.status === "succeeded"
      ? [getBillPaymentQueryKey(pathOf(billId)), ...paidBillKeys(billId)]
      : [getBillPaymentQueryKey(pathOf(billId))]) {
      void queryClient.invalidateQueries({ queryKey });
    }
    onOver({ done: overText(charge), refusal: null });
  });
  useEffect(() => {
    for (const { data } of charges) if (data) tell(data.data);
  }, [charges]);

  const show = (charge: Charge) =>
    queryClient.setQueryData<GetChargeResponse>(getChargeQueryKey(pathOf(charge.id)), {
      data: charge,
    });
  // Which charge is being acted on: it is read again after, also when refused.
  const [acting, setActing] = useState("");
  const chargeKey = getChargeQueryKey(pathOf(acting));

  const starting = useSheetAction<SentCharge, Charge>({
    name: "Not charged",
    send: async ({ partId, body }, headers) =>
      (await startCharge({ ...pathOf(partId), body, headers })).data.data,
    doneText: () => "",
    refusalOf: paymentRefusalOf,
    // Read after a refusal too: `charge_pending` means one waits that isn't shown.
    queryKey: getBillPaymentQueryKey(pathOf(billId)),
    onOutcome,
    onDone: (charge) => {
      show(charge);
      const { billPartId } = charge;
      if (billPartId) setFollowed((before) => ({ ...before, [billPartId]: charge.id }));
    },
  });
  const entering = useSheetAction<SentCode, Charge>({
    name: "Code not entered",
    send: async ({ chargeId, code }, headers) =>
      (await authorizeCharge({ ...pathOf(chargeId), body: { code }, headers })).data.data,
    doneText: (_sent, charge) => codeSentText(charge),
    refusalOf: chargeRefusalOf,
    queryKey: chargeKey,
    onOutcome,
    onDone: show,
  });
  const cancelling = useSheetAction<string, Charge>({
    name: "Not cancelled",
    send: async (chargeId, headers) =>
      (await cancelCharge({ ...pathOf(chargeId), headers })).data.data,
    // The answer can also be that the guest had paid: `tell` says which.
    doneText: () => "",
    refusalOf: chargeRefusalOf,
    queryKey: chargeKey,
    onOutcome,
    onDone: show,
  });

  return {
    of: (part) => {
      const id = following[part.id];
      const found = charges[Object.keys(following).indexOf(part.id)];
      return {
        shown: partCharge(part, id ? found?.data?.data : undefined),
        unread: found?.error ? unreadText(found.error) : null,
      };
    },
    start: (charge) => starting.send({ ...charge, after: following[charge.partId] ?? null }),
    enterCode: (code) => {
      setActing(code.chargeId);
      entering.send(code);
    },
    cancel: (chargeId) => {
      setActing(chargeId);
      cancelling.send(chargeId);
    },
    clear: () => {
      starting.clear();
      entering.clear();
      cancelling.clear();
    },
    pending: starting.pending || entering.pending || cancelling.pending,
    startRefusal: starting.refusal,
    unavailable: refusalReason(starting.error) === "provider_unavailable",
    codeRefusal: entering.refusal,
    cancelRefusal: cancelling.refusal,
  };
}

/** The time, read every second while something counts down. */
export function useSeconds(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(timer);
  }, []);
  return now;
}
