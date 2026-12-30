"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  changeRoomStatus,
  getHousekeepingBoardOptions,
  getHousekeepingBoardQueryKey,
  type HousekeepingRoom,
} from "@waldo/api-client";
import type { RoomStep } from "../view-models/rooms";

/** The board in the server's order, live through the staff frame's one listener (ARCH-007 §7). */
export function useHousekeepingBoard() {
  const { data, error } = useQuery(getHousekeepingBoardOptions());
  return { board: data?.data, error: data ? null : error };
}

/** A step on a room, as the screen showed it. */
export interface RoomChange {
  room: HousekeepingRoom;
  step: RoomStep;
}

interface RoomChangeOptions {
  onDone: (change: RoomChange) => void;
  onRefused?: (error: unknown, change: RoomChange) => void;
}

/**
 * Moves a room on (EPIC-06/D20). The route takes no `Idempotency-Key`: the
 * version read guards it, so a step sent twice is refused the second time.
 */
export function useRoomChange({ onDone, onRefused }: RoomChangeOptions) {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ room, step }: RoomChange) =>
      changeRoomStatus({ path: { id: room.id }, body: { ...step, version: room.version } }),
    onSuccess: (_answer, change) => onDone(change),
    onError: (error, change) => onRefused?.(error, change),
    // Also after a refusal. It stays pending until the board is read, so a
    // second tap can't act on a room that has moved on.
    onSettled: () => queryClient.invalidateQueries({ queryKey: getHousekeepingBoardQueryKey() }),
  });
  return {
    change: mutation.mutate,
    clear: mutation.reset,
    pending: mutation.isPending,
    error: mutation.error,
  };
}
