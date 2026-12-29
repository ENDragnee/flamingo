import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";
import type { PreparedTicket } from "../../service";
import type { StockTracking } from "./shared";

/**
 * Stock used by a ticket (FEATURE-0904; EPIC-09/D2, D3): the `ticketPrepared`
 * hook, inside the ticket's transaction right after its conditional
 * update. It returns at once while `stockTracking()` is false; else it reads
 * the lines' recipes and calls `applyMovements` with one `consume` row per
 * stock item, the ticket's id and its business day. It checks no
 * permission: the ticket's use case did.
 */
export type UseForTicket = (
  ctx: Ctx & { stockTracking: StockTracking },
  tx: Tx,
  ticket: PreparedTicket,
) => Promise<void>;

/** `undefined` until FEATURE-0904 replaces it: `createCore()` then wires no hook. */
export const useForTicket: UseForTicket | undefined = undefined;
