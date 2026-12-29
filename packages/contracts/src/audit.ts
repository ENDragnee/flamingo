import { z } from "zod";

/**
 * Flamingo's audit vocabulary (EPIC-01 audit-log spec, ARCH-006 §7). Every
 * entry's `action` and `entityType` is one of these, so the Exceptions view
 * can filter on them and a typo cannot start a second history. Add a value
 * here in the change that first records it.
 */
export const AUDIT_ACTIONS = [
  // Sign-in and access
  "auth.sign-in-failed",
  "auth.denied",
  // Staff accounts
  "staff.created",
  "staff.updated",
  "staff.role-changed",
  "staff.deactivated",
  "staff.reactivated",
  "staff.password-reset",
  // Roles
  "role.created",
  "role.updated",
  "role.deleted",
  // Service and billing
  "round.rejected",
  "bill.voided",
  "adjustment.requested",
  "adjustment.applied",
  "adjustment.approved",
  "adjustment.declined",
  "adjustment.removed",
  "payment.recorded",
  "payment.manual",
  "payment.reviewed",
  // Unused in v1: no refunds through a provider (DEC-0042).
  "payment.refunded",
  // Lounge reservations (EPIC-05/D14)
  "reservation.created",
  "reservation.changed",
  "reservation.seated",
  "reservation.cancelled",
  "reservation.no-show",
  "reservation.left",
  // Inn stays (EPIC-06/D24)
  "room-type.created",
  "room-type.changed",
  "room.created",
  "room.changed",
  "room.removed",
  "booking.created",
  "booking.changed",
  "booking.cancelled",
  "booking.no-show",
  "booking.checked-in",
  "booking.checked-out",
  "booking.departure-changed",
  "booking.moved",
  /** A bill part charged to a room (EPIC-06/D19). */
  "folio.posted",
  "folio.reversed",
  // Menu and venue
  "menu.category-created",
  "menu.category-updated",
  "menu.categories-reordered",
  "menu.item-created",
  "menu.item-updated",
  "menu.item-hidden",
  "menu.item-shown",
  "menu.item-deleted",
  "menu.serve-added",
  "menu.serve-renamed",
  "menu.serves-reordered",
  "menu.serve-retired",
  "menu.price-changed",
  "menu.sold-out",
  "menu.available",
  "menu.recipe-changed",
  "venue.section-created",
  "venue.section-renamed",
  "venue.sections-reordered",
  "venue.section-removed",
  "venue.table-created",
  "venue.table-updated",
  "venue.table-removed",
  "venue.waiter-assigned",
  "venue.waiter-unassigned",
  "venue.tables-shared",
  /** A table's QR code replaced; never records the code (EPIC-08/D16). */
  "venue.table-qr-replaced",
  // Website requests (EPIC-08/D16). A received request is not audited.
  "booking-request.confirmed",
  "booking-request.declined",
  // Stock (EPIC-09/D18). A ticket's use and a count that matches are not audited.
  "stock.item-created",
  "stock.item-changed",
  "stock.item-archived",
  "stock.item-restored",
  "stock.received",
  "stock.wasted",
  "stock.count-corrected",
  // Settings
  "feature-flag.changed",
  "day.opened",
  "day.closed",
  "settings.payments-changed",
  "settings.lounge-changed",
  "settings.inn-changed",
  /** The public site's facts or the per-phone limit (EPIC-08/D17). */
  "settings.site-changed",
  // Reports (EPIC-07/D14): a CSV export, written at once, never buffered.
  "report.exported",
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** What an entry is about. */
export const AUDIT_ENTITY_TYPES = [
  "staff",
  "role",
  "session",
  "bill",
  "round",
  "payment",
  "adjustment",
  "charge",
  "reservation",
  "room-type",
  "room",
  "booking",
  "folio",
  "menu-category",
  "menu-item",
  "venue",
  "section",
  "table",
  "stock-item",
  "feature-flag",
  "business-day",
  "settings",
  /** A website request (EPIC-08/D16). */
  "booking-request",
  /** A report exported as CSV; `entityId` is its key (EPIC-07/D14). */
  "report",
  /** A refused request: the entity is the resource kind the caller asked for. */
  "request",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

/**
 * The audit log viewer's groups (EPIC-07/D13): every action is in exactly
 * one (a test checks it), so a group chip such as "Money changes" lists one
 * set of actions. Add a new action to its group in the change that adds it.
 */
export const AUDIT_ACTION_GROUPS = {
  money: [
    "payment.recorded",
    "payment.manual",
    "payment.reviewed",
    "payment.refunded",
    "adjustment.requested",
    "adjustment.applied",
    "adjustment.approved",
    "adjustment.declined",
    "adjustment.removed",
    "bill.voided",
    "day.opened",
    "day.closed",
    "folio.posted",
    "folio.reversed",
    "settings.payments-changed",
  ],
  service: ["round.rejected"],
  staff: [
    "staff.created",
    "staff.updated",
    "staff.role-changed",
    "staff.deactivated",
    "staff.reactivated",
    "staff.password-reset",
    "role.created",
    "role.updated",
    "role.deleted",
  ],
  security: ["auth.sign-in-failed", "auth.denied", "feature-flag.changed", "report.exported"],
  menu: [
    "menu.category-created",
    "menu.category-updated",
    "menu.categories-reordered",
    "menu.item-created",
    "menu.item-updated",
    "menu.item-hidden",
    "menu.item-shown",
    "menu.item-deleted",
    "menu.serve-added",
    "menu.serve-renamed",
    "menu.serves-reordered",
    "menu.serve-retired",
    "menu.price-changed",
    "menu.sold-out",
    "menu.available",
    "menu.recipe-changed",
    "venue.section-created",
    "venue.section-renamed",
    "venue.sections-reordered",
    "venue.section-removed",
    "venue.table-created",
    "venue.table-updated",
    "venue.table-removed",
    "venue.waiter-assigned",
    "venue.waiter-unassigned",
    "venue.tables-shared",
    "venue.table-qr-replaced",
    // Beside the venue's setup (EPIC-08/D16).
    "settings.site-changed",
  ],
  lounge: [
    "reservation.created",
    "reservation.changed",
    "reservation.seated",
    "reservation.cancelled",
    "reservation.no-show",
    "reservation.left",
    "settings.lounge-changed",
  ],
  inn: [
    "room-type.created",
    "room-type.changed",
    "room.created",
    "room.changed",
    "room.removed",
    "booking.created",
    "booking.changed",
    "booking.cancelled",
    "booking.no-show",
    "booking.checked-in",
    "booking.checked-out",
    "booking.departure-changed",
    "booking.moved",
    "settings.inn-changed",
  ],
  // Stock (EPIC-09/D18). The recipe and the automatic sold out stay in `menu`.
  stock: [
    "stock.item-created",
    "stock.item-changed",
    "stock.item-archived",
    "stock.item-restored",
    "stock.received",
    "stock.wasted",
    "stock.count-corrected",
  ],
  // Website requests (EPIC-08/D16).
  requests: ["booking-request.confirmed", "booking-request.declined"],
} as const satisfies Record<string, readonly AuditAction[]>;
export type AuditActionGroup = keyof typeof AUDIT_ACTION_GROUPS;
/** The groups in the viewer's chip order (EPIC-07/D13, D17). */
export const AUDIT_ACTION_GROUP_KEYS = Object.keys(AUDIT_ACTION_GROUPS) as AuditActionGroup[];

export const auditActionSchema = z.enum(AUDIT_ACTIONS).meta({ id: "AuditAction" });
export const auditEntityTypeSchema = z.enum(AUDIT_ENTITY_TYPES).meta({ id: "AuditEntityType" });
export const auditActionGroupSchema = z
  .enum(AUDIT_ACTION_GROUP_KEYS as [AuditActionGroup, ...AuditActionGroup[]])
  .meta({ id: "AuditActionGroup" });

/** Keys redacted from `before` and `after` on top of passwords, secrets and tokens (ARCH-009). */
export const AUDIT_REDACTED_KEYS = ["idNumber", "passportNumber", "documentNumber"] as const;
