"use client";

import type { Folio, FolioLine } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { Button } from "@waldo/ui/components/button";
import { Input } from "@waldo/ui/components/input";
import { Sheet } from "@waldo/ui/components/sheet";
import { useId, useLayoutEffect, useState, type FormEvent, type RefObject } from "react";
import { FormAlert, FormNote } from "@/shared/form-parts.client";
import { Field, invalid, SELECT_CLASSES } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useReverseLine } from "../hooks/use-folio";
import { useFocusProblem } from "@/shared/focus-problem.client";
import { useRoomBoard } from "../hooks/use-room-board";
import {
  NO_REVERSAL,
  otherOccupiedRooms,
  readReversal,
  REASON_MAX,
  type ReversalDraft,
  type ReversalProblems,
} from "../view-models/folio";

interface ReverseLineProps {
  folio: Folio;
  /** The line to reverse, or `null` while the sheet is closed. */
  lineId: string | null;
  staffId: string;
  /** Where focus goes once the line's button is gone. */
  due: RefObject<HTMLElement | null>;
  onClose: () => void;
}

/** "Reverse" on a night or a charged bill (FEATURE-0611, task 11.1; EPIC-06/D18). */
export function ReverseLine({ folio, lineId, staffId, due, onClose }: ReverseLineProps) {
  const [outcome, setOutcome] = useState<QueueOutcome | null>(null);
  const reversing = useReverseLine(folio.id, {
    staffId,
    onOutcome: (became) => {
      setOutcome(became);
      onClose();
    },
  });
  const line = folio.lines.find(({ id }) => id === lineId);
  // Another line is another request.
  const again = reversing.unanswered && reversing.sent?.lineId === lineId;

  // What was said is old once the next line is opened, and so is another line's refusal.
  const [seen, setSeen] = useState(lineId);
  if (lineId !== seen) {
    setSeen(lineId);
    if (lineId !== null) setOutcome(null);
  }
  // Next keeps this screen when it is left.
  useLayoutEffect(() => () => setOutcome(null), []);
  const close = () => {
    // Whether it went through is about to be known.
    if (reversing.pending) return;
    if (!reversing.unanswered) reversing.clear();
    onClose();
  };

  return (
    <>
      <output className="font-semibold break-words text-ready empty:hidden">{outcome?.done}</output>
      <p role="alert" className="font-medium text-destructive empty:hidden">
        {outcome?.refusal}
      </p>
      <Sheet
        open={line !== undefined}
        title="Reverse"
        description={line && `${line.description}, ${etb(santim(line.amount))}`}
        {...((outcome || line?.reversed) && { finalFocus: due })}
        onClose={close}
      >
        {line && (
          <ReverseForm
            key={line.id}
            folio={folio}
            line={line}
            staffId={staffId}
            reversing={reversing}
            unanswered={again}
            onClose={close}
          />
        )}
      </Sheet>
    </>
  );
}

interface ReverseFormProps {
  folio: Folio;
  line: FolioLine;
  staffId: string;
  reversing: ReturnType<typeof useReverseLine>;
  /** No answer came for this line: only the very same request may go again. */
  unanswered: boolean;
  onClose: () => void;
}

