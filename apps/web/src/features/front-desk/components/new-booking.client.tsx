"use client";

import type { BookingWithContact, RoomBoard } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useLayoutEffect, useState, type FormEvent } from "react";
import {
  useAvailability,
  useLeaveNotice,
  useNewBooking,
  type Arrival,
} from "../hooks/use-booking-form";
import { useFocusProblem } from "@/shared/focus-problem.client";
import type { RequestBookingFormProps } from "@/shared/request-booking";
import {
  bookingRefusalOf,
  newDraft,
  readBooking,
  requestDraft,
  stayOf,
  type BookingDraft,
  type Problems,
} from "../view-models/booking-form";
import { NO_ID, readId, startsNow, type IdDraft } from "../view-models/check-in";
import { GuestFields, StayFields } from "./booking-fields.client";
import { FreshBoard } from "./fresh-board.client";
import { IdFields } from "./id-fields.client";
import { ReadyRoomField } from "./ready-room-field.client";

/** Wide enough for two columns on a tablet. */
export const FORM_SHEET_CLASSES = "min-[640px]:w-[40rem]";

/**
 * "New booking" (FEATURE-0609, task 9.1; EPIC-06/D8, D26), and what became
 * of the last one, on a line of its own. For whoever has the Bookings screen.
 */
export function NewBooking({ staffId }: { staffId: string }) {
  const router = useRouter();
  const leaveNotice = useLeaveNotice(staffId);
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<{ text: string; id: string } | null>(null);

  const openBooking = ({ id, guest }: BookingWithContact, why: string) => {
    leaveNotice(id, `${guest.fullName} is booked, but not checked in. ${why}`);
    setOpen(false);
    router.push(`/bookings/${id}`);
  };
  const booking = useNewBooking({
    onDone: (text, { id }) => {
      setDone({ text, id });
      setOpen(false);
    },
    onNotCheckedIn: openBooking,
  });

  // Next keeps this screen when it is left.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setDone(null);
    },
    [],
  );

  const close = () => {
    // Whether it went through is about to be known.
    if (booking.pending) return;
    if (booking.booked) {
      openBooking(booking.booked, "No answer came, so the check-in may not have gone through.");
      return;
    }
    setOpen(false);
  };

  return (
    <>
      <Button
        type="button"
        onClick={() => {
          booking.clear();
          setDone(null);
          setOpen(true);
        }}
      >
        New booking
      </Button>
      <div className="flex basis-full flex-wrap items-center gap-x-3 empty:hidden">
        <output className="font-semibold break-words text-ready empty:hidden">{done?.text}</output>
        {done && (
          <Link
            href={`/bookings/${done.id}`}
            className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4"
          >
            Open the booking
          </Link>
        )}
      </div>
      <Sheet open={open} title="New booking" className={FORM_SHEET_CLASSES} onClose={close}>
        <FreshBoard staffId={staffId}>
          {(board) => <BookingForm board={board} booking={booking} onClose={close} />}
        </FreshBoard>
      </Sheet>
    </>
  );
}

interface BookingFormProps {
  board: RoomBoard;
  booking: ReturnType<typeof useNewBooking>;
  /** The website's request it is for. */
  request?: Pick<RequestBookingFormProps, "prefill" | "refusalOf" | "decided">;
  onClose: () => void;
}

