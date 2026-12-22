import { MODULES, permissionForScreen } from "@waldo/capabilities";

/**
 * How each staff screen is drawn in the navigation, grouped as in the v3
 * prototype's sidebar (DEC-0029). Paths are the routes ARCH-007 and the epics
 * name. Who sees a screen is not decided here: a permission in
 * `@waldo/capabilities` names the screens it opens, and `getStaff()` lists
 * the ones the signed-in person has.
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
  | "roles"
  | "audit"
  | "flags"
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
}

/** Every staff screen, in sidebar order. The first one a person has is where they land. */
export const STAFF_SCREENS = [
  {
    path: "/admin/staff",
    label: "Staff",
    description: "Accounts and access",
    group: "Manage",
    tone: "admin",
    icon: "staff",
  },
  {
    path: "/admin/roles",
    label: "Roles",
    description: "What each role may do",
    group: "Manage",
    tone: "admin",
    icon: "roles",
  },
  {
    path: "/admin/audit",
    label: "Audit log",
    description: "Who changed what, and every refused request",
    group: "Manage",
    tone: "admin",
    icon: "audit",
  },
  {
    path: "/admin/flags",
    label: "Features",
    description: "Switch modules and features on and off, for everyone or some",
    group: "Manage",
    tone: "admin",
    icon: "flags",
  },
  {
    path: "/admin/menu",
    label: "Menu",
    description: "Categories, items, serves and prices",
    group: "Manage",
    tone: "stock",
    icon: "menu",
  },
  {
    path: "/admin/tables",
    label: "Tables",
    description: "Sections, tables and who serves them",
    group: "Manage",
    tone: "stock",
    icon: "tables",
  },
  {
    path: "/floor",
    label: "Floor",
    description: "Your tables, open tabs and guest calls",
    group: "Waiter",
    tone: "waiter",
    icon: "floor",
  },
  {
    path: "/cashier",
    label: "Approvals",
    description: "Approve or reject each round before it reaches the bar or kitchen",
    group: "Cashier",
    tone: "cashier",
    icon: "cashier",
  },
  {
    path: "/station/bar",
    label: "Bar queue",
    description: "Drink tickets to prepare and hand over",
    group: "Bar and kitchen",
    tone: "bar",
    icon: "bar",
  },
  {
    path: "/station/kitchen",
    label: "Kitchen queue",
    description: "Food tickets to cook and hand over",
    group: "Bar and kitchen",
    tone: "kitchen",
    icon: "kitchen",
  },
  {
    path: "/rooms",
    label: "Room board",
    description: "Book, check in and check out",
    group: "Front desk",
    tone: "front-desk",
    icon: "rooms",
  },
  {
    path: "/bookings",
    label: "Bookings",
    description: "Reservations, in-house guests and history",
    group: "Front desk",
    tone: "front-desk",
    icon: "bookings",
  },
  {
    path: "/housekeeping",
    label: "Room status",
    description: "Clean rooms, inspect them and report issues",
    group: "Housekeeping",
    tone: "housekeeping",
    icon: "housekeeping",
  },
] as const satisfies readonly StaffScreen[];

export type StaffScreenPath = (typeof STAFF_SCREENS)[number]["path"];

/** The screens at `paths`, in sidebar order. */
export function screensAt(paths: readonly string[]): StaffScreen[] {
  return STAFF_SCREENS.filter((screen) => paths.includes(screen.path));
}

/** The screens at `paths`, under their sidebar headings, in order. */
export function navigationGroups(
  paths: readonly string[],
): { group: string; screens: StaffScreen[] }[] {
  const groups: { group: string; screens: StaffScreen[] }[] = [];
  for (const screen of screensAt(paths)) {
    const last = groups.at(-1);
    if (last?.group === screen.group) last.screens.push(screen);
    else groups.push({ group: screen.group, screens: [screen] });
  }
  return groups;
}

/** Where someone with these screens lands: the first, or the home page when they have none. */
export function firstScreen(paths: readonly string[]): string {
  return screensAt(paths)[0]?.path ?? "/";
}

/**
 * The feature flag that switches the screen at `path` off, if any: the flag
 * of the module its permission belongs to (`inn.room.view` → `inn`).
 */
export function flagForScreen(path: string): string | undefined {
  const key = permissionForScreen(path)?.permission.split(".")[0];
  if (!key || !Object.hasOwn(MODULES, key)) return undefined;
  const definition = MODULES[key as keyof typeof MODULES];
  return "flag" in definition ? definition.flag : undefined;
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

const SYSTEM_ROLE_TONES: Readonly<Record<string, ScreenTone>> = {
  admin: "admin",
  waiter: "waiter",
  cashier: "cashier",
  kitchen: "kitchen",
  bartender: "bar",
  front_desk: "front-desk",
  housekeeping: "housekeeping",
};

/** The colour of a role's avatar: its own, or its first screen's for a role admin created. */
export function toneForRole(role: string, paths: readonly string[]): ScreenTone {
  return SYSTEM_ROLE_TONES[role] ?? screensAt(paths)[0]?.tone ?? "admin";
}
