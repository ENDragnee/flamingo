import type { RequestQueueDeps } from "@waldo/api";
import { declineRequest, getRequest, listRequests } from "@waldo/core/requests";
import { contextFor } from "@/server/context";

/**
 * The front desk's queue, a request's detail and declining (FEATURE-0803;
 * EPIC-08/D9, D10, D13), wired from `@waldo/core/requests`.
 */
export const queue: RequestQueueDeps = {
  list: (actor, query, headers) => listRequests(contextFor(actor, headers), query),
  get: (actor, id, headers) => getRequest(contextFor(actor, headers), id),
  decline: (actor, id, input, headers) => declineRequest(contextFor(actor, headers), id, input),
};
