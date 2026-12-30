"use client";

import type { Room, RoomType } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { useId, useState, type FormEvent } from "react";
import { isGone } from "@/shared/api-refusal";
import {
  Field,
  invalid,
  Outcome,
  Panel,
  SELECT_CLASSES,
  SETUP_BUTTON_CLASSES,
} from "@/shared/panel-form.client";
import { stayText } from "@/shared/inn-words";
import { useAddRoom, useRoomActions } from "../hooks/use-rooms-admin";
import type { Problems } from "../view-models/room-types";
import {
  EMPTY_ROOM,
  isRoomChanged,
  readRoom,
  roomDraft,
  type RoomDraft,
  type RoomRefusal,
} from "../view-models/rooms";

const NONE: Problems = {};

interface RoomFieldsProps {
  draft: RoomDraft;
  types: readonly RoomType[];
  problems: Problems;
  onChange: (change: Partial<RoomDraft>) => void;
}

function RoomFields({ draft, types, problems, onChange }: RoomFieldsProps) {
  const id = useId();
  return (
    <>
      <Field id={`${id}-number`} label="Room number" error={problems["number"]}>
        <Input
          id={`${id}-number`}
          autoComplete="off"
          maxLength={10}
          value={draft.number}
          onChange={(event) => onChange({ number: event.target.value })}
          {...invalid(`${id}-number`, problems["number"])}
        />
      </Field>
      <Field id={`${id}-floor`} label="Floor" error={problems["floor"]}>
        <Input
          id={`${id}-floor`}
          inputMode="numeric"
          autoComplete="off"
          value={draft.floor}
          onChange={(event) => onChange({ floor: event.target.value })}
          {...invalid(`${id}-floor`, problems["floor"])}
        />
      </Field>
      <Field id={`${id}-type`} label="Room type" error={problems["roomTypeId"]}>
        <select
          id={`${id}-type`}
          className={SELECT_CLASSES}
          value={draft.roomTypeId}
          onChange={(event) => onChange({ roomTypeId: event.target.value })}
          {...invalid(`${id}-type`, problems["roomTypeId"])}
        >
          <option value="">Choose a room type…</option>
          {types.map((type) => (
            <option key={type.id} value={type.id}>
              {type.name}
            </option>
          ))}
        </select>
      </Field>
    </>
  );
}

/** Why a write was refused, with the bookings that hold the room. */
function Refused({ refusal }: { refusal: RoomRefusal | null }) {
  return (
    <div role="alert" className="text-sm font-medium text-destructive">
      {refusal?.message}
      {refusal && refusal.bookings.length > 0 && (
        <ul aria-label="Bookings" className="mt-1.5 flex flex-col gap-1 text-foreground">
          {refusal.bookings.map((booking) => (
            <li key={booking.id}>
              <b>{booking.guestName}</b>, {stayText(booking)}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

interface AddRoomPanelProps {
  types: readonly RoomType[];
  onClose: () => void;
}

/** Adds rooms one after another: the floor and type stay for the next one. */
export function AddRoomPanel({ types, onClose }: AddRoomPanelProps) {
  const { add, clear, pending, added, refusal } = useAddRoom();
  const [draft, setDraft] = useState(EMPTY_ROOM);
  const [found, setFound] = useState(NONE);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const { details, problems } = readRoom(draft);
    setFound(problems ?? NONE);
    if (details) add(details, () => setDraft((sent) => ({ ...sent, number: "" })));
  };

  return (
    <Panel title="Add a room" label="Add a room" onClose={onClose}>
      <form noValidate onSubmit={submit} className="flex flex-col gap-4">
        <RoomFields
          draft={draft}
          types={types}
          problems={{ ...refusal?.fields, ...found }}
          onChange={(change) => {
            // What is being saved stays as it was sent.
            if (pending) return;
            setDraft((current) => ({ ...current, ...change }));
            setFound(NONE);
            clear();
          }}
        />
        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={pending} className={SETUP_BUTTON_CLASSES}>
            {pending ? "Adding…" : "Add room"}
          </Button>
          <Outcome
            done={added ? `Added room ${added.number}.` : null}
            refusal={refusal?.message ?? null}
          />
        </div>
      </form>
    </Panel>
  );
}

interface EditRoomPanelProps extends AddRoomPanelProps {
  /** As it is now, or as it last was once it is `gone`. */
  room: Room;
  /** It left the list while it was open here: someone else removed it. */
  gone: boolean;
  onRemoved: () => void;
}

/** Changes a room's number, floor or type, or removes it (EPIC-06/D5). */
export function EditRoomPanel({ room, gone, types, onClose, onRemoved }: EditRoomPanelProps) {
  const { edit, remove } = useRoomActions(room, onRemoved);
  /** What was typed, and the version it started from. Until then the form follows the saved room. */
  const [typed, setTyped] = useState<{ draft: RoomDraft; version: number } | null>(null);
  const [found, setFound] = useState(NONE);
  /** The version of the room admin was asked about removing. */
  const [confirming, setConfirming] = useState<number | null>(null);
  const draft = typed?.draft ?? roomDraft(room);
  const version = typed?.version ?? room.version;
  const changed = isRoomChanged(draft, room);
  const busy = edit.pending || remove.pending;

  const removeRefused = (error: unknown) => {
    setConfirming(null);
    // Changed meanwhile: show it as it is now.
    if (isGone(error)) setTyped(null);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy || !changed) return;
    const { details, problems } = readRoom(draft);
    setFound(problems ?? NONE);
    if (details) edit.save({ ...details, version }, () => setTyped(null));
  };

  return (
    <Panel title={`Room ${room.number}`} label={`Edit room ${room.number}`} onClose={onClose}>
      {gone && !remove.pending ? (
        <p role="alert" className="font-medium text-destructive">
          Someone else removed this room.
        </p>
      ) : (
        <>
          <form noValidate onSubmit={submit} className="flex flex-col gap-4">
            <RoomFields
              draft={draft}
              types={types}
              problems={{ ...edit.refusal?.fields, ...found }}
              onChange={(change) => {
                if (busy) return;
                setTyped({ draft: { ...draft, ...change }, version });
                setFound(NONE);
                edit.clear();
                remove.clear();
              }}
            />
            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" disabled={busy || !changed} className={SETUP_BUTTON_CLASSES}>
                {edit.pending ? "Saving…" : "Save room"}
              </Button>
              <output className="text-sm font-semibold text-ready">
                {edit.done && !changed ? "Saved" : null}
              </output>
              <Refused refusal={edit.refusal} />
            </div>
          </form>
          <div className="flex flex-col gap-3 border-t pt-4">
            {confirming === null ? (
              <Button
                type="button"
                variant="outline"
                className="self-start border-destructive text-destructive"
                disabled={busy}
                onClick={() => {
                  remove.clear();
                  setConfirming(room.version);
                }}
              >
                Remove
              </Button>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  Room {room.number} can no longer be booked. Its past stays are kept.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    disabled={busy}
                    className="bg-destructive text-on-tone hover:bg-destructive hover:brightness-110"
                    onClick={() => remove.run(confirming, removeRefused)}
                  >
                    {remove.pending ? "Removing…" : `Remove room ${room.number}`}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    disabled={busy}
                    onClick={() => setConfirming(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </>
            )}
            <Refused refusal={remove.refusal} />
          </div>
        </>
      )}
    </Panel>
  );
}
