"use client";

import type { Room, RoomType } from "@waldo/api-client";
import { santim } from "@waldo/shared";
import { Badge } from "@waldo/ui/components/badge";
import { Button } from "@waldo/ui/components/button";
import { Money } from "@waldo/ui/components/money";
import { cn } from "@waldo/ui/lib/utils";
import { useId, useLayoutEffect, useState, type ReactNode } from "react";
import { SETUP_BUTTON_CLASSES } from "@/shared/panel-form.client";
import { useInn } from "../hooks/use-rooms-admin";
import { plural } from "../view-models/room-types";
import { ROOM_STATUS } from "../view-models/rooms";
import { InnTimes } from "./inn-times.client";
import { AddRoomPanel, EditRoomPanel } from "./room-panel.client";
import { AddRoomTypePanel, EditRoomTypePanel } from "./room-type-panel.client";

/** The form open beside the lists. An open room is kept as it was, in case someone else removes it. */
type Open =
  | { form: "new-type" }
  | { form: "type"; id: string }
  | { form: "new-room" }
  | { form: "room"; room: Room };

/**
 * Admin's rooms screen (FEATURE-0602, task 2.6; EPIC-06/D26), after v4's
 * "Rooms and rates": the room types with their rates, the rooms, and the
 * check-in and check-out times. A form opens beside the lists.
 */
export function RoomsAdmin() {
  const { inn, error } = useInn();
  const [open, setOpen] = useState<Open | null>(null);
  const noTypesId = useId();

  // Next keeps this screen when it is left; a form left open is old by then.
  useLayoutEffect(() => () => setOpen(null), []);

  if (error) {
    return (
      <p role="alert" className="rounded-lg border bg-card p-5 font-medium text-destructive">
        Couldn&apos;t load the rooms. Reload the page to try again.
      </p>
    );
  }
  if (!inn) {
    return <div aria-hidden="true" className="h-64 animate-pulse rounded-lg bg-secondary" />;
  }

  const { types, rooms } = inn;
  const noTypes = types.length === 0;
  const openType = open?.form === "type" ? types.find(({ id }) => id === open.id) : undefined;
  const openRoom = open?.form === "room" ? open.room : undefined;
  const liveRoom = openRoom && rooms.find(({ id }) => id === openRoom.id);
  const close = () => setOpen(null);

  return (
    <div
      className={cn(
        "grid items-start gap-4",
        open && "min-[1100px]:grid-cols-[minmax(0,1fr)_23rem]",
      )}
    >
      <div className="flex min-w-0 flex-col gap-8">
        <ListSection
          title="Room types"
          count={plural(types.length, "type")}
          action={
            <Button
              type="button"
              className={SETUP_BUTTON_CLASSES}
              onClick={() => setOpen({ form: "new-type" })}
            >
              Add room type
            </Button>
          }
        >
          {noTypes ? (
            <Empty>No room types yet. Add one with its rate, then its rooms.</Empty>
          ) : (
            <TypeList
              types={types}
              openId={openType?.id}
              onEdit={({ id }) => setOpen({ form: "type", id })}
            />
          )}
        </ListSection>
        <ListSection
          title="Rooms"
          count={plural(rooms.length, "room")}
          action={
            <Button
              type="button"
              className={SETUP_BUTTON_CLASSES}
              disabled={noTypes}
              aria-describedby={noTypes ? noTypesId : undefined}
              onClick={() => setOpen({ form: "new-room" })}
            >
              Add room
            </Button>
          }
        >
          {noTypes ? (
            <Empty id={noTypesId}>Every room has a type, so add a room type first.</Empty>
          ) : rooms.length === 0 ? (
            <Empty>No rooms yet.</Empty>
          ) : (
            <RoomList
              rooms={rooms}
              openId={openRoom?.id}
              onEdit={(room) => setOpen({ form: "room", room })}
            />
          )}
        </ListSection>
        <InnTimes />
      </div>
      {open?.form === "new-type" && <AddRoomTypePanel onClose={close} />}
      {openType && <EditRoomTypePanel key={openType.id} type={openType} onClose={close} />}
      {open?.form === "new-room" && <AddRoomPanel types={types} onClose={close} />}
      {openRoom && (
        <EditRoomPanel
          key={openRoom.id}
          room={liveRoom ?? openRoom}
          gone={!liveRoom}
          types={types}
          onClose={close}
          // Another form may have been opened since.
          onRemoved={() =>
            setOpen((now) => (now?.form === "room" && now.room.id === openRoom.id ? null : now))
          }
        />
      )}
    </div>
  );
}

interface ListSectionProps {
  title: string;
  count: string;
  action: ReactNode;
  children: ReactNode;
}

