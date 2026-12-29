import type { Tx } from "@waldo/db";
import type { Ctx } from "../../context";

/**
 * Where another module joins a ticket's or a round's work (EPIC-09/D2),
 * without `service` importing it: `createCore()` binds the hooks once, as
 * it binds `staff`'s listeners (EPIC-02/D10). Without them, service works
 * as it always has.
 */

/** A ticket that has just become ready (or been served at the counter from queued). */
export interface PreparedTicket {
  id: string;
  station: "bar" | "kitchen";
  /** The ticket's own business day. */
  businessDayId: string;
  /** Its lines, as `service` read them: `stock` never reads `RoundItem`. */
  lines: readonly { serveId: string; quantity: number }[];
}

export interface ServiceHooks {
  /**
   * Inside the ticket's transaction, right after its conditional update
   * set `readyAt` for the first time: `markReady`, and `counterServe` from
   * `queued`. A hook that throws rolls the ticket back.
   */
  ticketPrepared?(ctx: Ctx, tx: Tx, ticket: PreparedTicket): Promise<void>;
  /**
   * Servings left for these serves, inside the draft's or the send's
   * transaction; a serve not in the answer is not tracked. `addDraftItem`
   * refuses a serve at 0 with `none_left`, and `sendRound` counts a line at
   * 0 as unavailable.
   */
  servingsLeft?(tx: Tx, serveIds: readonly string[]): Promise<ReadonlyMap<string, number>>;
}

/** No hooks: what service does on its own. */
export const NO_HOOKS: ServiceHooks = Object.freeze({});
