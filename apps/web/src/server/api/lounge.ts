import type { LoungeModuleDeps } from "@waldo/api";
import { booking } from "@/server/api/lounge/booking";
import { choices } from "@/server/api/lounge/choices";
import { ending } from "@/server/api/lounge/ending";
import { lists } from "@/server/api/lounge/lists";
import { seating } from "@/server/api/lounge/seating";

/**
 * The lounge module's use cases for `@waldo/api` (EPIC-05/D1, EPIC-11/D5),
 * one group per feature, each wired in its own file in `lounge/`. A group
 * that is still `undefined` answers `unavailable`.
 */
export const lounge: LoungeModuleDeps = { choices, booking, seating, ending, lists };
