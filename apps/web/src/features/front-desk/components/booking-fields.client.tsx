"use client";

import type { RoomBoard } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { useId } from "react";
import { dateText, ROOM_STATUS } from "@/shared/inn-words";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import { partyText } from "@/shared/reservation-words";
import {
  daysAfter,
  freeText,
  isFull,
  lastStart,
  roomsToChoose,
  stayOf,
  surnameOf,
  withCheckIn,
  type BookingDraft,
  type Problems,
  type TypeAvailability,
} from "../view-models/booking-form";
import { nightsText } from "../view-models/bookings";
import { nightsBetween } from "@waldo/contracts";

interface FieldsProps {
  draft: BookingDraft;
  problems: Problems;
  /** What is being sent can't be changed; `onChange` is the form's to ignore. */
  locked: boolean;
  onChange: (change: Partial<BookingDraft>) => void;
}

/** Who is staying. The surname is the name's last word until staff change it (EPIC-06/D8). */
export function GuestFields({ draft, problems, locked, onChange }: FieldsProps) {
  const id = useId();
  return (
    <div className="grid gap-4 min-[640px]:grid-cols-2">
      <Field id={`${id}-name`} label="Guest name" error={problems["fullName"]}>
        <Input
          id={`${id}-name`}
          autoComplete="off"
          maxLength={100}
          readOnly={locked}
          value={draft.fullName}
          onChange={(event) => onChange({ fullName: event.target.value })}
          {...invalid(`${id}-name`, problems["fullName"])}
        />
      </Field>
      <Field id={`${id}-surname`} label="Surname" error={problems["surname"]}>
        <Input
          id={`${id}-surname`}
          autoComplete="off"
          maxLength={60}
          readOnly={locked}
          value={surnameOf(draft)}
          onChange={(event) => onChange({ surname: event.target.value })}
          {...invalid(`${id}-surname`, problems["surname"])}
        />
      </Field>
      <Field id={`${id}-phone`} label="Phone" error={problems["phone"]}>
        <Input
          id={`${id}-phone`}
          type="tel"
          autoComplete="off"
          readOnly={locked}
          value={draft.phone}
          onChange={(event) => onChange({ phone: event.target.value })}
          {...invalid(`${id}-phone`, problems["phone"])}
        />
      </Field>
    </div>
  );
}

interface StayFieldsProps extends FieldsProps {
  /** The inn's dates and times, once they are read. */
  board: RoomBoard | undefined;
  availability: {
    types: readonly TypeAvailability[] | undefined;
    current: boolean;
    failed: boolean;
  };
  /** The room of the booking being changed, which its own nights keep off the free list. */
  ownRoom?: BookingDraft["room"];
}

