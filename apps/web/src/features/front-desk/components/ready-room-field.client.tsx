"use client";

import { useId } from "react";
import { ROOM_STATUS } from "@/shared/inn-words";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { StayRoom } from "../view-models/check-in";

interface ReadyRoomFieldProps {
  /** The rooms free for the stay, whatever their status. */
  rooms: readonly StayRoom[];
  value: string;
  error: string | undefined;
  onChange: (roomId: string) => void;
}

/** The room a guest is checked in to: a ready one. The others are named with what they wait for. */
export function ReadyRoomField({ rooms, value, error, onChange }: ReadyRoomFieldProps) {
  const id = useId();
  const ready = rooms.filter(({ status }) => status === "ready");
  const others = rooms.filter(({ status }) => status !== "ready");
  return (
    <div className="flex flex-col gap-1.5">
      <Field id={id} label="Ready room" error={error}>
        <select
          id={id}
          className={SELECT_CLASSES}
          value={ready.some((room) => room.id === value) ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          {...invalid(id, error)}
        >
          <option value="">{ready.length > 0 ? "Choose a ready room…" : "No room is ready"}</option>
          {ready.map((room) => (
            <option key={room.id} value={room.id}>
              Room {room.number}
              {room.booked && ", the booked room"}
            </option>
          ))}
        </select>
      </Field>
      {others.length > 0 && (
        <p className="text-sm text-muted-foreground">
          Not ready:{" "}
          {others
            .map(
              ({ number, status, booked }) =>
                `${number} (${booked ? "the booked room, " : ""}${ROOM_STATUS[status].label.toLowerCase()})`,
            )
            .join(", ")}
        </p>
      )}
    </div>
  );
}
