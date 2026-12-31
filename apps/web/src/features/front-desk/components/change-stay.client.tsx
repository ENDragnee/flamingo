"use client";

import type { BookingWithContact, RoomBoard } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Money } from "@waldo/ui/components/money";
import { Sheet } from "@waldo/ui/components/sheet";
import {
  useId,
  useLayoutEffect,
  useState,
  type FormEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useAvailability, useChangeStay } from "../hooks/use-booking-form";
import { useFocusProblem } from "@/shared/focus-problem.client";
import type { Problems } from "../view-models/booking-form";
import { closingName } from "../view-models/closing";
import {
  asksRate,
  chargedNowText,
  firstDeparture,
  isSaved,
  lastDeparture,
  readStayChange,
  readyRooms,
  remainingNights,
  stayDraftOf,
  stayRefusalOf,
  type OtherRoom,
  type StayDraft,
} from "../view-models/stay-change";
import { FreshBoard } from "./fresh-board.client";
import { FORM_SHEET_CLASSES } from "./new-booking.client";

interface ChangeStayProps {
  booking: BookingWithContact;
  staffId: string;
  /** Where focus goes once the button is gone. */
  details: RefObject<HTMLElement | null>;
}

/** "Change departure or move" for a checked-in guest (FEATURE-0610, task 10.2; EPIC-06/D14, D15). */
export function ChangeStay({ booking, staffId, details }: ChangeStayProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<QueueOutcome | null>(null);
  const change = useChangeStay(booking, (became) => {
    setOutcome(became);
    setOpen(false);
  });
  // Next keeps this screen when it is left.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setOutcome(null);
    },
    [],
  );
  const close = () => {
    // Whether it went through is about to be known.
    if (!change.pending) setOpen(false);
  };

  return (
    <>
      {booking.status === "checked_in" && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            change.clear();
            setOutcome(null);
            setOpen(true);
          }}
        >
          Change departure or move
        </Button>
      )}
      <output className="font-semibold break-words text-ready empty:hidden">{outcome?.done}</output>
      {outcome?.refusal && (
        <p role="alert" className="font-medium text-destructive">
          {outcome.refusal}
        </p>
      )}
      <Sheet
        open={open}
        title="Change departure or move"
        description={closingName(booking)}
        className={FORM_SHEET_CLASSES}
        {...(outcome?.refusal && { finalFocus: details })}
        onClose={close}
      >
        <FreshBoard staffId={staffId}>
          {(board) => <StayForm booking={booking} board={board} change={change} onClose={close} />}
        </FreshBoard>
      </Sheet>
    </>
  );
}

interface StayFormProps {
  booking: BookingWithContact;
  board: RoomBoard;
  change: ReturnType<typeof useChangeStay>;
  onClose: () => void;
}

