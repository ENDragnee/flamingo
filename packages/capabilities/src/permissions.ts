import type { PermissionDefinition } from "@waldo/authz";
import type { ModuleKey } from "./modules";

/** A staff screen a permission opens; `scope` when only that scope opens it. */
export interface PermissionScreen {
  path: string;
  scope?: string;
}

export interface StaffPermission extends PermissionDefinition {
  key: `${ModuleKey}.${string}.${string}`;
  screens?: readonly PermissionScreen[];
}

/**
 * Every operation staff can perform, declared once, keyed
 * `module.resource.action`. The API refuses an operation the caller's role
 * does not hold and the web app hides its screen; both read this list.
 *
 * Add a permission in the change that first checks it, with a migration that
 * grants it to the system roles in `SYSTEM_ROLES`.
 */
export const PERMISSIONS = [
  {
    key: "staff.account.manage",
    name: "Add, edit and deactivate staff",
    screens: [{ path: "/admin/staff" }],
  },
  {
    key: "staff.role.manage",
    name: "Create and edit roles",
    screens: [{ path: "/admin/roles" }],
  },
  { key: "staff.audit.view", name: "View the audit log", screens: [{ path: "/admin/audit" }] },
  // Held by everyone through the `own-password` rule, not through a role.
  { key: "staff.own-password.change", name: "Change your own password" },
  {
    key: "settings.feature-flag.manage",
    name: "Switch modules and features on and off",
    screens: [{ path: "/admin/flags" }],
  },
  { key: "settings.day.open", name: "Open the business day with its float" },
  {
    key: "menu.item.manage",
    name: "Edit the menu and its prices",
    screens: [{ path: "/admin/menu" }],
  },
  {
    key: "menu.item.mark-sold-out",
    name: "Mark menu items sold out and available again",
    scopes: ["bar", "kitchen"],
  },
  // The orderable menu, for the screens that take orders or prepare them.
  { key: "menu.item.view", name: "See the menu" },
  {
    key: "venue.table.manage",
    name: "Edit sections and tables",
    screens: [{ path: "/admin/tables" }],
  },
  { key: "venue.table.assign", name: "Assign waiters to tables" },
  // Table service (EPIC-03/D1). Only a bill's owner changes its rounds and
  // marks them served; the use cases check that on top of these.
  { key: "service.bill.open", name: "Open a bill on a table", screens: [{ path: "/floor" }] },
  { key: "service.bill.open-tab", name: "Open a named tab and move it to a table" },
  { key: "service.round.send", name: "Add items to a round and send it to the cashier" },
  {
    key: "service.round.approve",
    name: "Approve or reject rounds",
    screens: [{ path: "/cashier" }],
  },
  {
    key: "service.ticket.advance",
    name: "Move station tickets",
    scopes: ["bar", "kitchen"],
    screens: [
      { path: "/station/bar", scope: "bar" },
      { path: "/station/kitchen", scope: "kitchen" },
    ],
  },
  { key: "service.ticket.serve", name: "Mark tickets served" },
  { key: "service.call.attend", name: "Attend guest calls" },
  // Bill payment (EPIC-04/D1). `take` covers parts, payments and charges on a
  // bill the actor owns; `take-any` on any bill. Discounts and comps follow
  // the same row rule, and above the limit wait for `approve`.
  { key: "billing.payment.take", name: "Take payment on your own bills" },
  { key: "billing.payment.take-any", name: "Take payment on any bill" },
  { key: "billing.adjustment.apply", name: "Apply discounts and comps" },
  { key: "billing.adjustment.approve", name: "Approve discounts and comps above the limit" },
  { key: "billing.bill.void", name: "Void an open bill with no payments" },
  // Their screens (EPIC-04/D15) are added with the screens themselves.
  { key: "billing.payment.review", name: "Review manual payments and overpayments" },
  { key: "settings.day.close", name: "Close the business day and read closed days" },
  {
    key: "settings.payments.manage",
    name: "Set the discount limit and the payment provider of each method",
  },
  // Lounge reservations (EPIC-05/D12), behind the `lounge` flag. `contact`
  // adds the guest's phone to the lists; the screens (`/reservations`) are
  // added with the screens themselves (FEATURE-0505).
  { key: "lounge.reservation.view", name: "See reservations" },
  { key: "lounge.reservation.book", name: "Book, change, cancel and mark reservations no-show" },
  { key: "lounge.reservation.seat", name: "Seat reservations" },
  { key: "lounge.reservation.contact", name: "See a reservation guest's phone" },
  { key: "lounge.settings.manage", name: "Set the default reservation length" },
  // Inn stays (EPIC-06/D22), behind the `inn` flag. `booking.manage` is the
  // one that shows the guest's phone and ID. `/admin/rooms` is declared on
  // `room.manage` with the screen itself (FEATURE-0602).
  { key: "inn.room.view", name: "See the room board", screens: [{ path: "/rooms" }] },
  { key: "inn.booking.manage", name: "Manage bookings", screens: [{ path: "/bookings" }] },
  {
    key: "inn.room.clean",
    name: "Update a room's cleaning status",
    screens: [{ path: "/housekeeping" }],
  },
  { key: "inn.room.out-of-order", name: "Mark rooms out of order and fixed" },
  { key: "inn.folio.manage", name: "See guest folios, take folio payments and correct lines" },
  { key: "inn.folio.charge", name: "Charge a bill to a guest's room" },
  { key: "inn.room.manage", name: "Edit room types, rates and rooms" },
  { key: "inn.settings.manage", name: "Set the check-in and check-out times" },
  // Reports (EPIC-07/D2), behind the `reporting` flag. No system role but
  // admin holds them (through `*`), so they need no grant. Their screens
  // (`/admin/today`, `/admin/reports`) are declared with the screens
  // themselves (FEATURE-0701 task 1.6). The audit log stays on
  // `staff.audit.view`, which the flag does not switch off.
  { key: "reporting.dashboard.view", name: "See the dashboard" },
  {
    key: "reporting.report.view",
    name: "See and export the revenue, tips and exceptions reports",
  },
  // Website requests (EPIC-08/D8), behind the `requests` flag. Confirming
  // also needs `inn.booking.manage` or `lounge.reservation.book`. The
  // screens (`/requests`, `/admin/site`) are declared with the screens
  // themselves (FEATURE-0801 task 1.7). Replacing a table's QR code stays on
  // `venue.table.manage`.
  { key: "requests.request.view", name: "See the website's booking requests" },
  {
    key: "requests.request.handle",
    name: "Confirm and decline the website's booking requests",
  },
  // Admin only, through `*`: the public site's facts and the per-phone limit (D17).
  { key: "settings.site.manage", name: "Edit the public site's details" },
  // Stock (EPIC-09/D10), behind the `stock` flag. The two scoped ones go to
  // the station that uses the stock; the use case checks the item's own
  // station. The rest are admin's only, through `*`. The screen (`/stock`,
  // in each scope) is declared with the screen itself (FEATURE-0901 task 1.8).
  {
    key: "stock.item.view",
    name: "See a station's stock and its history",
    scopes: ["bar", "kitchen"],
  },
  { key: "stock.waste.record", name: "Log waste of a station's stock", scopes: ["bar", "kitchen"] },
  { key: "stock.delivery.receive", name: "Record stock deliveries" },
  { key: "stock.count.record", name: "Record stock counts" },
  { key: "stock.item.manage", name: "Add, edit, archive and restore stock items" },
  { key: "stock.recipe.manage", name: "Set the stock each serve uses" },
] as const satisfies readonly StaffPermission[];

export type PermissionKey = (typeof PERMISSIONS)[number]["key"];
