import type { RequestFormsDeps } from "@waldo/api";

/**
 * The guest's room and table request forms (FEATURE-0802), wired from
 * `@waldo/core/requests` with `guestContext()`. `undefined` until then, so
 * the routes answer `unavailable`.
 */
export const forms: RequestFormsDeps | undefined = undefined;
