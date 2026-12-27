import type { InnHousekeepingDeps } from "@waldo/api";

/**
 * Room status changes and the housekeeping board (FEATURE-0607), wired from `@waldo/core/inn` by that feature.
 * Until then the routes answer `unavailable`.
 */
export const housekeeping: InnHousekeepingDeps | undefined = undefined;
