import type { LoungeEndingDeps } from "@waldo/api";

/**
 * Cancel, no-show and "Left without ordering" (FEATURE-0504), wired from `@waldo/core/lounge` by that feature.
 * Until then the routes answer `unavailable`.
 */
export const ending: LoungeEndingDeps | undefined = undefined;
