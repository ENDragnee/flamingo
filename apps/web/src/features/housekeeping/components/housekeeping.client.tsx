"use client";

import type { HousekeepingBoard, HousekeepingRoom, RoomStatus } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { useId, useLayoutEffect, useRef, useState } from "react";
import { Outcome } from "@/shared/panel-form.client";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useNow } from "@/shared/use-now.client";
import { useHousekeepingBoard } from "../hooks/use-housekeeping";
import { doneText, GROUPS, waitingText } from "../view-models/rooms";
import { ReportProblem } from "./report-problem.client";
import { RoomCard } from "./room-card.client";

const NOTHING_YET: QueueOutcome = { done: null, refusal: null };

/**
 * The housekeeping board (FEATURE-0607, task 7.5; EPIC-06/D20, D26), after
 * v4's: the arrivals with no room yet, then every room by status, those with
 * an arrival today first, each with its next step.
 */
export function Housekeeping() {
  const { board, error } = useHousekeepingBoard();
  /** What became of the last step, said above the group the room was in. */
  const [outcome, setOutcome] = useState<(QueueOutcome & { status: RoomStatus }) | null>(null);
  const [reporting, setReporting] = useState<HousekeepingRoom | null>(null);
  /** Where focus goes when the report closes: its button, or the group once the card is leaving. */
  const returnTo = useRef<HTMLElement | null>(null);
  const now = useNow();
  const id = useId();
  const headingId = (status: RoomStatus) => `${id}-${status}`;

  // Next keeps this screen when it is left; both are old by then.
  useLayoutEffect(
    () => () => {
      setOutcome(null);
      setReporting(null);
    },
    [],
  );

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the rooms. Reload the page to try again.
      </p>
    );
  }
  if (!board) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const rooms = board.groups.flatMap((group) => group.rooms);
  return (
    <div className="flex flex-col gap-6">
      <WaitingArrivals waiting={board.waiting} />
      {rooms.length === 0 ? (
        <p className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
          No rooms yet. Admin adds them under Rooms and rates.
        </p>
      ) : (
        board.groups.map((group) => (
          <RoomGroup
            key={group.status}
            headingId={headingId(group.status)}
            group={group}
            now={now}
            outcome={outcome?.status === group.status ? outcome : NOTHING_YET}
            onOutcome={(said) => setOutcome({ ...said, status: group.status })}
            onReport={(room, button) => {
              returnTo.current = button;
              setReporting(room);
            }}
          />
        ))
      )}
      <ReportProblem
        room={reporting}
        current={rooms.find((room) => room.id === reporting?.id)}
        finalFocus={returnTo}
        onClose={() => setReporting(null)}
        onReported={({ number, status }) => {
          returnTo.current = document.getElementById(headingId(status));
          setReporting(null);
          setOutcome({ done: doneText(number, "out_of_order"), refusal: null, status });
        }}
      />
    </div>
  );
}

/** Arrivals today that front desk has not given a room, per type: no guest is named. */
function WaitingArrivals({ waiting }: Pick<HousekeepingBoard, "waiting">) {
  if (waiting.length === 0) return null;
  return (
    <ul
      aria-label="Arrivals with no room yet"
      className="flex flex-col gap-1 rounded-lg bg-waiting-soft p-4 font-semibold text-waiting"
    >
      {waiting.map((entry) => (
        <li key={entry.roomType.id} className="break-words">
          {waitingText(entry)}
        </li>
      ))}
    </ul>
  );
}

interface RoomGroupProps {
  headingId: string;
  group: HousekeepingBoard["groups"][number];
  now: number;
  outcome: QueueOutcome;
  onOutcome: (outcome: QueueOutcome) => void;
  onReport: (room: HousekeepingRoom, button: HTMLElement) => void;
}

/** The rooms of one status, in the server's order. */
function RoomGroup({ headingId, group, now, outcome, onOutcome, onReport }: RoomGroupProps) {
  const { title, empty } = GROUPS[group.status];
  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      <header className="flex items-center gap-3">
        <h2 id={headingId} tabIndex={-1} className="scroll-mt-28 text-lg font-bold outline-none">
          {title}
        </h2>
        {group.rooms.length > 0 && <Badge>{group.rooms.length}</Badge>}
      </header>
      {/* In one box, so the empty messages leave no gaps. */}
      <div>
        <Outcome done={outcome.done} refusal={outcome.refusal} />
      </div>
      {group.rooms.length === 0 ? (
        <p className="rounded-lg border border-dashed p-5 text-center text-muted-foreground">
          {empty}
        </p>
      ) : (
        <ol
          aria-labelledby={headingId}
          className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,18rem),1fr))] items-start gap-4"
        >
          {group.rooms.map((room) => (
            <li key={room.id} className="min-w-0">
              <RoomCard
                room={room}
                now={now}
                onOutcome={onOutcome}
                onReport={(button) => onReport(room, button)}
              />
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
