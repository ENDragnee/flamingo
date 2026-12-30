"use client";

import type { BookingWithContact } from "@waldo/api-client";
import { Button } from "@waldo/ui/components/button";
import { Sheet } from "@waldo/ui/components/sheet";
import { useLayoutEffect, useState, type FormEvent } from "react";
import { stayText } from "@/shared/inn-words";
import { partyText } from "@/shared/reservation-words";
import { useAvailability, useChangeBooking } from "../hooks/use-booking-form";
import { useFocusProblem } from "../hooks/use-focus-problem";
import { useRoomBoard } from "../hooks/use-room-board";
import {
  allowedDraft,
  changeable,
  changeOf,
  changeRefusalOf,
  draftOf,
  isBookingChanged,
  readBooking,
  stayOf,
  withoutBooking,
  type BookingDraft,
  type Problems,
} from "../view-models/booking-form";
import { placeText } from "../view-models/bookings";
import { idDraftOf, readId, type IdDraft } from "../view-models/check-in";
import { GuestFields, StayFields } from "./booking-fields.client";
import { IdFields } from "./id-fields.client";
import { FORM_SHEET_CLASSES } from "./new-booking.client";

interface ChangeBookingProps {
  booking: BookingWithContact;
  staffId: string;
}

/** "Change" on a booking that has not ended (FEATURE-0609, task 9.1; EPIC-06/D9). */
export function ChangeBooking({ booking, staffId }: ChangeBookingProps) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState(false);
  const change = useChangeBooking(booking);
  // Next keeps this screen when it is left.
  useLayoutEffect(
    () => () => {
      setOpen(false);
      setSaved(false);
    },
    [],
  );
  const close = () => {
    // Whether it went through is about to be known.
    if (!change.pending) setOpen(false);
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      {changeable(booking) && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            change.clear();
            setSaved(false);
            setOpen(true);
          }}
        >
          Change
        </Button>
      )}
      <output className="font-semibold text-ready empty:hidden">
        {saved ? "The change is saved." : null}
      </output>
      <Sheet
        open={open}
        title="Change the booking"
        description={booking.guest.fullName}
        className={FORM_SHEET_CLASSES}
        onClose={close}
      >
        <ChangeForm
          booking={booking}
          staffId={staffId}
          change={change}
          onClose={close}
          onSaved={() => {
            setSaved(true);
            setOpen(false);
          }}
        />
      </Sheet>
    </div>
  );
}

interface ChangeFormProps extends ChangeBookingProps {
  change: ReturnType<typeof useChangeBooking>;
  onClose: () => void;
  onSaved: () => void;
}

/** What was typed, and the version it started from. */
interface Typed {
  draft: BookingDraft;
  idDraft: IdDraft;
  version: number;
}

function ChangeForm({ booking, staffId, change, onClose, onSaved }: ChangeFormProps) {
  const { pending, error } = change;
  /** Until something is typed the form follows the saved booking. */
  const [typed, setTyped] = useState<Typed | null>(null);
  const [found, setFound] = useState<Problems | null>(null);
  const form = useFocusProblem(found ?? error);
  const { board } = useRoomBoard(staffId);

  const {
    draft: anyDraft,
    idDraft,
    version,
  } = typed ?? { draft: draftOf(booking), idDraft: idDraftOf(booking), version: booking.version };
  const draft = allowedDraft(anyDraft, booking);
  const may = changeable(booking);
  const { types, ...counts } = useAvailability(may === "all" ? stayOf(draft) : null);

  const refusal = error ? changeRefusalOf(error) : null;
  const problems: Problems = { ...refusal?.fields, ...found };
  const edit = (next: Partial<Typed>) => {
    if (pending) return;
    setTyped({ draft, idDraft, version, ...next });
    setFound(null);
    change.clear();
  };
  const onChange = (part: Partial<BookingDraft>) => edit({ draft: { ...draft, ...part } });

  if (!may) {
    return (
      <p role="alert" className="font-medium text-destructive">
        This booking has ended, so it can&apos;t be changed.
      </p>
    );
  }

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    const { details, problems: wrong } = readBooking(draft);
    // The ID is taken at check-in; from then on it can be corrected.
    const { document, problems: wrongId } =
      may === "guest" ? readId(idDraft) : { document: {}, problems: undefined };
    if (!details || !document) {
      setFound({ ...wrong, ...wrongId });
      return;
    }
    setFound(null);
    const sameId = JSON.stringify(idDraft) === JSON.stringify(idDraftOf(booking));
    if (!isBookingChanged(draft, booking) && sameId) {
      onClose();
      return;
    }
    change.save(changeOf(details, version, document), { onSaved, onStale: () => setTyped(null) });
  };

  return (
    <form
      ref={form}
      aria-label="Change the booking"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <GuestFields draft={draft} problems={problems} locked={pending} onChange={onChange} />
      {may === "guest" ? (
        <>
          <IdFields
            draft={idDraft}
            problems={problems}
            locked={pending}
            onChange={(part) => edit({ idDraft: { ...idDraft, ...part } })}
          />
          <p className="rounded-md bg-secondary px-3.5 py-2.5">
            <b>{placeText(booking)}</b>, {stayText(booking)}, {partyText(booking.guests)}.{" "}
            <span className="block text-sm text-muted-foreground">
              The guest is checked in, so the room and the dates stay as they are here.
            </span>
          </p>
        </>
      ) : (
        <StayFields
          draft={draft}
          problems={problems}
          locked={pending}
          board={board}
          availability={{ ...counts, types: types && withoutBooking(types, booking) }}
          ownRoom={draft.roomTypeId === booking.roomType.id ? booking.room : null}
          onChange={onChange}
        />
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {refusal && Object.keys(refusal.fields).length === 0 ? refusal.message : null}
      </p>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}
