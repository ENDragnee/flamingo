import { MODULES, permissionForScreen } from "@waldo/capabilities";

/**
 * How each staff screen is drawn in the navigation, as in the v4 prototype's
 * sidebar (DEC-0031). Paths are the routes ARCH-007 and the epics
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

/** The icons the sidebar draws, from the prototype. */
export type ScreenIcon =
  | "overview"
  | "reports"
  | "floor"
  | "cashier"
  | "bar"
  | "kitchen"
  | "rooms"
  | "bookings"
  | "reservations"
  | "requests"
  | "housekeeping"
  | "staff"
  | "roles"
  | "audit"
  | "flags"
  | "menu"
  | "stock"
  | "tables"
  | "payments"
  | "payment-settings"
  | "site"
  | "room-setup"
  | "roster"
  | "tasks"
  | "expenses"
  | "maintenance"
  | "targets"
  | "my-day";

export interface StaffScreen {
  path: string;
  /** The sidebar label and the screen's title. */
  label: string;
  /** One line under the title. */
  description: string;
  /** The part of the venue it belongs to. Admin's sidebar has its own areas (`navigationFor`). */
  group: string;
  tone: ScreenTone;
  icon: ScreenIcon;
}

/** Every staff screen, in sidebar order. The first one a person has is where they land. */
export const STAFF_SCREENS = [
  {
    path: "/admin/today",
    label: "Overview",
    description: "Bar, kitchen and inn at a glance, and what needs you",
    group: "Manage",
    tone: "admin",
    icon: "overview",
  },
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
    label: "Activity log",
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
    path: "/admin/rooms",
    label: "Rooms and rates",
    description: "Room types and their rates, rooms, and the check-in and check-out times",
    group: "Manage",
    tone: "stock",
    icon: "room-setup",
  },
  {
    path: "/admin/payments",
    label: "Payment review",
    description: "Check payments entered by hand and overpayments",
    group: "Manage",
    tone: "cashier",
    icon: "payments",
  },
  {
    path: "/admin/reports",
    label: "Reports",
    description: "Revenue, tips and exceptions over any dates",
    group: "Manage",
    tone: "cashier",
    icon: "reports",
  },
  {
    path: "/admin/payment-settings",
    label: "Payment settings",
    description: "The discount limit, and who charges each method",
    group: "Manage",
    tone: "stock",
    icon: "payment-settings",
  },
  {
    path: "/admin/site",
    label: "Guest page",
    description: "The website's headline, address, hours and phone, and its limit on requests",
    group: "Manage",
    tone: "stock",
    icon: "site",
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
    path: "/stock",
    label: "Stock",
    description: "What the bar and kitchen have on hand, and what runs low",
    group: "Bar and kitchen",
    tone: "stock",
    icon: "stock",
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
    path: "/reservations",
    label: "Reservations",
    description: "Lounge, VIP and table reservations",
    group: "Lounge",
    tone: "front-desk",
    icon: "reservations",
  },
  {
    path: "/requests",
    label: "Requests",
    description: "Room and table requests from the website",
    group: "Website",
    tone: "front-desk",
    icon: "requests",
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

/**
 * The v4 prototype's screens that no epic plans: an optional later addition
 * (DEC-0031). No permission opens them, so `getStaff()` does not list them;
 * `optionalScreensFor` says who has them in the navigation.
 */
export const OPTIONAL_SCREENS = [
  {
    path: "/admin/roster",
    label: "Shift roster",
    description: "Who works when, and who is here now",
    group: "People",
    tone: "waiter",
    icon: "roster",
  },
  {
    path: "/admin/tasks",
    label: "Tasks and notices",
    description: "Give work and share news with staff",
    group: "People",
    tone: "waiter",
    icon: "tasks",
  },
  {
    path: "/admin/expenses",
    label: "Expenses",
    description: "What the inn, restaurant and bar each spend",
    group: "Money",
    tone: "cashier",
    icon: "expenses",
  },
  {
    path: "/admin/maintenance",
    label: "Maintenance",
    description: "Faults, technicians and repair costs",
    group: "Business setup",
    tone: "stock",
    icon: "maintenance",
  },
  {
    path: "/admin/targets",
    label: "Targets",
    description: "Daily sales goals for the inn, restaurant and bar",
    group: "Business setup",
    tone: "stock",
    icon: "targets",
  },
  {
    path: "/my-day",
    label: "My day",
    description: "Your shift and tasks",
    group: "My day",
    tone: "admin",
    icon: "my-day",
  },
] as const satisfies readonly StaffScreen[];

export type OptionalScreenPath = (typeof OPTIONAL_SCREENS)[number]["path"];

/** The optional screens a role has: admin the managerial ones, everyone else "My day". */
export function optionalScreensFor(role: string): StaffScreen[] {
  return OPTIONAL_SCREENS.filter(
    (screen) => screen.path.startsWith("/admin/") === (role === "admin"),
  );
}

/** Whether a screen is one of the optional later ones. */
export function isOptionalScreen(path: string): boolean {
  return OPTIONAL_SCREENS.some((screen) => screen.path === path);
}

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
  for (const screen of [...STAFF_SCREENS, ...OPTIONAL_SCREENS]) {
    const matches = pathname === screen.path || pathname.startsWith(`${screen.path}/`);
    if (matches && screen.path.length > (closest?.path.length ?? -1)) closest = screen;
  }
  return closest;
}

/** The bill's screen, which waiters open from the floor and bartenders from the bar queue. */
const BILL = { label: "Bill", description: "Order for the guest and follow each round" };

/** A closed day's record, which the cashier's screen leads to once the day is closed. */
const CLOSED_DAY = { label: "Closed day", description: "What the day took, and its cash count" };

/** One booking, which the room board, the Bookings lists and notifications lead to. */
const BOOKING = { label: "Booking", description: "The guest, the room and the dates" };

/** The tables' QR codes, all of them or one, which the Tables screen leads to. */
const QR_CODES = { label: "QR codes", description: "Print them for the tables" };

/** The pages below a screen that have a title of their own. */
const DETAIL_TITLES = [
  ["/floor/bills/", BILL],
  ["/cashier/days/", CLOSED_DAY],
  ["/bookings/", BOOKING],
  ["/admin/tables/qr-codes", QR_CODES],
] as const;

/** The top bar's title: the page's own if it has one, or else its screen's. */
export const titleForPath = (
  pathname: string,
): Pick<StaffScreen, "label" | "description"> | undefined =>
  DETAIL_TITLES.find(([path]) => pathname.startsWith(path))?.[1] ?? screenForPath(pathname);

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
