import type { RequestConfirmDeps } from "@waldo/api";

/**
 * Confirming a request as a booking or a reservation (FEATURE-0804), wired
 * from `@waldo/core/requests`. `undefined` until then, so the routes answer
 * `unavailable`.
 */
export const confirm: RequestConfirmDeps | undefined = undefined;
