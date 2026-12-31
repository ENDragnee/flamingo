"use client";

import { useQueries, useQueryClient, type QueryKey } from "@tanstack/react-query";
import {
  authorizeCharge,
  cancelCharge,
  getChargeOptions,
  getChargeQueryKey,
  type Charge,
  type GetChargeResponse,
} from "@waldo/api-client";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { isUnanswered, refusalReason, type Refusal } from "./api-refusal";
import {
  chargeRefusalOf,
  codeSentText,
  followCharges,
  overText,
  READ_EVERY_MS,
  shownCharge,
  unreadText,
  type ChargeTarget,
  type Followed,
  type SentCharge,
  type SentCode,
  type ShownCharge,
} from "./charges";
import type { QueueOutcome } from "./queue-action.client";
import { useSheetAction } from "./sheet-action.client";

const pathOf = (id: string) => ({ path: { id } });

/** The guest's charges, as a sheet shows and changes them. `Body` is what one is started with. */
export interface Charging<Body> {
  /** The target's last charge, and why it can't be read now. */
  of: (target: ChargeTarget) => { shown: ShownCharge | null; unread: string | null };
  /** Forgets the target's last charge once something else came of it. */
  forget: (targetId: string) => void;
  start: (charge: Omit<SentCharge<Body>, "after">) => void;
  /** Sends the last start again as it was, under its own key when no answer came. */
  startAgain: () => void;
  enterCode: (code: SentCode) => void;
  cancel: (chargeId: string) => void;
  clear: () => void;
  pending: boolean;
  startRefusal: Refusal | null;
  /** No answer came to the start, so there may be a charge. */
  startUnanswered: boolean;
  /** The method has no provider now, so it is entered by hand (EPIC-04/D10). */
  unavailable: boolean;
  codeRefusal: Refusal | null;
  cancelRefusal: Refusal | null;
}

interface ChargesOptions<Body> {
  /** What can be charged, each with the charge that waits on it; `undefined` until it is known. */
  targets: readonly ChargeTarget[] | undefined;
  /** Whether the charges are read now. */
  open: boolean;
  /** Starts a charge on one target. */
  send: (charge: SentCharge<Body>, headers: { "idempotency-key": string }) => Promise<Charge>;
  /** Why one could not be started. */
  refusalOf: (error: unknown) => Refusal;
  /** The query the targets come from. */
  queryKey: QueryKey;
  /** What else a charge that was paid changes. */
  paidKeys: readonly QueryKey[];
  /** Keeps a start that got no answer when the screen is left (`useSheetAction`). */
  keepsUnanswered?: boolean;
  onOutcome: (outcome: QueueOutcome) => void;
  /** A charge came to its end, however that was learned. */
  onOver: (outcome: QueueOutcome, charge: Charge) => void;
}

/**
 * Charges the guest's phone, or a card on the provider's form, for a part of a
 * bill (EPIC-04/D8) or a folio (EPIC-06/D17). It follows every charge that
 * waits on `targets`, whoever started it, until the API says it is over. It
 * belongs above the sheet's own contents, as `useSheetAction` does.
 */
export function useCharges<Body>({
  targets,
  open,
  send,
  refusalOf,
  queryKey,
  paidKeys,
  keepsUnanswered = false,
  onOutcome,
  onOver,
}: ChargesOptions<Body>): Charging<Body> {
  const queryClient = useQueryClient();
  const [followed, setFollowed] = useState<Followed>({});
  const following = targets ? followCharges(followed, targets) : followed;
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
    for (const key of charge.status === "succeeded" ? [queryKey, ...paidKeys] : [queryKey]) {
      void queryClient.invalidateQueries({ queryKey: key });
    }
    onOver({ done: overText(charge), refusal: null }, charge);
  });
  useEffect(() => {
    for (const { data } of charges) if (data) tell(data.data);
  }, [charges]);

  const show = (charge: Charge) =>
    queryClient.setQueryData<GetChargeResponse>(getChargeQueryKey(pathOf(charge.id)), {
      data: charge,
    });
  const [started, setStarted] = useState<SentCharge<Body> | null>(null);
  // Which charge is being acted on: it is read again after, also when refused.
  const [acting, setActing] = useState("");
  const chargeKey = getChargeQueryKey(pathOf(acting));

  const starting = useSheetAction<SentCharge<Body>, Charge>(
    {
      name: "Not charged",
      send,
      doneText: () => "",
      refusalOf,
      // Read after a refusal too: `charge_pending` means one waits that isn't shown.
      queryKey,
      onOutcome,
      onDone: (charge) => {
        show(charge);
        const targetId = charge.billPartId ?? charge.folioId;
        if (targetId) setFollowed((before) => ({ ...before, [targetId]: charge.id }));
      },
    },
    { keepsUnanswered },
  );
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

  const unavailable = refusalReason(starting.error) === "provider_unavailable";

  return {
    of: (target) => {
      const id = following[target.id];
      const found = charges[Object.keys(following).indexOf(target.id)];
      return {
        shown: shownCharge(target, id ? found?.data?.data : undefined),
        unread: found?.error ? unreadText(found.error) : null,
      };
    },
    forget: (targetId) => setFollowed(({ [targetId]: _forgotten, ...others }) => others),
    start: (charge) => {
      const sent = { ...charge, after: following[charge.targetId] ?? null };
      setStarted(sent);
      starting.send(sent);
    },
    startAgain: () => {
      if (started) starting.send(started);
    },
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
    // "No provider" is a 503, and an answer all the same.
    startUnanswered: starting.unanswered && !unavailable,
    unavailable,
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