export function BookingForm({ board, booking, request, onClose }: BookingFormProps) {
  const { booked, pending, error, unanswered } = booking;
  const decided = request?.decided ?? false;
  const [draft, setDraft] = useState<BookingDraft>(() =>
    request ? requestDraft(request.prefill) : newDraft(board),
  );
  /** "Check the guest in now", with what that needs. */
  const [walkIn, setWalkIn] = useState(false);
  const [idDraft, setIdDraft] = useState<IdDraft>(NO_ID);
  const [readyRoomId, setReadyRoomId] = useState("");
  const [found, setFound] = useState<Problems | null>(null);
  const form = useFocusProblem(found ?? error);
  const availability = useAvailability(stayOf(draft));

  // A request with no answer may have been saved, so only the same one may be
  // sent again: with anything changed it would be a second booking.
  const locked = pending || unanswered || booked !== null || decided;
  // A request is answered with its booking's name only: checking in is on the booking's page.
  const mayCheckIn = !request && (booked !== null || startsNow(draft, board));
  const checksIn = walkIn && mayCheckIn;

  const type = availability.types?.find(({ roomType }) => roomType.id === draft.roomTypeId);
  const freeRooms = (availability.current && type?.freeRooms) || [];
  // The guest gets the room that was booked, or any ready one of the type.
  const rooms = draft.room ? freeRooms.filter(({ id }) => id === draft.room?.id) : freeRooms;
  const chosenRoomId = draft.room?.id ?? readyRoomId;
  const readyRoom = rooms.find(({ id, status }) => id === chosenRoomId && status === "ready");

  const edited = () => {
    setFound(null);
    booking.clear();
  };
  const refusal = error && !booked ? (request?.refusalOf ?? bookingRefusalOf)(error) : null;
  const problems: Problems = { ...refusal?.fields, ...found };

  /** The ID and the room, or what is missing. */
  const readArrival = (): { arrival?: Arrival; problems: Problems } => {
    const { document, problems: wrongId } = readId(idDraft);
    if (document && readyRoom) {
      return { arrival: { ...document, roomId: readyRoom.id }, problems: {} };
    }
    return {
      problems: {
        ...wrongId,
        ...(readyRoom
          ? {}
          : {
              readyRoom:
                rooms.some(({ status }) => status === "ready") || !type
                  ? "Choose a ready room"
                  : "No room is ready. Book without checking in, or choose another room or type.",
            }),
      },
    };
  };

  /** What was sent, to send the very same again. */
  const [sent, setSent] = useState<Parameters<typeof booking.send> | null>(null);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending || decided) return;
    if (locked && sent) {
      booking.send(...sent);
      return;
    }
    const { details, problems: wrong } = readBooking(draft);
    const { arrival, problems: missing } = checksIn ? readArrival() : { problems: {} };
    if (!details || (checksIn && !arrival)) {
      setFound({ ...wrong, ...missing });
      return;
    }
    setFound(null);
    const step = [details, arrival ?? null] as const;
    setSent([...step]);
    booking.send(...step);
  };

  return (
    <form
      ref={form}
      aria-label={request ? "Make booking" : "New booking"}
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <GuestFields
        draft={draft}
        problems={problems}
        locked={locked}
        onChange={(change) => {
          if (locked) return;
          setDraft((current) => ({ ...current, ...change }));
          edited();
        }}
      />
      <StayFields
        draft={draft}
        problems={problems}
        locked={locked}
        board={board}
        availability={availability}
        onChange={(change) => {
          if (locked) return;
          setDraft((current) => ({ ...current, ...change }));
          edited();
        }}
      />
      {mayCheckIn && (
        <div className="flex flex-col gap-4 border-t pt-4">
          <label className="inline-flex min-h-11 cursor-pointer items-center gap-3 self-start font-semibold">
            <input
              type="checkbox"
              className="size-5 accent-primary"
              checked={walkIn}
              onChange={(event) => {
                if (locked) return;
                setWalkIn(event.target.checked);
                edited();
              }}
            />
            Check the guest in now
          </label>
          {checksIn && (
            <>
              <IdFields
                draft={idDraft}
                problems={problems}
                locked={locked}
                onChange={(change) => {
                  if (locked) return;
                  setIdDraft((current) => ({ ...current, ...change }));
                  edited();
                }}
              />
              {booked ? null : type ? (
                <ReadyRoomField
                  rooms={rooms}
                  value={chosenRoomId}
                  error={problems["readyRoom"]}
                  onChange={(roomId) => {
                    // A room that was booked is changed above, where it was chosen.
                    if (locked || draft.room) return;
                    setReadyRoomId(roomId);
                    edited();
                  }}
                />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Choose a room type to see its ready rooms.
                </p>
              )}
            </>
          )}
        </div>
      )}
      {!decided && (
        <>
          <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
            {alertText({ booked, unanswered, refusal, forRequest: request !== undefined })}
          </p>
          <div className="flex gap-2">
            <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
              {booked && !pending ? "Open the booking" : "Cancel"}
            </Button>
            <Button type="submit" className="flex-1" aria-disabled={pending}>
              {submitText({ pending, booked: booked !== null, checksIn, unanswered })}
            </Button>
          </div>
        </>
      )}
    </form>
  );
}

function alertText({
  booked,
  unanswered,
  refusal,
  forRequest,
}: {
  booked: BookingWithContact | null;
  unanswered: boolean;
  refusal: ReturnType<typeof bookingRefusalOf> | null;
  forRequest: boolean;
}): string | null {
  if (unanswered) {
    if (forRequest) {
      return "No answer came, so it may be booked already. Try again: it is not booked twice.";
    }
    return booked
      ? `${booked.guest.fullName} is booked, but no answer came about the check-in. Try again.`
      : "No answer came, so it may be booked already. Try again: it is not booked twice. If you close this, look for the guest in Bookings first.";
  }
  // One for a field is said beside it.
  return refusal && Object.keys(refusal.fields).length === 0 ? refusal.message : null;
}

function submitText({
  pending,
  booked,
  checksIn,
  unanswered,
}: Record<"pending" | "booked" | "checksIn" | "unanswered", boolean>): string {
  if (pending) return booked ? "Checking in…" : "Booking…";
  if (unanswered) return "Try again";
  return checksIn ? "Book and check in" : "Save booking";
}
