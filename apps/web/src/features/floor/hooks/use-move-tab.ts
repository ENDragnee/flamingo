"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
  ApiError,
  getTableBoardQueryKey,
  listOpenTabsQueryKey,
  moveTab,
  type OpenTabSummary,
} from "@waldo/api-client";
import { useState } from "react";
import { isUnanswered } from "@/shared/api-refusal";
import type { QueueOutcome } from "@/shared/queue-action.client";
import { findTable, type BoardTable } from "../view-models/tables";
import { moveTabRefusalOf } from "../view-models/tabs";
import { useOneAtATime } from "./use-one-at-a-time";
import { useReadBoard } from "./use-tables";

/**
 * Moves a tab to a free table (EPIC-03/D3). A tab that has left the list,
 * moved here or elsewhere, is said through `onOutcome`; a refusal that leaves
 * it a tab is `refusal`, and by then the board was read again, so another
 * table can be picked.
 */
export function useMoveTab(tab: OpenTabSummary, onOutcome: (outcome: QueueOutcome) => void) {
  const queryClient = useQueryClient();
  const readBoard = useReadBoard();
  const { run, pending } = useOneAtATime();
  const [refusal, setRefusal] = useState<string | null>(null);

  /** Whether a move that got no answer was made after all: the tab is the table's bill now. */
  const wasMoved = async (tableId: string) => {
    const board = await readBoard().catch(() => null);
    return board !== null && findTable(board, tableId)?.bill?.id === tab.id;
  };

  const move = ({ id: tableId, label }: BoardTable) =>
    run(async () => {
      setRefusal(null);
      const error = await moveTab({ path: { id: tab.id }, body: { tableId } }).then(
        () => null,
        (reason: unknown) => reason,
      );
      if (error === null || (isUnanswered(error) && (await wasMoved(tableId)))) {
        onOutcome({ done: `${tab.tabName} is now at ${label}.`, refusal: null });
      } else if (error instanceof ApiError && error.code === "record_changed") {
        const { message } = moveTabRefusalOf(error);
        onOutcome({ done: null, refusal: `${tab.tabName}: ${message}` });
      } else {
        setRefusal(moveTabRefusalOf(error).message);
      }
      await Promise.all(
        [listOpenTabsQueryKey(), getTableBoardQueryKey()].map((queryKey) =>
          queryClient.invalidateQueries({ queryKey }),
        ),
      );
    });

  return { move, pending, refusal, clear: () => setRefusal(null) };
}
