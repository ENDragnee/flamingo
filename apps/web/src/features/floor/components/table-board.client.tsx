"use client";

import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId } from "react";
import { LATE_TEXT } from "@/shared/reservation-words";
import { useBoardBookings } from "../hooks/use-board-bookings";
import { useOpenTable, useTableBoard } from "../hooks/use-tables";
import type { BoardBookings, TableBooking } from "../view-models/reservations";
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
  /** The venue's, which reservation times are in. */
  timeZone: string;
}

/**
 * Every table by section (FEATURE-0306, task 6.5): free or occupied, whose it
 * is, its bill's total and most urgent status. A tap opens the table's bill;
 * a table assigned to another waiter is locked. A table booked within the
 * next 3 hours says so, and a section how many bookings it has for any of
 * its tables (FEATURE-0505, task 5.6).
 */
export function TableBoard({ staffId, showsReservations, timeZone }: TableBoardProps) {
  const { board, error } = useTableBoard();
  const { bookings, failed } = useBoardBookings(showsReservations, timeZone);
  const { open, opening, refusal } = useOpenTable();
  const headingId = useId();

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
        {refusal}
      </p>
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
          onOpen={open}
        />
      ))}
    </section>
  );
}

interface SectionTablesProps {
  section: BoardSection;
  bookings: BoardBookings;
  staffId: string;
  opening: string | null;
  onOpen: (tableId: string) => void;
}

function SectionTables({ section, bookings, staffId, opening, onOpen }: SectionTablesProps) {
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
            <li key={table.id} className="min-w-0">
              <TableTile
                table={table}
                booking={bookings.tables.get(table.id)}
                staffId={staffId}
                opening={opening === table.id}
                waiting={opening !== null}
                onOpen={() => onOpen(table.id)}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface TableTileProps {
  table: BoardTable;
  /** Its next reservation, if one starts within the next 3 hours. */
  booking: TableBooking | undefined;
  staffId: string;
  /** This table is being opened. */
  opening: boolean;
  /** Some table is being opened. */
  waiting: boolean;
  onOpen: () => void;
}

const TILE_CLASSES =
  "flex h-full w-full flex-col items-start gap-1.5 rounded-lg border p-3 text-left";

/** A button where a tap opens the bill; plain text where the table is locked. */
function TableTile({ table, booking, staffId, opening, waiting, onOpen }: TableTileProps) {
  const { label, bill, call } = table;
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
  if (!usable)
    return <div className={cn(TILE_CLASSES, "border-dashed bg-muted/50")}>{content}</div>;
  return (
    <button
      type="button"
      className={cn(
        TILE_CLASSES,
        "bg-card outline-none hover:border-foreground/30 focus-visible:ring-2 focus-visible:ring-ring",
        bill && "border-role-waiter/50",
      )}
      // Not `disabled`, which would drop the keyboard's focus.
      aria-disabled={waiting}
      onClick={onOpen}
    >
      {content}
    </button>
  );
}