/** When, how many, and any room of a type or one room, with what is free (EPIC-06/D7, D8). */
export function StayFields({
  draft,
  problems,
  locked,
  onChange,
  board,
  availability,
  ownRoom = null,
}: StayFieldsProps) {
  const id = useId();
  const { checkInDate, checkOutDate, roomTypeId, room } = draft;
  const stay = stayOf(draft);
  return (
    <>
      <div className="grid gap-4 min-[640px]:grid-cols-[1fr_1fr_6rem]">
        <Field id={`${id}-in`} label="Check-in" error={problems["checkInDate"]}>
          <Input
            id={`${id}-in`}
            type="date"
            min={board?.currentNight}
            max={board && lastStart(board.today)}
            readOnly={locked}
            value={checkInDate}
            onChange={(event) => onChange(withCheckIn(draft, event.target.value))}
            {...invalid(`${id}-in`, problems["checkInDate"])}
          />
        </Field>
        <Field id={`${id}-out`} label="Check-out" error={problems["checkOutDate"]}>
          <Input
            id={`${id}-out`}
            type="date"
            min={daysAfter(checkInDate, 1)}
            readOnly={locked}
            value={checkOutDate}
            onChange={(event) => onChange({ checkOutDate: event.target.value })}
            {...invalid(`${id}-out`, problems["checkOutDate"])}
          />
        </Field>
        <Field id={`${id}-guests`} label="Guests" error={problems["guests"]}>
          <Input
            id={`${id}-guests`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={2}
            readOnly={locked}
            value={draft.guests}
            onChange={(event) => onChange({ guests: event.target.value })}
            {...invalid(`${id}-guests`, problems["guests"])}
          />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        {stay && `${nightsText(nightsBetween(stay.from, stay.to))}. `}
        {board && `Check-in from ${board.checkInTime}, check-out by ${board.checkOutTime}. `}
        {board && board.currentNight < board.today && (
          <>
            The night of {dateText(board.currentNight)} lasts until {board.checkOutTime}, so a stay
            may still start on it.
          </>
        )}
      </p>
      <TypeChoice
        id={`${id}-type`}
        selected={roomTypeId}
        error={problems["roomTypeId"]}
        datesFit={stay !== null}
        availability={availability}
        onSelect={(next) => {
          if (next !== roomTypeId) onChange({ roomTypeId: next, room: null });
        }}
      />
      {roomTypeId && (
        <RoomChoice
          id={`${id}-room`}
          type={availability.types?.find(({ roomType }) => roomType.id === roomTypeId)}
          current={availability.current}
          room={room}
          ownRoom={ownRoom}
          error={problems["roomId"]}
          onSelect={(next) => onChange({ room: next })}
        />
      )}
      <Field id={`${id}-note`} label="Note (optional)" error={problems["note"]}>
        <Input
          id={`${id}-note`}
          autoComplete="off"
          maxLength={500}
          readOnly={locked}
          value={draft.note}
          onChange={(event) => onChange({ note: event.target.value })}
          {...invalid(`${id}-note`, problems["note"])}
        />
      </Field>
    </>
  );
}

interface TypeChoiceProps {
  id: string;
  selected: string | null;
  error: string | undefined;
  datesFit: boolean;
  availability: StayFieldsProps["availability"];
  onSelect: (roomTypeId: string) => void;
}

/** A full type can still be chosen: the counts are a help, and the API decides (EPIC-06/D7). */
function TypeChoice({ id, selected, error, datesFit, availability, onSelect }: TypeChoiceProps) {
  const { types, current, failed } = availability;
  return (
    <fieldset
      role="radiogroup"
      className="flex min-w-0 flex-col gap-2"
      {...invalid(id, error)}
      aria-busy={datesFit && !current && !failed}
    >
      <legend className="mb-2 font-semibold">Room type</legend>
      {failed && (
        <p role="alert" className="text-sm font-medium text-destructive">
          Couldn&apos;t read the free rooms. Close this and open it again.
        </p>
      )}
      {types?.length === 0 && (
        <p className="text-sm text-muted-foreground">There are no room types yet.</p>
      )}
      {!types && !failed && (
        <div aria-hidden="true" className="h-24 animate-pulse rounded-md bg-secondary" />
      )}
      {types?.map((type) => {
        const { roomType, nightlyRate, maxGuests } = type;
        return (
          <label
            key={roomType.id}
            className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-card px-3.5 py-2 has-checked:border-role-front-desk has-checked:bg-role-front-desk-soft has-focus-visible:ring-2 has-focus-visible:ring-ring"
          >
            <input
              type="radio"
              name={id}
              className="size-4 shrink-0 accent-role-front-desk outline-none"
              checked={roomType.id === selected}
              onChange={() => onSelect(roomType.id)}
            />
            <span className="min-w-0 flex-1 break-words">
              <b>{roomType.name}</b>{" "}
              <span className="block text-sm text-muted-foreground">
                <Money amount={santim(nightlyRate)} /> a night, up to {partyText(maxGuests)}
              </span>
            </span>{" "}
            <span
              className={
                current && isFull(type)
                  ? "max-w-[45%] text-right text-sm font-semibold text-destructive"
                  : "max-w-[45%] text-right text-sm font-semibold"
              }
            >
              {current ? freeText(type) : datesFit ? "Checking…" : null}
            </span>
          </label>
        );
      })}
      {error && (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}

interface RoomChoiceProps {
  id: string;
  type: TypeAvailability | undefined;
  current: boolean;
  room: BookingDraft["room"];
  ownRoom: BookingDraft["room"];
  error: string | undefined;
  onSelect: (room: BookingDraft["room"]) => void;
}

/** Any room of the type, or one that is free. The chosen one stays when other dates take it away. */
function RoomChoice({ id, type, current, room, ownRoom, error, onSelect }: RoomChoiceProps) {
  const free = roomsToChoose(type).map(({ id: roomId, number, status }) => ({
    id: roomId,
    number,
    says: ROOM_STATUS[status].label,
  }));
  const listed = (one: BookingDraft["room"]) => one && free.some((other) => other.id === one.id);
  const kept = [
    ...(ownRoom && !listed(ownRoom) ? [{ ...ownRoom, says: "this booking's room" }] : []),
    ...(room && !listed(room) && room.id !== ownRoom?.id
      ? [{ ...room, says: current ? "not free on these dates" : "checking…" }]
      : []),
  ];
  const rooms = [...kept, ...free];
  return (
    <Field id={id} label="Room" error={error}>
      <select
        id={id}
        className={SELECT_CLASSES}
        value={room?.id ?? ""}
        onChange={(event) => {
          const chosen = rooms.find((one) => one.id === event.target.value);
          onSelect(chosen ? { id: chosen.id, number: chosen.number } : null);
        }}
        {...invalid(id, error)}
      >
        <option value="">Any {type?.roomType.name ?? "room"}, chosen at check-in</option>
        {rooms.map(({ id: roomId, number, says }) => (
          <option key={roomId} value={roomId}>
            Room {number}, {says}
          </option>
        ))}
      </select>
    </Field>
  );
}
