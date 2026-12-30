"use client";

import type { BoardRoom, RoomBoard as Board } from "@waldo/api-client";
import { cn } from "@waldo/ui/lib/utils";
import { useState } from "react";
import { Chips } from "@/shared/chips.client";
import { dateText, ROOM_STATUS } from "@/shared/inn-words";
import { useRoomBoard } from "../hooks/use-room-board";
import { FILTERS, shortTexts, STATUS_CLASSES, type RoomFilter } from "../view-models/board";
import { BoardList } from "./board-list.client";
import { NewBooking } from "./new-booking.client";
import { RoomTile } from "./room-tile.client";

interface RoomBoardProps {
  staffId: string;
  /** They have the Bookings screen, so a tile or a row opens its booking. */
  opensBookings: boolean;
}

/**
 * The room board (FEATURE-0608, task 8.4; EPIC-06/D21, D26), after v4's
 * front desk screen: the chips, a tile for each room, today's arrivals and
 * departures beside them, and the nights with more bookings than rooms.
 * Every date, count and mark is the API's, on the venue's clock.
 */
export function RoomBoard({ staffId, opensBookings }: RoomBoardProps) {
  const { board, error } = useRoomBoard(staffId);
  const [filter, setFilter] = useState<RoomFilter>("all");

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the room board. Reload the page to try again.
      </p>
    );
  }
  if (!board) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const { holds } = FILTERS.find(({ value }) => value === filter)!;
  const waitsForRoom = board.arrivals.some(({ room, notClosed }) => !room && !notClosed);
  return (
    <div className="@container flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>
          <b>{dateText(board.today)}</b>
          <span className="text-muted-foreground">
            . Check-in from {board.checkInTime}, check-out by {board.checkOutTime}.
          </span>
        </p>
        {/* The Bookings screen and booking are one permission, `inn.booking.manage`. */}
        {opensBookings && <NewBooking staffId={staffId} />}
      </div>
      <Overbooked overbooked={board.overbooked} />
      <Chips
        legend="Rooms to show"
        options={FILTERS.map(({ value, label, count }) => ({ value, label, count: count(board) }))}
        selected={filter}
        onSelect={setFilter}
      />
      <div className="grid items-start gap-4 @min-[42rem]:grid-cols-[minmax(0,1fr)_17rem]">
        <div className="flex min-w-0 flex-col gap-3">
          <Legend />
          {filter === "arrivals" && waitsForRoom && (
            <p className="text-sm text-muted-foreground">
              Arrivals with no room yet are only in the Arrivals list.
            </p>
          )}
          <Tiles
            rooms={board.rooms.filter(holds)}
            empty={board.rooms.length > 0 ? "No rooms to show here." : "There are no rooms yet."}
            opensBookings={opensBookings}
          />
        </div>
        <aside className="flex min-w-0 flex-col gap-4">
          <BoardList
            title="Arrivals"
            bookings={board.arrivals}
            empty="No arrivals today."
            opensBookings={opensBookings}
          />
          <BoardList
            title="Departures"
            bookings={board.departures}
            empty="No departures today."
            opensBookings={opensBookings}
          />
        </aside>
      </div>
    </div>
  );
}

/** The nights of the next 30 days a type has more bookings than rooms (EPIC-06/D7). */
function Overbooked({ overbooked }: Pick<Board, "overbooked">) {
  if (overbooked.length === 0) return null;
  return (
    <section
      aria-label="Overbooked"
      className="rounded-lg border border-waiting bg-waiting-soft px-4 py-3 text-waiting"
    >
      <h2 className="font-bold">More bookings than rooms</h2>
      <ul className="mt-1.5 flex flex-col gap-1">
        {overbooked.map(({ roomType, nights }) => (
          <li key={roomType.id}>
            <b>{roomType.name}</b>: {shortTexts(nights).join("; ")}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Legend() {
  return (
    <ul aria-label="Room colours" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
      {Object.entries(ROOM_STATUS).map(([status, { label }]) => (
        <li
          key={status}
          className={cn(
            "border-l-[6px] pl-1.5 leading-4 text-muted-foreground",
            STATUS_CLASSES[status as BoardRoom["status"]].edge,
          )}
        >
          {label}
        </li>
      ))}
    </ul>
  );
}

interface TilesProps {
  rooms: readonly BoardRoom[];
  empty: string;
  opensBookings: boolean;
}

function Tiles({ rooms, empty, opensBookings }: TilesProps) {
  if (rooms.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
        {empty}
      </p>
    );
  }
  return (
    <ul
      aria-label="Rooms"
      className="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-2.5"
    >
      {rooms.map((room) => (
        <RoomTile key={room.id} room={room} opensBookings={opensBookings} />
      ))}
    </ul>
  );
}