function StayForm({ booking, board, change, onClose }: StayFormProps) {
  const { pending, error, unanswered, sent } = change;
  /** Until something is typed the form follows the saved booking. */
  const [typed, setTyped] = useState<Partial<StayDraft>>({});
  const [found, setFound] = useState<Problems | null>(null);
  const form = useFocusProblem(found ?? error);
  const id = useId();

  const draft: StayDraft = { ...stayDraftOf(booking), ...typed };
  const { checkOutDate, rate } = draft;
  // Someone else may have moved the guest there meanwhile.
  const room = draft.room?.id === booking.room?.id ? null : draft.room;
  const nights = remainingNights(booking, checkOutDate, board);
  const { types, current, failed } = useAvailability(nights);
  // The room's own type; the booked one may differ, as a move can keep its rate (EPIC-06/D15).
  const ownType =
    board.rooms.find((one) => one.id === booking.room?.id)?.roomType ?? booking.roomType;
  const free =
    current && types ? readyRooms(types, { roomId: booking.room?.id, typeId: ownType.id }) : [];
  // The chosen one stays when another date takes it away: the API says why it can't be had.
  const rooms = room && !free.some((one) => one.id === room.id) ? [room, ...free] : free;

  const refusal = error && !unanswered && sent ? stayRefusalOf(error, sent) : null;
  const problems: Problems = { ...refusal?.fields, ...found };
  const savedAfterAll = unanswered && sent !== null && isSaved(sent.change, booking);
  const charged = chargedNowText(checkOutDate, booking, board);

  const edit = (next: Partial<StayDraft>) => {
    if (pending) return;
    setTyped((before) => ({ ...before, ...next }));
    setFound(null);
    change.clear();
  };
  // Another room is another question about the rate.
  const choose = (next: OtherRoom | null) => edit({ room: next, rate: null });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const { change: wanted, problems: wrong } = readStayChange({ ...draft, room }, booking, board);
    if (wrong) {
      setFound(wrong);
      return;
    }
    setFound(null);
    if (!wanted) {
      onClose();
      return;
    }
    change.send({
      change: wanted,
      room: room ?? booking.room,
      typeName: (room?.roomType ?? ownType).name,
    });
  };

  const rateOf = (typeId: string) =>
    types?.find(({ roomType }) => roomType.id === typeId)?.nightlyRate;

  return (
    <form
      ref={form}
      aria-label="Change departure or move"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <Field id={`${id}-out`} label="Check-out" error={problems["checkOutDate"]}>
        <Input
          id={`${id}-out`}
          type="date"
          min={firstDeparture(booking, board)}
          max={lastDeparture(booking)}
          readOnly={pending}
          value={checkOutDate}
          onChange={(event) => edit({ checkOutDate: event.target.value })}
          {...invalid(`${id}-out`, problems["checkOutDate"])}
        />
      </Field>
      {charged && <p className="rounded-md bg-secondary px-3.5 py-2.5">{charged}</p>}
      <div className="flex flex-col gap-1.5">
        <Field id={`${id}-room`} label="Room" error={problems["roomId"]}>
          <select
            id={`${id}-room`}
            className={SELECT_CLASSES}
            value={room?.id ?? ""}
            onChange={(event) => choose(rooms.find((one) => one.id === event.target.value) ?? null)}
            {...invalid(`${id}-room`, problems["roomId"])}
          >
            <option value="">Stay in room {booking.room?.number}</option>
            {rooms.map((one) => (
              <option key={one.id} value={one.id}>
                Room {one.number}, {one.roomType.name}
                {current && !free.includes(one) && ", not ready or not free"}
              </option>
            ))}
          </select>
        </Field>
        <p className="text-sm text-muted-foreground">
          {failed
            ? "Couldn't read the free rooms. Close this and open it again."
            : !nights
              ? "Choose a later check-out to see the rooms the guest can move to."
              : !current
                ? "Checking the rooms…"
                : free.length > 0
                  ? "Only ready rooms that are free for the rest of the stay."
                  : "No other room is ready and free for the rest of the stay."}
        </p>
      </div>
      {refusal?.offers && refusal.offers.length > 0 && (
        <fieldset aria-label="Rooms to move to" className="flex flex-wrap gap-2">
          {refusal.offers.map((offer) => (
            <Button
              key={offer.id}
              type="button"
              variant="outline"
              onClick={() => {
                choose(offer);
                // The offers go once one is taken.
                document.getElementById(`${id}-room`)?.focus();
              }}
            >
              Move to room {offer.number}, {offer.roomType.name}
            </Button>
          ))}
        </fieldset>
      )}
      {room && (
        <>
          {asksRate(room, booking) && (
            <fieldset
              className="flex min-w-0 flex-col gap-2"
              {...invalid(`${id}-rate`, problems["rate"])}
            >
              <legend className="mb-2 font-semibold">Rate for the later nights</legend>
              <RateChoice
                name={`${id}-rate`}
                checked={rate === "keep"}
                price={rateOf(booking.roomType.id)}
                onChoose={() => edit({ rate: "keep" })}
              >
                Keep the {booking.roomType.name} rate
              </RateChoice>
              <RateChoice
                name={`${id}-rate`}
                checked={rate === "new"}
                price={rateOf(room.roomType.id)}
                onChoose={() => edit({ rate: "new" })}
              >
                Take the {room.roomType.name} rate
              </RateChoice>
              {problems["rate"] && (
                <p id={`${id}-rate-error`} className="text-sm font-medium text-destructive">
                  {problems["rate"]}
                </p>
              )}
            </fieldset>
          )}
          <Field id={`${id}-reason`} label="Reason (optional)" error={problems["reason"]}>
            <Input
              id={`${id}-reason`}
              autoComplete="off"
              maxLength={200}
              readOnly={pending}
              value={draft.reason}
              onChange={(event) => edit({ reason: event.target.value })}
              {...invalid(`${id}-reason`, problems["reason"])}
            />
          </Field>
          <p className="text-sm text-muted-foreground">
            The bill moves with the guest. Room {booking.room?.number} goes to housekeeping.
          </p>
        </>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {savedAfterAll
          ? "No answer came, but the change is saved."
          : unanswered
            ? "No answer came, so nothing may be saved yet. Try again: nothing is done twice."
            : refusal && Object.keys(refusal.fields).length === 0
              ? refusal.message
              : null}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          {savedAfterAll ? "Close" : "Cancel"}
        </Button>
        {!savedAfterAll && (
          <Button type="submit" className="flex-1" aria-disabled={pending}>
            {pending
              ? "Saving…"
              : unanswered
                ? "Try again"
                : room
                  ? "Move guest"
                  : "Save departure"}
          </Button>
        )}
      </div>
    </form>
  );
}

interface RateChoiceProps {
  name: string;
  checked: boolean;
  /** `undefined` until the rates are read. */
  price: number | undefined;
  onChoose: () => void;
  children: ReactNode;
}

function RateChoice({ name, checked, price, onChoose, children }: RateChoiceProps) {
  return (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border bg-card px-3.5 py-2 has-checked:border-role-front-desk has-checked:bg-role-front-desk-soft has-focus-visible:ring-2 has-focus-visible:ring-ring">
      <input
        type="radio"
        name={name}
        className="size-4 shrink-0 accent-role-front-desk outline-none"
        checked={checked}
        onChange={onChoose}
      />
      <span className="min-w-0 flex-1 break-words">{children}</span>
      {price !== undefined && (
        <span className="text-sm font-semibold">
          <Money amount={santim(price)} /> a night
        </span>
      )}
    </label>
  );
}
