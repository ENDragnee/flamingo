import type { Grant } from "@waldo/authz";
import type { PermissionKey } from "./permissions";

/** The role that holds every permission. It is never edited or deleted. */
export const ADMIN_ROLE = "admin";

export interface SystemRole {
  name: string;
  /** `"*"` for admin: every permission, those added later included, so no rows are stored for it. */
  grants: readonly (Grant & { permission: PermissionKey })[] | "*";
}

/**
 * The 7 roles every installation starts with (EPIC-01, "System roles").
 * Migrations seed them into `Role` and `RolePermission`; from then on the
 * database decides what each holds, and admin may edit all but `admin`.
 */
export const SYSTEM_ROLES = {
  admin: { name: "Admin", grants: "*" },
  waiter: {
    name: "Waiter",
    grants: [
      { permission: "service.bill.open" },
      { permission: "service.bill.open-tab" },
      { permission: "service.round.send" },
      { permission: "service.ticket.serve" },
      { permission: "service.call.attend" },
      { permission: "billing.payment.take" },
      { permission: "billing.adjustment.apply" },
      { permission: "menu.item.view" },
      { permission: "lounge.reservation.view" },
      { permission: "lounge.reservation.book" },
      { permission: "lounge.reservation.seat" },
      { permission: "inn.folio.charge" },
    ],
  },
  cashier: {
    name: "Cashier",
    grants: [
      { permission: "service.round.approve" },
      { permission: "settings.day.open" },
      { permission: "settings.day.close" },
      { permission: "billing.payment.take-any" },
      { permission: "billing.adjustment.apply" },
      { permission: "menu.item.view" },
      { permission: "menu.item.mark-sold-out", scope: "bar" },
      { permission: "menu.item.mark-sold-out", scope: "kitchen" },
      { permission: "inn.folio.charge" },
    ],
  },
  kitchen: {
    name: "Kitchen",
    grants: [
      { permission: "service.ticket.advance", scope: "kitchen" },
      { permission: "menu.item.view" },
      { permission: "menu.item.mark-sold-out", scope: "kitchen" },
      { permission: "stock.item.view", scope: "kitchen" },
      { permission: "stock.waste.record", scope: "kitchen" },
    ],
  },
  bartender: {
    name: "Bartender",
    grants: [
      { permission: "service.ticket.advance", scope: "bar" },
      { permission: "service.bill.open-tab" },
      { permission: "service.round.send" },
      { permission: "service.ticket.serve" },
      { permission: "billing.payment.take" },
      { permission: "billing.adjustment.apply" },
      { permission: "menu.item.view" },
      { permission: "menu.item.mark-sold-out", scope: "bar" },
      { permission: "inn.folio.charge" },
      { permission: "stock.item.view", scope: "bar" },
      { permission: "stock.waste.record", scope: "bar" },
    ],
  },
  front_desk: {
    name: "Front desk",
    grants: [
      { permission: "inn.room.view" },
      { permission: "inn.booking.manage" },
      { permission: "inn.room.out-of-order" },
      { permission: "inn.folio.manage" },
      { permission: "lounge.reservation.view" },
      { permission: "lounge.reservation.book" },
      { permission: "lounge.reservation.seat" },
      { permission: "lounge.reservation.contact" },
      { permission: "requests.request.view" },
      { permission: "requests.request.handle" },
    ],
  },
  housekeeping: {
    name: "Housekeeping",
    grants: [{ permission: "inn.room.clean" }, { permission: "inn.room.out-of-order" }],
  },
} as const satisfies Record<string, SystemRole>;

export type SystemRoleKey = keyof typeof SYSTEM_ROLES;
export const SYSTEM_ROLE_KEYS = Object.keys(SYSTEM_ROLES) as SystemRoleKey[];