function ReverseForm({ folio, line, staffId, reversing, unanswered, onClose }: ReverseFormProps) {
  const { pending, sent, error } = reversing;
  // Opened again after no answer, it still holds what was sent.
  const [draft, setDraft] = useState<ReversalDraft>(() =>
    unanswered && sent
      ? {
          reason: sent.body.reason,
          roomId: sent.body.moveTo?.roomId ?? "",
          surname: sent.body.moveTo?.surname ?? "",
        }
      : NO_REVERSAL,
  );
  const [roomNumber, setRoomNumber] = useState(unanswered ? (sent?.room ?? null) : null);
  const [found, setFound] = useState<ReversalProblems | null>(null);
  const refusal = unanswered || sent?.lineId !== line.id ? null : reversing.refusal;
  const form = useFocusProblem(found ?? (refusal ? error : null));
  const id = useId();
  const locked = pending || unanswered;

  if (!pending && line.reversed) {
    return <FormNote key="reversed">The line has been reversed already.</FormNote>;
  }
  if (!locked && folio.status === "closed") {
    return <FormNote key="closed">The folio is closed, so nothing can be reversed.</FormNote>;
  }

  const problems: ReversalProblems = { ...refusal?.fields, ...found };
  const edit = (change: Partial<ReversalDraft>) => {
    if (locked) return;
    setDraft((before) => ({ ...before, ...change }));
    setFound(null);
    reversing.clear();
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (pending) return;
    if (unanswered && sent) {
      reversing.send(sent);
      return;
    }
    const { body, problems: wrong } = readReversal(draft);
    if (wrong) {
      setFound(wrong);
      return;
    }
    setFound(null);
    reversing.send({
      lineId: line.id,
      description: line.description,
      room: body.moveTo ? roomNumber : null,
      body,
    });
  };

  const said =
    refusal && !(["reason", "roomId", "surname"] as const).some((field) => refusal.fields[field])
      ? refusal.message
      : null;

  return (
    <form
      ref={form}
      aria-label="Reverse"
      noValidate
      onSubmit={submit}
      className="flex flex-col gap-4"
    >
      <p className="text-sm text-muted-foreground">
        The line stays on the folio, and a second one takes its amount off again.
      </p>
      <Field id={`${id}-reason`} label="Why is it reversed?" error={problems.reason}>
        <Input
          id={`${id}-reason`}
          autoComplete="off"
          maxLength={REASON_MAX}
          readOnly={locked}
          value={draft.reason}
          onChange={(event) => edit({ reason: event.target.value })}
          {...invalid(`${id}-reason`, problems.reason)}
        />
      </Field>
      {line.kind === "room_charge" && (
        <OtherRoom
          folio={folio}
          staffId={staffId}
          chosen={draft.roomId ? { id: draft.roomId, number: roomNumber ?? "" } : null}
          error={problems.roomId}
          onChoose={(room) => {
            if (locked) return;
            setRoomNumber(room?.number ?? null);
            // Another room is another guest.
            edit({ roomId: room?.id ?? "", surname: "" });
          }}
        />
      )}
      {draft.roomId && (
        <Field
          id={`${id}-surname`}
          label={`Surname of the guest in room ${roomNumber}`}
          error={problems.surname}
        >
          <Input
            id={`${id}-surname`}
            autoComplete="off"
            maxLength={60}
            readOnly={locked}
            value={draft.surname}
            onChange={(event) => edit({ surname: event.target.value })}
            {...invalid(`${id}-surname`, problems.surname)}
          />
        </Field>
      )}
      <FormAlert>
        {!pending && unanswered
          ? "No answer came, so it may be reversed already. Try again: nothing is done twice."
          : said}
      </FormAlert>
      <div className="flex gap-2">
        <Button type="button" variant="outline" aria-disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button type="submit" className="flex-1" aria-disabled={pending}>
          {pending
            ? "Reversing…"
            : unanswered
              ? "Try again"
              : draft.roomId
                ? `Move to room ${roomNumber}`
                : "Reverse the line"}
        </Button>
      </div>
    </form>
  );
}

interface OtherRoomProps {
  folio: Folio;
  staffId: string;
  chosen: { id: string; number: string } | null;
  error: string | undefined;
  onChoose: (room: { id: string; number: string } | null) => void;
}

/**
 * The room a charged bill belongs to, from the room board: front desk may not
 * read the rooms that a bill can be charged to (EPIC-06/D22).
 */
function OtherRoom({ folio, staffId, chosen, error, onChoose }: OtherRoomProps) {
  const { board, error: unread } = useRoomBoard(staffId);
  const id = useId();
  if (unread) {
    return (
      <p role="alert" className="text-sm font-medium text-destructive">
        Couldn&apos;t read the rooms, so the charge can only be reversed. Close this and open it
        again to move it.
      </p>
    );
  }
  if (!board) {
    return <div aria-hidden="true" className="h-16 animate-pulse rounded-lg bg-secondary" />;
  }
  const occupied = otherOccupiedRooms(board, folio);
  // The chosen one stays when its guest leaves meanwhile: the API says so.
  const rooms =
    chosen && !occupied.some((room) => room.id === chosen.id) ? [chosen, ...occupied] : occupied;
  return (
    <Field id={id} label="Which room does it belong to? (optional)" error={error}>
      <select
        id={id}
        className={SELECT_CLASSES}
        value={chosen?.id ?? ""}
        onChange={(event) => onChoose(rooms.find((one) => one.id === event.target.value) ?? null)}
        {...invalid(id, error)}
      >
        <option value="">None, only reverse it</option>
        {rooms.map((room) => (
          <option key={room.id} value={room.id}>
            Room {room.number}
          </option>
        ))}
      </select>
    </Field>
  );
}
