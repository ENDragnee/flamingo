"use client";

import type { ChargeableRoom } from "@waldo/api-client";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";

interface RoomFieldProps {
  id: string;
  /** The rooms with a checked-in guest; `undefined` until they are known. */
  rooms: readonly ChargeableRoom[] | undefined;
  chosen: string;
  error: string | undefined;
  onChoose: (roomId: string) => void;
}

/** The room to charge, by number only: who stays in it is never shown (EPIC-06/D19). */
export function RoomField({ id, rooms, chosen, error, onChoose }: RoomFieldProps) {
  if (!rooms)
    return <div aria-hidden="true" className="h-11 animate-pulse rounded-md bg-secondary" />;
  return (
    <Field id={id} label="Room" error={error}>
      <select
        id={id}
        className={SELECT_CLASSES}
        value={chosen}
        onChange={(event) => onChoose(event.target.value)}
        {...invalid(id, error)}
      >
        <option value="">Choose a room</option>
        {rooms.map(({ roomId, number }) => (
          <option key={roomId} value={roomId}>
            {number}
          </option>
        ))}
      </select>
    </Field>
  );
}
