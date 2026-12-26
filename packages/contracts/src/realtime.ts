import { z } from "zod";

/**
 * Flamingo's live-update topics (DEC-0019, ARCH-006 §3): one per area, and
 * `user:{id}` for one person. `@waldo/capabilities` decides who may listen
 * to each. Add an area here in the change that first publishes on it.
 */
export const REALTIME_AREAS = [
  "staff",
  "floor",
  "cashier",
  "bar",
  "kitchen",
  "frontdesk",
  "housekeeping",
] as const;
export type RealtimeArea = (typeof REALTIME_AREAS)[number];
export type RealtimeTopic = RealtimeArea | `user:${string}`;

/** One person's own topic. */
export const userTopic = (userId: string): RealtimeTopic => `user:${userId}`;

/**
 * The signals sent after a write: what kind of record changed and its id,
 * never its data. A screen that hears one refetches. Add a type in the change
 * that first publishes it.
 */
export const realtimeEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("staff.changed"), id: z.string() }),
  /** A role was created, edited or deleted; `id` is its key. */
  z.object({ type: z.literal("role.changed"), id: z.string() }),
  /**
   * The menu changed; `id` is the item or category. Sent on `floor`,
   * `cashier`, `bar` and `kitchen` (EPIC-02/D5).
   */
  z.object({ type: z.literal("menu.changed"), id: z.string() }),
  /** A section or table changed, waiters included; `id` is its id. Sent on `floor` and `cashier`. */
  z.object({ type: z.literal("venue.changed"), id: z.string() }),
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
