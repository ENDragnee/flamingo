import { staffRoleSchema, type StaffRole } from "@waldo/contracts";

/**
 * The staff navigation: which screens each role sees, in order, grouped as in
 * the v3 prototype's sidebar (DEC-0029). Paths are the routes ARCH-007 and the
 * epics name.
 *
 * STAND-IN: EPIC-01/D4 draws the navigation from the permission map in
 * `@waldo/capabilities`. Until FEATURE-0103 task 3.4 fills that map in, this
 * table says who sees what. It only decides navigation; every screen checks
 * the session and permission on the server (EPIC-01/D3). When 3.4 lands,
 * `screensForRole` filters `STAFF_SCREENS` by permission instead of `roles`.
 */

/** The colour family a screen is drawn in (`--role-*` in `@waldo/ui`). */
export type ScreenTone =
  | "waiter"
  | "cashier"
  | "bar"
  | "kitchen"
  | "front-desk"
  | "housekeeping"
  | "stock"
  | "admin";

/** The icons the sidebar draws, from the v3 prototype. */
export type ScreenIcon =
  | "floor"
  | "cashier"
  | "bar"
  | "kitchen"
  | "rooms"
  | "bookings"
  | "housekeeping"
  | "staff"
  | "audit"
  | "menu"
  | "tables";

export interface StaffScreen {
  path: string;
  /** The sidebar label and the screen's title. */
  label: string;
  /** One line under the title. */
  description: string;
  /** The sidebar heading admin sees it under; other roles see no headings. */
  group: string;
  tone: ScreenTone;
  icon: ScreenIcon;
  /** Roles that see it besides admin, who sees every screen. */
  roles: readonly StaffRole[];
}

/** Every staff screen, in sidebar order. A role's first screen is where it lands. */
export const STAFF_SCREENS = [
  {
    path: "/admin/staff",
    label: "Staff",
    description: "Accounts and access",
    group: "Manage",
    tone: "admin",
    icon: "staff",
    roles: [],
  },
  {
    path: "/admin/audit",
    label: "Audit log",
    description: "Who changed what, and every refused request",
    group: "Manage",
    tone: "admin",
    icon: "audit",
    roles: [],
  },
  {
    path: "/admin/menu",
    label: "Menu",
    description: "Categories, items, serves and prices",
    group: "Manage",
    tone: "stock",
    icon: "menu",
    roles: [],
  },
  {
    path: "/admin/tables",
    label: "Tables",
    description: "Sections, tables and who serves them",
    group: "Manage",
    tone: "stock",
    icon: "tables",
    roles: [],
  },
  {
    path: "/floor",
    label: "Floor",
    description: "Your tables, open tabs and guest calls",
    group: "Waiter",
    tone: "waiter",
    icon: "floor",
    roles: ["waiter"],
  },
  {
    path: "/cashier",
    label: "Approvals",
    description: "Approve or reject each round before it reaches the bar or kitchen",
    group: "Cashier",
    tone: "cashier",
    icon: "cashier",
    roles: ["cashier"],
  },
  {
    path: "/station/bar",
    label: "Bar queue",
    description: "Drink tickets to prepare and hand over",
    group: "Bar and kitchen",
    tone: "bar",
    icon: "bar",
    roles: ["bartender"],
  },
  {
    path: "/station/kitchen",
    label: "Kitchen queue",
    description: "Food tickets to cook and hand over",
    group: "Bar and kitchen",
    tone: "kitchen",
    icon: "kitchen",
    roles: ["kitchen"],
  },
  {
    path: "/rooms",
    label: "Room board",
    description: "Book, check in and check out",
    group: "Front desk",
    tone: "front-desk",
    icon: "rooms",
    roles: ["front_desk"],
  },
  {
    path: "/bookings",
    label: "Bookings",
    description: "Reservations, in-house guests and history",
    group: "Front desk",
    tone: "front-desk",
    icon: "bookings",
    roles: ["front_desk"],
  },
  {
    path: "/housekeeping",
    label: "Room status",
    description: "Clean rooms, inspect them and report issues",
    group: "Housekeeping",
    tone: "housekeeping",
    icon: "housekeeping",
    roles: ["housekeeping"],
  },
] as const satisfies readonly StaffScreen[];

export type StaffScreenPath = (typeof STAFF_SCREENS)[number]["path"];

/** The screens a role sees, in sidebar order. Admin sees them all. */
export function screensForRole(role: StaffRole): StaffScreen[] {
  return STAFF_SCREENS.filter(
    (screen) => role === "admin" || (screen.roles as readonly StaffRole[]).includes(role),
  );
}

/** The screens a role sees, under their sidebar headings, in order. */
export function navigationGroups(role: StaffRole): { group: string; screens: StaffScreen[] }[] {
  const groups: { group: string; screens: StaffScreen[] }[] = [];
  for (const screen of screensForRole(role)) {
    const last = groups.at(-1);
    if (last?.group === screen.group) last.screens.push(screen);
    else groups.push({ group: screen.group, screens: [screen] });
  }
  return groups;
}

/** Where a role lands after sign-in: its first screen, or `/` for an unknown role. */
export function firstScreenFor(role: string | null | undefined): string {
  const parsed = staffRoleSchema.safeParse(role);
  if (!parsed.success) return "/";
  return screensForRole(parsed.data)[0]?.path ?? "/";
}

/** The screen a path belongs to: itself or the closest screen above it (`/floor/bills/1` → `/floor`). */
export function screenForPath(pathname: string): StaffScreen | undefined {
  let closest: StaffScreen | undefined;
  for (const screen of STAFF_SCREENS) {
    const matches = pathname === screen.path || pathname.startsWith(`${screen.path}/`);
    if (matches && screen.path.length > (closest?.path.length ?? -1)) closest = screen;
  }
  return closest;
}

/** How each role is named to staff, as in the v3 prototype. */
export const ROLE_LABELS: Record<StaffRole, string> = {
  admin: "Admin",
  waiter: "Waiter",
  cashier: "Cashier",
  kitchen: "Kitchen",
  bartender: "Bartender",
  front_desk: "Front desk",
  housekeeping: "Housekeeping",
};

/** Each role's own colour, for its avatar. */
export const ROLE_TONES: Record<StaffRole, ScreenTone> = {
  admin: "admin",
  waiter: "waiter",
  cashier: "cashier",
  kitchen: "kitchen",
  bartender: "bar",
  front_desk: "front-desk",
  housekeeping: "housekeeping",
};
