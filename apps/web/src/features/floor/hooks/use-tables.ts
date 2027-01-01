"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getTableBoard,
  getTableBoardOptions,
  getTableBoardQueryKey,
  openBill,
  type TableBoard,
} from "@waldo/api-client";
import { useLayoutEffect, useState } from "react";
import { openBillRefusalOf } from "../view-models/tables";
import { useGoToBill } from "./use-go-to-bill";

/** Every table by section, in the server's order; `undefined` until they are known. */
export function useTableBoard() {
  const { data, error } = useQuery(getTableBoardOptions());
  return { board: data?.data, error: data ? null : error };
}

/** Reads the board now, past any read already under way, and draws it. Throws when it can't. */
export function useReadBoard() {
  const queryClient = useQueryClient();
  return async (): Promise<TableBoard> => {
    const { data } = await getTableBoard();
    queryClient.setQueryData(getTableBoardQueryKey(), data);
    return data.data;
  };
}

/** Opens a table's bill, or the one already there, and goes to it (EPIC-03/D3). */
export function useOpenTable() {
  const queryClient = useQueryClient();
  const { go, pending } = useGoToBill();
  const [tableId, setTableId] = useState<string | null>(null);
  const [refusal, setRefusal] = useState<string | null>(null);

  // Next keeps this screen while the bill is open; what it said is old by then.
  useLayoutEffect(() => () => setRefusal(null), []);

  const open = (id: string) =>
    go(async () => {
      setTableId(id);
      setRefusal(null);
      const billId = await openBill({ body: { tableId: id } }).then(
        ({ data }) => data.data.id,
        (error: unknown) => {
          setRefusal(openBillRefusalOf(error).message);
          return null;
        },
      );
      // Also after a refusal, which can mean the board was out of date.
      void queryClient.invalidateQueries({ queryKey: getTableBoardQueryKey() });
      return billId;
    });

  return {
    open,
    /** The table being opened. */
    opening: pending ? tableId : null,
    refusal,
    /** Forgets the last refusal. */
    clear: () => setRefusal(null),
  };
}
