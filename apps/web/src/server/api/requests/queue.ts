import type { RequestQueueDeps } from "@waldo/api";

/**
 * The front desk's queue, a request's detail and declining (FEATURE-0803),
 * wired from `@waldo/core/requests`. `undefined` until then, so the routes
 * answer `unavailable`.
 */
export const queue: RequestQueueDeps | undefined = undefined;
