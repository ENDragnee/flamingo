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
  // Table service (EPIC-03/D9 lists the topics of each action).
  /** A bill or tab was opened or a tab moved to a table; `id` is the bill. On `floor` and `cashier`. */
  z.object({ type: z.literal("bill.changed"), id: z.string() }),
  /**
   * A round was sent, approved, rejected or served; `id` is the round. On
   * `cashier` and `floor`, and `user:{owner}` for a rejection.
   */
  z.object({ type: z.literal("round.changed"), id: z.string() }),
  /**
   * A ticket was made (approval), marked ready or served; `id` is the ticket.
   * On its station (`bar` or `kitchen`) and `floor`, and `user:{owner}` when ready.
   */
  z.object({ type: z.literal("ticket.changed"), id: z.string() }),
  /** A guest called or a call was attended; `id` is the call. On `floor` and `user:{assigned waiter}`. */
  z.object({ type: z.literal("call.changed"), id: z.string() }),
  /** The business day was opened; `id` is the day. On `cashier` and `floor`. */
  z.object({ type: z.literal("day.changed"), id: z.string() }),
  /** One of the listener's notifications was written or dismissed; `id` is it. On `user:{recipient}` only. */
  z.object({ type: z.literal("notification.changed"), id: z.string() }),
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;
