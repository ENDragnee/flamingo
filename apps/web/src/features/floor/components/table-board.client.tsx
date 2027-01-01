"use client";

import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type RefObject,
} from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { LATE_TEXT } from "@/shared/reservation-words";
import { seatingOpen, type Seater, type SeatReservationProps } from "@/shared/seat-reservation";
import { useNow } from "@/shared/use-now.client";
import { useBoardBookings } from "../hooks/use-board-bookings";
import { useOpenTable, useTableBoard } from "../hooks/use-tables";
import { seatingBooking, type BoardBookings, type TableBooking } from "../view-models/reservations";
import {
  canUse,
  TABLE_STATUS,
  waiterText,
  type BoardSection,
  type BoardTable,
} from "../view-models/tables";

interface TableBoardProps {
  staffId: string;
  /** Whether they have the Reservations screen; without it no reservation is asked for. */
  showsReservations: boolean;
  /** What they can do when they seat guests; `null` for who may not. */
  seater: Seater | null;
  /** "Seat", with its sheet, from the route. */
  Seat: ComponentType<SeatReservationProps>;
  /** The venue's, which reservation times are in. */
  timeZone: string;
}

/** The guests being seated from the board, and the table they booked. */
interface Seating {
  tableId: string;
  booking: TableBooking;
}

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * Every table by section (FEATURE-0306, task 6.5): free or occupied, whose it
 * is, its bill's total and most urgent status. A tap opens the table's bill;
 * a table assigned to another waiter is locked. A table booked within the
 * next 3 hours says so, and a section how many bookings it has for any of
 * its tables (FEATURE-0505, task 5.6). Once seating is open such a table
 * offers "Seat {guest}" (FEATURE-0506, task 6.1).
 */
export function TableBoard({
  staffId,
  showsReservations,
  seater,
  Seat,
  timeZone,
}: TableBoardProps) {
  const { board, error } = useTableBoard();
  const { bookings, failed } = useBoardBookings(showsReservations, timeZone);
  const { open, opening, refusal, clear } = useOpenTable();
  const [seating, setSeating] = useState<Seating | null>(null);
  const [outcome, setOutcome] = useState(NOTHING_YET);
  const now = useNow();
  const headingId = useId();
  // Next keeps this screen while a bill is open; what it said is old by then.
  useLayoutEffect(() => () => setOutcome(NOTHING_YET), []);

  const onSeating = (one: Seating, busy: boolean) => {
    if (busy) {
      clear();
      setOutcome(NOTHING_YET);
      setSeating(one);
      return;
    }
    // Another table's "Seat" says this too, when it goes.
    setSeating((current) =>
      current?.booking.reservation.id === one.booking.reservation.id ? null : current,
    );
  };

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the tables. Reload the page to try again.
      </p>
    );
  }
  if (!board) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-4">
      <h2 id={headingId} className="text-lg font-bold">
        Tables
      </h2>
      {/* It stays in sight: the table tapped may be far down the board. */}
      <p
        role="alert"
        className="sticky top-20 z-[4] rounded-md bg-destructive-soft px-3.5 py-2.5 font-medium text-destructive empty:hidden"
      >
        {refusal ?? outcome.refusal}
      </p>
      <output className="sticky top-20 z-[4] rounded-md bg-ready-soft px-3.5 py-2.5 font-medium text-ready empty:hidden">
        {outcome.done}
      </output>
      {failed && (
        <p className="text-sm text-muted-foreground">
          Couldn&apos;t load the reservations, so booked tables are not marked.
        </p>
      )}
      {board.sections.length === 0 && (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          There are no tables yet.
        </p>
      )}
      {board.sections.map((section) => (
        <SectionTables
          key={section.id}
          section={section}
          bookings={bookings}
          staffId={staffId}
          opening={opening}
          onOpen={(tableId) => {
            // One thing at a time: both end on a bill's screen.
            if (seating) return;
            setOutcome(NOTHING_YET);
            open(tableId);
          }}
          seats={seater && { Seat, seater, now, seating, onSeating, onOutcome: setOutcome }}
        />
      ))}
    </section>
  );
}

/** What the board's tables need to seat guests. */
interface Seats {
  Seat: ComponentType<SeatReservationProps>;
  seater: Seater;
  now: number;
  /** Who is being seated, at any table. */
  seating: Seating | null;
  onSeating: (one: Seating, busy: boolean) => void;
  onOutcome: (outcome: QueueOutcome) => void;
}

interface SectionTablesProps {
  section: BoardSection;
  bookings: BoardBookings;
  staffId: string;
  opening: string | null;
  onOpen: (tableId: string) => void;
  /** `null` for someone who may not seat guests. */
  seats: Seats | null;
}

