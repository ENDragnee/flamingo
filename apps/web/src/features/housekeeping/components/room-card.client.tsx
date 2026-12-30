"use client";

import type { HousekeepingRoom, RoomStatus } from "@waldo/api-client";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { cn } from "@waldo/ui/lib/utils";
import { useId } from "react";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { useRoomChange } from "../hooks/use-housekeeping";
import { doneText, GROUPS, hasMovedOn, lastChangeText, stepRefusalOf } from "../view-models/rooms";

const STATUS_EDGE: Record<RoomStatus, string> = {
  dirty: "border-t-waiting",
  cleaning: "border-t-preparing",
  ready: "border-t-ready",
  out_of_order: "border-t-destructive",
  occupied: "border-t-border",
};

interface RoomCardProps {
  room: HousekeepingRoom;
  now: number;
  /** Said above the group: the room's own card has moved on. */
  onOutcome: (outcome: QueueOutcome) => void;
  /** With the button, which gets the focus back. */
  onReport: (button: HTMLElement) => void;
}

/** A room, how it is and since when, and what housekeeping can do with it. */
export function RoomCard({ room, now, onOutcome, onReport }: RoomCardProps) {
  const { number, floor, roomType, status, outOfOrderNote, arrivalToday } = room;
  const { next, reportable } = GROUPS[status];
  const { change, clear, pending, error } = useRoomChange({
    onDone: ({ step }) => onOutcome({ done: doneText(number, step.to), refusal: null }),
    onRefused: (refused) => {
      if (hasMovedOn(refused)) {
        onOutcome({ done: null, refusal: stepRefusalOf(refused, number).message });
      }
    },
  });
  const titleId = useId();
  const changed = lastChangeText(room, now);
  // Every card has the same buttons, so their names say which room.
  const which = <span className="sr-only">{number}</span>;
  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-3 rounded-lg border border-t-4 bg-card p-4",
        STATUS_EDGE[status],
      )}
    >
      <header>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h3 id={titleId} className="text-xl font-bold">
            Room {number}
          </h3>
          {arrivalToday && <Badge tone="trouble">Arrival today</Badge>}
        </div>
        <p className="break-words">
          {roomType.name}, floor {floor}
        </p>
        {changed && <p className="text-sm text-muted-foreground">{changed}</p>}
      </header>
      {outOfOrderNote && <p className="font-semibold break-words">{outOfOrderNote}</p>}
      {(next || reportable) && (
        <div className="flex flex-wrap gap-2">
          {next && (
            <Button
              type="button"
              variant={next.to === "ready" ? "ready" : "default"}
              className={cn(
                "flex-1",
                next.to !== "ready" &&
                  "bg-role-housekeeping text-on-tone hover:bg-role-housekeeping hover:brightness-110",
              )}
              // Not `disabled`, which would drop the keyboard's focus.
              aria-disabled={pending}
              onClick={() => {
                if (!pending) change({ room, step: { to: next.to } });
              }}
            >
              {pending ? next.pending : next.label} {which}
            </Button>
          )}
          {reportable && (
            <Button
              type="button"
              variant="outline"
              className="flex-1"
              aria-disabled={pending}
              onClick={(event) => {
                if (pending) return;
                clear();
                onReport(event.currentTarget);
              }}
            >
              Report a problem {which}
            </Button>
          )}
        </div>
      )}
      <p role="alert" className="text-sm font-medium text-destructive empty:hidden">
        {error && !hasMovedOn(error) ? stepRefusalOf(error, number).message : null}
      </p>
    </article>
  );
}
