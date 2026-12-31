"use client";

import type { BookingWithContact, RoomBoard } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState, type FormEvent, type RefObject } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useCheckIn, useCheckInRooms } from "../hooks/use-booking-form";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { useRoomBoard } from "../hooks/use-room-board";
import type { Problems } from "../view-models/booking-form";
import {
  checkInRefusalOf,
  checkInRoomsErrorText,
  idDraftFrom,
  idDraftOf,
  lateArrivalText,
  readId,
  roomNoticeOf,
  startsNow,
  type IdDraft,
} from "../view-models/check-in";
import { closingName } from "../view-models/closing";
import { FreshBoard } from "./fresh-board.client";
import { IdFields } from "./id-fields.client";
import { FORM_SHEET_CLASSES } from "./new-booking.client";
import { ReadyRoomField } from "./ready-room-field.client";

interface CheckInBookingProps {
  booking: BookingWithContact;
  staffId: string;
  /** Where focus goes once the button is gone. */
  details: RefObject<HTMLElement | null>;
}

/** "Check in" on a saved booking that can start now (FEATURE-0610, task 10.1; EPIC-06/D11, D26). */
export function CheckInBooking({ booking, staffId, details }: CheckInBookingProps) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<QueueOutcome | null>(null);
  const { board, error } = useRoomBoard(staffId);
  const checkIn = useCheckIn(booking, (became) => {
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
    if (!checkIn.pending) setOpen(false);
  };
  const booked = booking.status === "booked" && !outcome;

  return (
    <>
      {booked && board && startsNow(booking, board) && (
        <Button
          type="button"
          onClick={() => {
            // With no answer, only the same request may go again.
            if (!checkIn.unanswered) checkIn.clear();
            setOpen(true);
          }}
        >
          Check in
        </Button>
      )}
      {booked && error && (
        <p role="alert" className="font-medium text-destructive">
          Couldn&apos;t read the inn&apos;s dates, which check-in needs. Reload the page to try
          again.
        </p>
      )}
      <output className="font-semibold break-words text-ready empty:hidden">{outcome?.done}</output>
      {outcome?.refusal && (
        <p role="alert" className="font-medium text-destructive">
          {outcome.refusal}
        </p>
      )}
      <Sheet
        open={open}
        title="Check in"
        description={closingName(booking)}
        className={FORM_SHEET_CLASSES}
        {...(outcome && { finalFocus: details })}
        onClose={close}
      >
        <FreshBoard staffId={staffId}>
          {(fresh) => (
            <CheckInForm booking={booking} board={fresh} checkIn={checkIn} onClose={close} />
          )}
        </FreshBoard>
      </Sheet>
    </>
  );
}

interface CheckInFormProps {
  booking: BookingWithContact;
  board: RoomBoard;
  checkIn: ReturnType<typeof useCheckIn>;
  onClose: () => void;
}

function CheckInForm({ booking, board, checkIn, onClose }: CheckInFormProps) {
  const { pending, unanswered, error, sent } = checkIn;
  const { rooms, error: roomsError, outdated } = useCheckInRooms(booking);
  // Opened again after no answer, it still holds what was sent.
  const [typed, setTyped] = useState<IdDraft | null>(() =>
    unanswered && sent ? idDraftFrom(sent.arrival) : null,
  );
  const [chosen, setChosen] = useState(unanswered && sent ? sent.room : null);
  /** A new one each time something was missing, so the focus goes there again. */
  const [tried, setTried] = useState<object | null>(null);
  const form = useFocusProblem(tried ?? error);

  // With no answer the guest may be in already: only the same request can go again.
  const locked = pending || unanswered;
  const idDraft = typed ?? idDraftOf(booking);
  const wanted = chosen ?? booking.room;
  const free = rooms ?? [];
  const ready = free.find(({ id, status }) => id === wanted?.id && status === "ready");

  const { document, problems: wrongId } = readId(idDraft);
  const missing: Problems = {
    ...wrongId,
    ...(!ready && {
      readyRoom: free.some(({ status }) => status === "ready")
        ? "Choose a ready room"
        : "No room is ready yet",
    }),
  };
  const refusal =
    error && !unanswered && sent
      ? checkInRefusalOf(error, {
          booking,
          room: sent.room,
          readyNow: !outdated && ready?.id === sent.room.id,
        })
      : null;
  const problems: Problems = { ...refusal?.fields, ...(tried && missing) };
  const late = lateArrivalText(booking, board);
  // The refusal says it already.
  const notice = refusal?.fields["readyRoom"]
    ? null
    : roomNoticeOf({ wanted, rooms: free, board, typeName: booking.roomType.name });

  const edited = () => {
    setTried(null);
    checkIn.clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (unanswered && sent) {
      checkIn.send(sent);
      return;
    }
    if (!document || !ready) {
      setTried({});
      return;
    }
    setTried(null);
    checkIn.send({
      arrival: { ...document, roomId: ready.id },
      room: { id: ready.id, number: ready.number },
      version: booking.version,
    });
  };

  return (
    <form
      ref={form}
      aria-label="Check in"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      {late && <p className="rounded-md bg-secondary px-3.5 py-2.5">{late}</p>}
      <IdFields
        draft={idDraft}
        problems={problems}
        locked={locked}
        onChange={(change) => {
          if (locked) return;
          setTyped({ ...idDraft, ...change });
          edited();
        }}
      />
      {!unanswered && (
        <>
          {rooms && notice && (
            <output className="block rounded-lg border border-waiting bg-waiting-soft px-4 py-3 break-words text-waiting">
              <b>{notice.title}</b> {notice.text}
            </output>
          )}
          {rooms ? (
            <ReadyRoomField
              rooms={rooms}
              value={ready?.id ?? ""}
              error={problems["readyRoom"]}
              onChange={(roomId) => {
                if (locked) return;
                setChosen(rooms.find(({ id }) => id === roomId) ?? null);
                edited();
              }}
            />
          ) : roomsError ? (
            <p role="alert" className="font-medium text-destructive">
              {checkInRoomsErrorText(roomsError)}
            </p>
          ) : (
            <div aria-hidden="true" className="h-20 animate-pulse rounded-lg bg-secondary" />
          )}
        </>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {unanswered
          ? `No answer came, so the guest may be checked in${sent ? ` to room ${sent.room.number}` : ""} already. Try again: nothing is done twice.`
          : refusal && Object.keys(refusal.fields).length === 0
            ? refusal.message
            : null}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Checking in…" : unanswered ? "Try again" : "Check in"}
        </Button>
      </div>
    </form>
  );
}
