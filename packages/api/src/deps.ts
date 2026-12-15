import { systemClock, type Clock } from "@waldo/shared";

/**
 * What the API needs from the outside world. The app builds it once from
 * `serverEnv()`; tests pass fakes. Later epics add the database, auth,
 * Redis, realtime and payments here.
 */
export interface ApiDeps {
  clock: Clock;
}

export const defaultDeps: ApiDeps = { clock: systemClock };