function SectionTables({ section, bookings, staffId, opening, onOpen, seats }: SectionTablesProps) {
  const headingId = useId();
  const sectionBookings = bookings.sections.get(section.id);
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3 id={headingId} className="min-w-0 font-bold break-words">
          {section.name}
        </h3>
        {sectionBookings && <p className="text-sm text-muted-foreground">{sectionBookings}</p>}
      </div>
      {section.tables.length === 0 ? (
        <p className="text-sm text-muted-foreground">No tables in this section.</p>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(9.5rem,100%),1fr))] gap-2.5">
          {section.tables.map((table) => (
            <TableTile
              key={table.id}
              table={table}
              section={section}
              booking={bookings.tables.get(table.id)}
              staffId={staffId}
              opening={opening === table.id}
              waiting={opening !== null}
              onOpen={() => onOpen(table.id)}
              seats={seats}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

interface TableTileProps {
  table: BoardTable;
  section: BoardSection;
  /** Its next reservation, if one starts within the next 3 hours. */
  booking: TableBooking | undefined;
  staffId: string;
  /** This table is being opened. */
  opening: boolean;
  /** Some table is being opened. */
  waiting: boolean;
  onOpen: () => void;
  seats: Seats | null;
}

/** What the tile says; "Seat" goes below it, as a button can't hold another. */
const CONTENT_CLASSES =
  "flex w-full flex-1 flex-col items-start gap-1.5 rounded-[inherit] p-3 text-left";

/** A button where a tap opens the bill; plain text where the table is locked. */
function TableTile({
  table,
  section,
  booking,
  staffId,
  opening,
  waiting,
  onOpen,
  seats,
}: TableTileProps) {
  const { label, bill, call } = table;
  const item = useRef<HTMLLIElement>(null);
  const usable = canUse(table, staffId);
  const status = bill && TABLE_STATUS[bill.status];
  const content = (
    <>
      <span className="flex w-full flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <b className="min-w-0 text-lg break-words">{label}</b>
        {call && <Badge tone="waiting">Calling</Badge>}
      </span>
      <span className="flex flex-wrap gap-1.5">
        {status ? (
          <Badge tone={status.tone}>{status.label}</Badge>
        ) : (
          <Badge tone={usable ? "ready" : "neutral"}>Free</Badge>
        )}
        {!usable && <Badge className="border">Locked</Badge>}
      </span>
      {bill && (
        <span className="flex flex-wrap gap-x-1.5 text-sm">
          <span>Occupied</span> <Money amount={santim(bill.total)} className="font-semibold" />
        </span>
      )}
      {booking && (
        <span className="flex max-w-full flex-col items-start gap-1 text-sm">
          <Badge tone="brand">{booking.reserved}</Badge>
          <span className="max-w-full break-words">{booking.guest}</span>
          {/* It may wrap: the narrowest tile has less room than it takes. */}
          {booking.late && (
            <Badge tone="waiting" className="whitespace-normal">
              {LATE_TEXT}
            </Badge>
          )}
        </span>
      )}
      <span className="mt-auto max-w-full text-sm break-words text-muted-foreground">
        {opening ? "Opening…" : waiterText(table, staffId)}
      </span>
    </>
  );
  return (
    // Once "Seat" is gone, focus comes back here.
    <li ref={item} tabIndex={-1} className="min-w-0 outline-none">
      <div
        className={cn(
          "flex h-full flex-col rounded-lg border",
          usable ? "bg-card has-[>button:hover]:border-foreground/30" : "border-dashed bg-muted/50",
          usable && bill && "border-role-waiter/50",
        )}
      >
        {usable ? (
          <button
            type="button"
            className={cn(
              CONTENT_CLASSES,
              "outline-none focus-visible:ring-2 focus-visible:ring-ring",
            )}
            // Not `disabled`, which would drop the keyboard's focus.
            aria-disabled={waiting || Boolean(seats?.seating)}
            onClick={onOpen}
          >
            {content}
          </button>
        ) : (
          <div className={CONTENT_CLASSES}>{content}</div>
        )}
        {seats && (
          <SeatGuests
            {...seats}
            table={table}
            section={section}
            booking={booking}
            opening={waiting}
            tile={item}
          />
        )}
      </div>
    </li>
  );
}

interface SeatGuestsProps extends Seats {
  table: BoardTable;
  section: BoardSection;
  booking: TableBooking | undefined;
  /** Some table is being opened. */
  opening: boolean;
  tile: RefObject<HTMLLIElement | null>;
}

/**
 * "Seat {guest}" for the table's next booking, also where the table is locked
 * or in use: anyone who seats guests may do so at any table, whose waiter gets
 * the bill, and the sheet offers the free ones instead (EPIC-05/D8).
 */
function SeatGuests({
  Seat,
  seater,
  now,
  seating,
  onSeating,
  onOutcome,
  table,
  section,
  booking,
  opening,
  tile,
}: SeatGuestsProps) {
  // The board can hear that they are seated, and show the table's next
  // booking, before the answer with their bill is here.
  const shown = seating?.tableId === table.id ? seating.booking : booking;
  if (!shown) return null;
  const { reservation } = shown;
  return (
    // A long name wraps within the narrowest tile.
    <div className="px-3 pb-3 empty:hidden [&>button]:w-full [&>button]:shrink [&>button]:break-words [&>button]:whitespace-normal">
      <Seat
        key={reservation.id}
        booking={seatingBooking(reservation, table, section)}
        offered={shown === booking && seatingOpen(reservation, now)}
        seater={seater}
        returnFocus={tile}
        waiting={opening || (seating !== null && seating.booking.reservation.id !== reservation.id)}
        onBusy={(busy) => onSeating({ tableId: table.id, booking: shown }, busy)}
        onOutcome={(outcome) => {
          onOutcome(outcome);
          tile.current?.focus();
        }}
      >
        <span className="min-w-0">Seat {reservation.guestName}</span>
      </Seat>
    </div>
  );
}
