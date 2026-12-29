/**
 * The `stock-sync` job (FEATURE-0907; EPIC-09/D19), run every minute by
 * `/api/cron/stock-sync` with `venueFlag("stock")` and a context without an
 * actor. `platform.ts` registers it. `undefined` until the lane replaces
 * it: the job is then not registered and answers `not_found`.
 */
export const stockSync: (() => Promise<Record<string, unknown>>) | undefined = undefined;
