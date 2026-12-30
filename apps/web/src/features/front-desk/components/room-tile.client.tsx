"use client";

import type { BoardRoom } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import Link from "next/link";
import { dateText, ROOM_STATUS } from "@/shared/inn-words";
import { bookingInRoom, STATUS_CLASSES } from "../view-models/board";
import { markOf } from "../view-models/bookings";

interface RoomTileProps {
  room: BoardRoom;
  opensBookings: boolean;
}

/** One room: its status, who is in it and who arrives today. It opens the booking, if there is one. */
export function RoomTile({ room, opensBookings }: RoomTileProps) {
  const { number, roomType, status, outOfOrderNote, stay, arrival } = room;
  const bookingId = bookingInRoom(room);
  const { edge, badge } = STATUS_CLASSES[status];
  const stayMark = stay && markOf(stay);
  const classes = cn(
    "flex h-full min-h-[7.5rem] flex-col gap-1.5 rounded-md border border-l-[6px] bg-card px-3 py-2.5",
    edge,
  );
  const content = (
    <>
      <span className="flex flex-wrap items-baseline gap-x-2">
        <b className="text-xl leading-6 font-extrabold">{number}</b>{" "}
        <span className="min-w-0 text-sm break-words text-muted-foreground">{roomType.name}</span>
      </span>
      {stay && (
        <span className="min-w-0 break-words">
          <b className="block">{stay.guestName}</b>
          <span className="block text-sm text-muted-foreground">
            Until {dateText(stay.checkOutDate)}
          </span>
          {stay.balance !== undefined && (
            <span className="block text-sm text-muted-foreground">
              Balance <Money amount={santim(stay.balance)} />
            </span>
          )}
        </span>
      )}
      {arrival && (
        <span className="min-w-0 text-sm break-words">
          Arriving: <b>{arrival.guestName}</b>
        </span>
      )}
      {!stay && !arrival && <span className="text-sm text-muted-foreground">Vacant</span>}
      {outOfOrderNote && (
        <span className="min-w-0 text-sm break-words text-muted-foreground">{outOfOrderNote}</span>
      )}
      <span className="mt-auto flex flex-wrap gap-1 pt-1">
        <Badge className={badge}>{ROOM_STATUS[status].label}</Badge>
        {stayMark && <Badge tone={stayMark.tone}>{stayMark.label}</Badge>}
        {arrival &&
          (arrival.late ? (
            <Badge tone="waiting">Late</Badge>
          ) : (
            <Badge tone="brand">Arrives today</Badge>
          ))}
      </span>
    </>
  );
  return (
    <li>
      {bookingId && opensBookings ? (
        <Link
          href={`/bookings/${bookingId}`}
          className={cn(
            classes,
            "outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          {content}
        </Link>
      ) : (
        <div className={classes}>{content}</div>
      )}
    </li>
  );
}
