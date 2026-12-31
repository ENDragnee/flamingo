"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  chargeToRoom,
  getBillPaymentQueryKey,
  listChargeableRoomsOptions,
  listChargeableRoomsQueryKey,
  type BillPayment,
  type GetBillPaymentResponse,
} from "@waldo/api-client";
import { useEffect, useEffectEvent, useState } from "react";
import { isUnanswered, type Refusal } from "@/shared/api-refusal";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useSheetAction } from "@/shared/sheet-action.client";
import {
  isSwitchedOff,
  roomChargedText,
  roomChargeRefusalOf,
  roomsChanged,
  type SentRoomCharge,
} from "../view-models/room-charge";
import { paidBillKeys, pathOf } from "./use-payment";

/** Charge to room, as the sheet offers and sends it. */
export interface RoomCharging {
  /** They may charge rooms, and the API has not said otherwise since the sheet opened. */
  offered: boolean;
  /** The API refused the rooms: the inn is switched off. */
  onSwitchedOff: () => void;
  send: (charge: SentRoomCharge) => void;
  clear: () => void;
  pending: boolean;
  refusal: Refusal | null;
}

/**
 * Pays one part of a bill onto a checked-in guest's folio (FEATURE-0612;
 * EPIC-06/D19). It belongs beside `useRecordPayment`. `allowed`: the server
 * said they hold `inn.folio.charge` when it drew the screen.
 */
export function useRoomCharge(
  billId: string,
  {
    allowed,
    open,
    onOutcome,
  }: { allowed: boolean; open: boolean; onOutcome: (outcome: QueueOutcome) => void },
): RoomCharging {
  const queryClient = useQueryClient();
  const queryKey = getBillPaymentQueryKey(pathOf(billId));
  const [switchedOff, setSwitchedOff] = useState(false);
  const { send, clear, pending, refusal, error } = useSheetAction<SentRoomCharge, BillPayment>({
    name: "Not charged",
    send: async ({ partId, body }, headers) => {
      try {
        return (await chargeToRoom({ ...pathOf(partId), body, headers })).data.data;
      } catch (refused) {
        if (roomsChanged(refused)) {
          void queryClient.invalidateQueries({ queryKey: listChargeableRoomsQueryKey() });
        }
        throw refused;
      }
    },
    doneText: roomChargedText,
    refusalOf: roomChargeRefusalOf,
    queryKey,
    onOutcome,
    onDone: (payment) => {
      queryClient.setQueryData<GetBillPaymentResponse>(queryKey, { data: payment });
      for (const key of paidBillKeys(billId)) {
        void queryClient.invalidateQueries({ queryKey: key });
      }
    },
  });
  // It stays off once the refusal is cleared, until the sheet is opened again.
  const off = open && (switchedOff || isSwitchedOff(error));
  if (off !== switchedOff) setSwitchedOff(off);

  return {
    offered: allowed && !off,
    onSwitchedOff: () => setSwitchedOff(true),
    send,
    clear,
    pending,
    refusal,
  };
}

/** The rooms with a checked-in guest, by number, read each time `enabled` turns on. */
export function useChargeableRooms(enabled: boolean, onSwitchedOff: () => void) {
  const { data, error, isFetching } = useQuery({
    ...listChargeableRoomsOptions(),
    enabled,
    // A guest may have checked out since.
    staleTime: 0,
    // A refusal is an answer: asking again only keeps them waiting for it.
    retry: (failed, refused) => isUnanswered(refused) && failed < 1,
  });
  // What an earlier read was refused is old while the rooms are being read.
  const off = enabled && !isFetching && isSwitchedOff(error);
  const tellOff = useEffectEvent(onSwitchedOff);
  useEffect(() => {
    if (off) tellOff();
  }, [off]);
  return { rooms: data?.data, unread: !data && error !== null && !off };
}
