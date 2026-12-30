"use client";

import type { RoomBoard } from "@waldo/api-client";
import type { ReactNode } from "react";
import { useRoomBoard } from "../hooks/use-room-board";

interface FreshBoardProps {
  staffId: string;
  children: (board: RoomBoard) => ReactNode;
}

/** A form that waits for the inn's dates as they are now, never the browser's (EPIC-06/D3). */
export function FreshBoard({ staffId, children }: FreshBoardProps) {
  const { board, error, fresh } = useRoomBoard(staffId);
  if (error) {
    return (
      <p role="alert" className="font-medium text-destructive">
        Couldn&apos;t read the inn&apos;s dates. Close this and open it again.
      </p>
    );
  }
  if (!board || !fresh) {
    return <div aria-hidden="true" className="h-96 animate-pulse rounded-lg bg-secondary" />;
  }
  return children(board);
}