function ListSection({ title, count, action, children }: ListSectionProps) {
  const id = useId();
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-baseline gap-2">
          <h2 id={id} className="text-lg font-bold">
            {title}
          </h2>
          <span className="text-sm text-muted-foreground">{count}</span>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function Empty({ id, children }: { id?: string; children: ReactNode }) {
  return (
    <p id={id} className="rounded-lg border border-dashed p-8 text-center text-muted-foreground">
      {children}
    </p>
  );
}

const TABLE = "w-full border-collapse text-[0.95rem]";
const HEAD_ROW = "border-b text-left text-sm text-muted-foreground";
const HEAD = "px-4 py-3 font-semibold";
/** A column a narrow list has no room for; its row says it under the name. */
const WIDE = "hidden @min-[480px]:table-cell";
const CELL = "px-4 py-2.5";
const UNDER_NAME = "flex flex-col items-start gap-1 text-sm text-muted-foreground";

interface EditButtonProps {
  name: string;
  open: boolean;
  onClick: () => void;
}

function EditCell({ name, open, onClick }: EditButtonProps) {
  return (
    <td className="py-2.5 pr-3 text-right">
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-label={`Edit ${name}`}
        aria-pressed={open}
        onClick={onClick}
      >
        Edit
      </Button>
    </td>
  );
}

const ActionsHead = () => (
  <th scope="col" className="py-3 pr-3">
    <span className="sr-only">Actions</span>
  </th>
);

interface TypeListProps {
  types: readonly RoomType[];
  openId: string | undefined;
  onEdit: (type: RoomType) => void;
}

/** Its columns follow the list's own width, which the open form narrows. */
function TypeList({ types, openId, onEdit }: TypeListProps) {
  return (
    <div className="@container overflow-x-auto rounded-lg border bg-card">
      <table aria-label="Room types" className={TABLE}>
        <thead>
          <tr className={HEAD_ROW}>
            <th scope="col" className={HEAD}>
              Type
            </th>
            <th scope="col" className={cn(HEAD, WIDE)}>
              Most guests
            </th>
            <th scope="col" className={HEAD}>
              Rate per night
            </th>
            <th scope="col" className={cn(HEAD, WIDE)}>
              Rooms
            </th>
            <ActionsHead />
          </tr>
        </thead>
        <tbody>
          {types.map((type) => (
            <tr
              key={type.id}
              className={cn(
                "border-t first:border-t-0",
                type.id === openId && "bg-role-stock-soft",
              )}
            >
              <th scope="row" className={cn(CELL, "text-left font-normal")}>
                <b>{type.name}</b>
                {type.description && (
                  <span className="block text-sm break-words text-muted-foreground">
                    {type.description}
                  </span>
                )}
                <span className={cn(UNDER_NAME, "@min-[480px]:hidden")}>
                  Up to {plural(type.maxGuests, "guest")}, {plural(type.rooms, "room")}
                </span>
              </th>
              <td className={cn(CELL, WIDE, "tabular-nums")}>{type.maxGuests}</td>
              <td className={CELL}>
                <Money amount={santim(type.nightlyRate)} />
              </td>
              <td className={cn(CELL, WIDE, "tabular-nums")}>{type.rooms}</td>
              <EditCell name={type.name} open={type.id === openId} onClick={() => onEdit(type)} />
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface RoomListProps {
  /** By number, as the API sends them. */
  rooms: readonly Room[];
  openId: string | undefined;
  onEdit: (room: Room) => void;
}

/** The status is only shown: housekeeping and the room board change it (EPIC-06/D20, D21). */
function RoomList({ rooms, openId, onEdit }: RoomListProps) {
  return (
    <div className="@container overflow-x-auto rounded-lg border bg-card">
      <table aria-label="Rooms" className={TABLE}>
        <thead>
          <tr className={HEAD_ROW}>
            <th scope="col" className={HEAD}>
              Room
            </th>
            <th scope="col" className={cn(HEAD, WIDE)}>
              Type
            </th>
            <th scope="col" className={cn(HEAD, WIDE)}>
              Floor
            </th>
            <th scope="col" className={HEAD}>
              Status
            </th>
            <ActionsHead />
          </tr>
        </thead>
        <tbody>
          {rooms.map((room) => {
            const { label, tone } = ROOM_STATUS[room.status];
            return (
              <tr
                key={room.id}
                className={cn(
                  "border-t first:border-t-0",
                  room.id === openId && "bg-role-stock-soft",
                )}
              >
                <th scope="row" className={cn(CELL, "text-left font-normal")}>
                  <b>{room.number}</b>
                  <span className={cn(UNDER_NAME, "@min-[480px]:hidden")}>
                    {room.roomType.name}, floor {room.floor}
                  </span>
                </th>
                <td className={cn(CELL, WIDE)}>{room.roomType.name}</td>
                <td className={cn(CELL, WIDE, "tabular-nums")}>{room.floor}</td>
                <td className={CELL}>
                  <Badge tone={tone}>{label}</Badge>
                  {room.status === "out_of_order" && room.outOfOrderNote && (
                    <span className="mt-1 block text-sm break-words text-muted-foreground">
                      {room.outOfOrderNote}
                    </span>
                  )}
                </td>
                <EditCell
                  name={`room ${room.number}`}
                  open={room.id === openId}
                  onClick={() => onEdit(room)}
                />
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
