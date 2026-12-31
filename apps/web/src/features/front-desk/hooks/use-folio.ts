"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  getFolio,
  getFolioQueryKey,
  recordFolioPayment,
  reverseFolioLine,
  startFolioCharge,
  type BookingWithContact,
  type Charge,
  type Folio,
  type FolioPayment,
  type StartFolioCharge,
} from "@waldo/api-client";
import { useState } from "react";
import { isUnanswered } from "@/shared/api-refusal";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { sendStep } from "@/shared/send-step";
import { useSheetAction } from "@/shared/sheet-action.client";
import { useCharges, type Charging } from "@/shared/use-charges.client";
import {
  chargeTargetOf,
  folioPaymentRefusalOf,
  reversalRefusalOf,
  reversedText,
  takenText,
  type SentReversal,
} from "../view-models/folio";

/** Every open list and board: a balance is on the room board and the bookings too. */
const EVERYTHING = [] as const;

const folioKey = (bookingId: string, staffId: string) => [
  ...getFolioQueryKey({ path: { id: bookingId } }),
  staffId,
];

/**
 * A booking's folio, live through the staff frame's one listener (ARCH-007
 * §7), and cached for this person only, as the booking is. `null` while the
 * booking has none, and nothing at all for someone who may not see it.
 */
export function useFolio(
  { id, folioId }: Pick<BookingWithContact, "id" | "folioId">,
  { staffId, allowed }: { staffId: string; allowed: boolean },
) {
  const { data, error } = useQuery({
    queryKey: folioKey(id, staffId),
    queryFn: async ({ signal }): Promise<Folio | null> => {
      try {
        return (await getFolio({ path: { id }, signal, throwOnError: true })).data.data;
      } catch (failure) {
        if (failure instanceof ApiError && failure.code === "not_found") return null;
        throw failure;
      }
    },
    // It opens at check-in (EPIC-06/D16).
    enabled: allowed && folioId !== null,
    // Money is taken by it.
    staleTime: 0,
    retry: (failures, failure) => isUnanswered(failure) && failures < 3,
  });
  return { folio: data, error: data === undefined ? error : null };
}

/** Shows a folio as a write answered it, before it is read again. */
export function useShowFolio(staffId: string) {
  const queryClient = useQueryClient();
  return (folio: Folio) =>
    queryClient.setQueryData<Folio | null>(folioKey(folio.booking.id, staffId), folio);
}

interface FolioWriteOptions {
  staffId: string;
  onOutcome: (outcome: QueueOutcome) => void;
}

/**
 * Takes a payment on the folio: cash, card with its POS reference, or by
 * hand (EPIC-06/D17). A folio takes part of what is due, so a payment sent
 * again under another key would be a second one: while `unanswered`, only the
 * very same request may go again.
 */
export function useTakeFolioPayment(folioId: string, { staffId, onOutcome }: FolioWriteOptions) {
  return useSheetAction<FolioPayment, Folio>(
    {
      name: "Not taken",
      send: (body, headers) =>
        sendStep(recordFolioPayment({ path: { id: folioId }, body, headers, throwOnError: true })),
      doneText: takenText,
      refusalOf: folioPaymentRefusalOf,
      queryKey: EVERYTHING,
      onOutcome,
      onDone: useShowFolio(staffId),
    },
    { keepsUnanswered: true },
  );
}

/** A folio's charges, as its sheet shows and changes them. */
export type FolioCharging = Charging<StartFolioCharge>;

/**
 * Charges the guest's phone or card for the folio (EPIC-06/D17). It follows
 * one that waits also while the sheet is closed, so the page can say what
 * became of it.
 */
export const useFolioCharges = (
  folio: Folio | null | undefined,
  options: {
    onOutcome: (outcome: QueueOutcome) => void;
    onOver: (outcome: QueueOutcome, charge: Charge) => void;
  },
): FolioCharging =>
  useCharges<StartFolioCharge>({
    ...options,
    targets: folio ? [chargeTargetOf(folio)] : undefined,
    open: true,
    send: ({ targetId, body }, headers) =>
      sendStep(startFolioCharge({ path: { id: targetId }, body, headers, throwOnError: true })),
    refusalOf: folioPaymentRefusalOf,
    queryKey: EVERYTHING,
    paidKeys: [],
    keepsUnanswered: true,
  });

/** Reverses a night or a charged bill, and may post the bill to another room's folio (EPIC-06/D18). */
export function useReverseLine(folioId: string, { staffId, onOutcome }: FolioWriteOptions) {
  const [sent, setSent] = useState<SentReversal | null>(null);
  const { send, ...reversing } = useSheetAction<SentReversal, Folio>(
    {
      name: "Not reversed",
      send: ({ lineId, body }, headers) =>
        sendStep(
          reverseFolioLine({ path: { id: folioId, lineId }, body, headers, throwOnError: true }),
        ),
      doneText: reversedText,
      refusalOf: reversalRefusalOf,
      queryKey: EVERYTHING,
      onOutcome,
      onDone: useShowFolio(staffId),
    },
    { keepsUnanswered: true },
  );
  return {
    ...reversing,
    send: (reversal: SentReversal) => {
      setSent(reversal);
      send(reversal);
    },
    /** What was sent last, to send the very same again. */
    sent,
  };
}
