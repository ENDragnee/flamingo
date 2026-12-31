import {
  navigationGroups,
  optionalScreensFor,
  screensAt,
  toneForRole,
  type StaffScreen,
} from "@/shared/staff-navigation";

export interface NavigationGroup {
  group: string;
  screens: StaffScreen[];
}

/**
 * Admin's sidebar areas, from the v4 prototype (DEC-0031). An area with no
 * screen yet is left out. Oversight holds the Overview, where admin lands,
 * and what admin watches over in the screens other roles work on, the inn's among them, and the inn's rooms and
 * rates (EPIC-06/D22). The others hold `/admin` screens, and Business setup
 * the stock (EPIC-09/D22).
 */
const ADMIN_AREAS: readonly { group: string; paths: readonly string[] }[] = [
  {
    group: "Oversight",
    paths: [
      "/admin/today",
      "/reservations",
      "/rooms",
      "/bookings",
      "/requests",
      "/housekeeping",
      "/admin/rooms",
    ],
  },
  {
    group: "People",
    paths: ["/admin/roster", "/admin/tasks", "/admin/staff", "/admin/roles", "/admin/tables"],
  },
  { group: "Money", paths: ["/admin/payments", "/admin/expenses", "/admin/reports"] },
  {
    group: "Business setup",
    paths: [
      "/admin/menu",
      "/stock",
      "/admin/payment-settings",
      "/admin/site",
      "/admin/maintenance",
      "/admin/targets",
      "/admin/audit",
    ],
  },
];

/**
 * A role's sidebar, from the screens its permissions open (`paths`) and the
 * optional later ones. Admin oversees and sets things up, so its sidebar
 * holds the `/admin` screens and those its areas name; other roles have their
 * own, then "My day".
 */
export function navigationFor(role: string, paths: readonly string[]): NavigationGroup[] {
  const optional = optionalScreensFor(role);
  if (role !== "admin") {
    const tone = toneForRole(role, paths);
    return [
      ...navigationGroups(paths),
      { group: "My day", screens: optional.map((screen) => ({ ...screen, tone })) },
    ];
  }

  const placed = new Set(ADMIN_AREAS.flatMap((area) => area.paths));
  const screens = [...screensAt(paths), ...optional].filter(
    ({ path }) => path.startsWith("/admin/") || placed.has(path),
  );
  const areas = ADMIN_AREAS.map((area) => ({
    group: area.group,
    screens: area.paths.flatMap((path) => screens.filter((screen) => screen.path === path)),
  }));
  // A screen added without choosing its area must still be reachable.
  areas.at(-1)?.screens.push(...screens.filter(({ path }) => !placed.has(path)));
  return areas.filter((area) => area.screens.length > 0);
}
