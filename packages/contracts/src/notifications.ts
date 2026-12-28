import { z } from "zod";

/**
 * A staff member's notifications (EPIC-03/D7): they stay until dismissed.
 * Every kind the schema has is listed; epic 3 writes `round_rejected`,
 * `ticket_ready` and `table_call`; epic 5 `reservation_seated`; epic 6
 * `room_ready_for_arrival`; epic 8 `booking_request`.
 */

export const NOTIFICATION_KINDS = [
  "round_rejected",
  "ticket_ready",
  "ticket_on_hold",
  "ticket_chased",
  "table_call",
  "discount_needs_approval",
  "overpayment",
  "low_stock",
  "reservation_seated",
  "room_ready_for_arrival",
  "booking_request",
] as const;
export const notificationKindSchema = z.enum(NOTIFICATION_KINDS).meta({ id: "NotificationKind" });
export type NotificationKind = z.infer<typeof notificationKindSchema>;

export const notificationSchema = z
  .object({
    id: z.uuid(),
    kind: notificationKindSchema,
    title: z.string(),
    body: z.string().nullable(),
    /** The staff screen to open, such as "/floor/bills/<id>". */
    href: z.string().nullable(),
    createdAt: z.iso.datetime({ offset: true }),
  })
  .meta({ id: "Notification" });
export type NotificationView = z.infer<typeof notificationSchema>;
