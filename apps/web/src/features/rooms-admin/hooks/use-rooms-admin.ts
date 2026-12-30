"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createRoomMutation,
  createRoomTypeMutation,
  listRoomsOptions,
  listRoomsQueryKey,
  listRoomTypesOptions,
  listRoomTypesQueryKey,
  removeRoomMutation,
  updateRoomMutation,
  updateRoomTypeMutation,
  type CreateRoom,
  type CreateRoomType,
  type Room,
  type RoomType,
  type UpdateRoom,
  type UpdateRoomType,
} from "@waldo/api-client";
import { isGone } from "@/shared/api-refusal";
import { roomTypeRefusalOf } from "../view-models/room-types";
import { addRoomRefusalOf, roomRefusalOf } from "../view-models/rooms";

/** The room types and the rooms. `inn` is undefined until both are loaded. */
export function useInn() {
  const types = useQuery(listRoomTypesOptions());
  const rooms = useQuery(listRoomsOptions());
  const inn =
    types.data && rooms.data ? { types: types.data.data, rooms: rooms.data.data } : undefined;
  return { inn, error: inn ? null : (types.error ?? rooms.error) };
}

/**
 * After a write both lists are read again: a type counts its rooms, and a
 * room names its type. So they are after a lost race, to show what is saved.
 */
function useReadAgain() {
  const queryClient = useQueryClient();
  const readAgain = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: listRoomTypesQueryKey() }),
      queryClient.invalidateQueries({ queryKey: listRoomsQueryKey() }),
    ]);
  return {
    onSuccess: readAgain,
    onError: async (error: unknown) => {
      if (isGone(error)) await readAgain();
    },
  };
}

/** Runs `onSettled` once the form should show what is saved: it was, or someone else's change was. */
const settling = (onSettled: () => void) => ({
  onSuccess: onSettled,
  onError: (error: unknown) => {
    if (isGone(error)) onSettled();
  },
});

export function useAddRoomType() {
  const add = useMutation({ ...createRoomTypeMutation(), ...useReadAgain() });
  return {
    add: (body: CreateRoomType, onAdded: () => void) =>
      add.mutate({ body }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? roomTypeRefusalOf(add.error) : null,
  };
}

export function useEditRoomType({ id }: RoomType) {
  const edit = useMutation({ ...updateRoomTypeMutation(), ...useReadAgain() });
  return {
    /** `version` is the type's when the edit began (DEC-0020). */
    save: (body: UpdateRoomType, onSettled: () => void) =>
      edit.mutate({ path: { id }, body }, settling(onSettled)),
    clear: edit.reset,
    pending: edit.isPending,
    done: edit.isSuccess,
    refusal: edit.error ? roomTypeRefusalOf(edit.error) : null,
  };
}

export function useAddRoom() {
  const add = useMutation({ ...createRoomMutation(), ...useReadAgain() });
  return {
    add: (body: CreateRoom, onAdded: () => void) => add.mutate({ body }, { onSuccess: onAdded }),
    clear: add.reset,
    pending: add.isPending,
    added: add.data?.data,
    refusal: add.error ? addRoomRefusalOf(add.error) : null,
  };
}

/** The writes on one room, each with its own refusal. */
export function useRoomActions(room: Room, onRemoved: () => void) {
  const readAgain = useReadAgain();
  const edit = useMutation({ ...updateRoomMutation(), ...readAgain });
  const remove = useMutation({
    ...removeRoomMutation(),
    ...readAgain,
    onSuccess: () => {
      // First, so the room is never seen to be missing from the list while open.
      onRemoved();
      return readAgain.onSuccess();
    },
  });
  const path = { id: room.id };
  return {
    edit: {
      /** `version` is the room's when the edit began (DEC-0020). */
      save: (body: UpdateRoom, onSettled: () => void) =>
        edit.mutate({ path, body }, settling(onSettled)),
      clear: edit.reset,
      pending: edit.isPending,
      done: edit.isSuccess,
      refusal: edit.error ? roomRefusalOf(edit.error, room, "save") : null,
    },
    remove: {
      /** `version` is the room's when the removal was asked about. */
      run: (version: number, onRefused: (error: unknown) => void) =>
        remove.mutate({ path, body: { version } }, { onError: onRefused }),
      clear: remove.reset,
      pending: remove.isPending,
      refusal: remove.error ? roomRefusalOf(remove.error, room, "remove") : null,
    },
  };
}
