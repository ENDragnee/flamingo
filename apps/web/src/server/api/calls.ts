import type { CallsModuleDeps } from "@waldo/api";
import { attendCall, callWaiter, listOpenCalls } from "@waldo/core/service";
import { contextFor, guestContext } from "@/server/context";

/**
 * The calls module's use cases for `@waldo/api` (EPIC-11/D5). Its wiring is
 * moved here as it was; FEATURE-1104 moves the module itself.
 */
export const calls: CallsModuleDeps = {
  list: (actor) => listOpenCalls(contextFor(actor)),
  attend: (actor, id, headers) => attendCall(contextFor(actor, headers), id),
  guestCall: (qrCode) => callWaiter(guestContext(), qrCode),
};
