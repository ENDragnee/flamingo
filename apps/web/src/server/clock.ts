import type { Clock } from "@waldo/shared";

/**
 * The app's clock, handed to the API and to every use case's `ctx.clock`.
 * A test fixes "now" by spying on it:
 *
 *   vi.spyOn(clock, "now").mockReturnValue(new Date("2026-12-26T20:00:00Z"));
 */
export const clock: Clock = { now: () => new Date() };
