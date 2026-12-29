import type { Tx } from "@waldo/db";
import type { StockTracking } from "./shared";

/**
 * Servings left for `service` (FEATURE-0904; EPIC-09/D4): the
 * `servingsLeft` hook, which `addDraftItem` and `sendRound` call with the
 * serves they add or send. It answers the tracked ones among `serveIds`
 * (a serve not in the answer is not tracked), and nothing while
 * `stockTracking()` is false. FEATURE-0904 also adds `servingsLeftFor`
 * here, the read behind `GET /stock/servings-left`.
 */
export type ServingsLeftHook = (
  tx: Tx,
  serveIds: readonly string[],
  stockTracking: StockTracking,
) => Promise<ReadonlyMap<string, number>>;

/** `undefined` until FEATURE-0904 replaces it: `createCore()` then wires no hook. */
export const servingsLeftHook: ServingsLeftHook | undefined = undefined;
