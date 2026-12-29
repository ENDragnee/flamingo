import type { RequestFormsDeps } from "@waldo/api";
import { submitLoungeRequest, submitRoomRequest } from "@waldo/core/requests";
import { guestContext } from "@/server/context";

/**
 * The guest's room and table request forms (FEATURE-0802; EPIC-08/D4 to
 * D6), wired from `@waldo/core/requests` with `guestContext()`: a guest
 * has no actor, and a received request is not audited (D16), so the
 * headers are not read.
 */
export const forms: RequestFormsDeps = {
  room: (input, form) => submitRoomRequest(guestContext(), input, form),
  lounge: (input, form) => submitLoungeRequest(guestContext(), input, form),
};
