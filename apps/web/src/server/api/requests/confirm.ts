import type { RequestConfirmDeps } from "@waldo/api";
import { confirmLoungeRequest, confirmRoomRequest } from "@waldo/core/requests";
import { contextFor } from "@/server/context";

/**
 * Confirming a request by saving or linking its booking or reservation
 * (FEATURE-0804; EPIC-08/D11, D12), wired from `@waldo/core/requests`.
 */
export const confirm: RequestConfirmDeps = {
  booking: (actor, id, input, headers) => confirmRoomRequest(contextFor(actor, headers), id, input),
  reservation: (actor, id, input, headers) =>
    confirmLoungeRequest(contextFor(actor, headers), id, input),
};
