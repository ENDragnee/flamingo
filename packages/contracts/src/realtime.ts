import { z } from "zod";
import { chargeSchema } from "./charges";
import { notificationSchema } from "./notifications";
import { tableCallSchema } from "./service";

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
  "lounge",
  "frontdesk",
  "housekeeping",
  "requests",
] as const;
export type RealtimeArea = (typeof REALTIME_AREAS)[number];
export type RealtimeTopic = RealtimeArea | `user:${string}`;

/** One person's own topic. */
export const userTopic = (userId: string): RealtimeTopic => `user:${userId}`;

/** True for `user:{id}`, which only that person may listen to. */
export const isUserTopic = (topic: RealtimeTopic): topic is `user:${string}` =>
  topic.startsWith("user:");

/**
 * The signals sent after a write: what kind of record changed and its id.
 * A screen that hears one refetches. On a person's own topic (`user:{id}`)
 * a signal may also carry that person's own record, so their screen can
 * update without a refetch; on a shared topic it never carries data
 * (`signalFor`). Add a type in the change that first publishes it.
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
  /**
   * A bill or tab was opened or a tab moved to a table, or (EPIC-04/D14) its
   * parts, adjustments or payments changed, or it closed or was voided; `id`
   * is the bill. On `floor` and `cashier`, and `user:{owner}` when it is paid
   * or voided.
   */
  z.object({ type: z.literal("bill.changed"), id: z.string() }),
  /**
   * A round was sent, approved, rejected or served; `id` is the round. On
   * `cashier` and `floor`, and `user:{owner}` when approved or rejected.
   */
  z.object({ type: z.literal("round.changed"), id: z.string() }),
  /**
   * A ticket was made (approval), marked ready or served; `id` is the ticket.
   * On its station (`bar` or `kitchen`) and `floor`, and `user:{owner}` when ready
   * or marked served.
   */
  z.object({ type: z.literal("ticket.changed"), id: z.string() }),
  /**
   * A guest called or a call was attended; `id` is the call. On `floor` and
   * `user:{assigned waiter}`; on the waiter's own topic it carries the call
   * as it is now.
   */
  z.object({ type: z.literal("call.changed"), id: z.string(), call: tableCallSchema.optional() }),
  /** The business day was opened or closed; `id` is the day. On `cashier` and `floor`. */
  z.object({ type: z.literal("day.changed"), id: z.string() }),
  /**
   * A gateway charge started, was cancelled or given a code, or ended
   * (EPIC-04/D14); `id` is the charge. On `cashier` and `user:{requester}`,
   * where it carries the charge as it is now, so the waiting sheet updates
   * without a refetch.
   */
  z.object({ type: z.literal("charge.changed"), id: z.string(), charge: chargeSchema.optional() }),
  /**
   * A reservation was booked, changed, seated, cancelled, marked no-show or
   * ended (EPIC-05/D13); `id` is the reservation. On `lounge` and `floor`.
   */
  z.object({ type: z.literal("reservation.changed"), id: z.string() }),
  // Inn stays (EPIC-06/D23 lists the topics of each action).
  /**
   * A room type or room was added, changed or removed, or a room's status
   * changed; `id` is the room (or the type). On `frontdesk` and `housekeeping`.
   */
  z.object({ type: z.literal("room.changed"), id: z.string() }),
  /**
   * A booking was created, changed, cancelled, marked no-show, checked in or
   * out, moved, or its departure changed; `id` is the booking. On
   * `frontdesk` and `housekeeping`.
   */
  z.object({ type: z.literal("booking.changed"), id: z.string() }),
  /**
   * A folio was opened or closed, or a line was posted on it (a night, a
   * payment, a room charge or a reversal); `id` is the folio. On `frontdesk`.
   */
  z.object({ type: z.literal("folio.changed"), id: z.string() }),
  // Website requests (EPIC-08/D15).
  /**
   * A request was received, confirmed or declined; `id` is the request. On
   * `requests`.
   */
  z.object({ type: z.literal("request.changed"), id: z.string() }),
  // Stock (EPIC-09/D17); no area of its own.
  /**
   * A stock item moved (a ticket, a delivery, waste or a count), was added,
   * edited, archived or restored, or a recipe using it was saved; `id` is
   * the stock item. On its station (`bar` or `kitchen`), and on `floor` and
   * `cashier` when the servings left of a serve using it changed.
   */
  z.object({ type: z.literal("stock.changed"), id: z.string() }),
  /**
   * One of the listener's notifications was written or dismissed; `id` is
   * it. On `user:{recipient}` only. A new one carries the `notification`, a
   * dismissed one `dismissed: true`, so the inbox updates without a refetch.
   */
  z.object({
    type: z.literal("notification.changed"),
    id: z.string(),
    notification: notificationSchema.optional(),
    dismissed: z.literal(true).optional(),
  }),
]);
export type RealtimeEvent = z.infer<typeof realtimeEventSchema>;

/**
 * The signal as `topic` may carry it: on a shared topic (an area, which
 * everyone with its screens hears) only `{ type, id }`, whatever the use
 * case added; on a person's own topic, all of it.
 */
export function signalFor(topic: RealtimeTopic, event: RealtimeEvent): RealtimeEvent {
  if (isUserTopic(topic)) return event;
  return { type: event.type, id: event.id } as RealtimeEvent;
}
