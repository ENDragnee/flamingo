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
  // Stock
  "stock.wasted",
  // Settings
  "feature-flag.changed",
  "day.opened",
  "day.closed",
  "settings.payments-changed",
  "settings.lounge-changed",
  "settings.inn-changed",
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
  /** A refused request: the entity is the resource kind the caller asked for. */
  "request",
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPES)[number];

export const auditActionSchema = z.enum(AUDIT_ACTIONS).meta({ id: "AuditAction" });
export const auditEntityTypeSchema = z.enum(AUDIT_ENTITY_TYPES).meta({ id: "AuditEntityType" });

/** Keys redacted from `before` and `after` on top of passwords, secrets and tokens (ARCH-009). */
export const AUDIT_REDACTED_KEYS = ["idNumber", "passportNumber", "documentNumber"] as const;
