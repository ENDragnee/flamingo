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
 * screen yet is left out. `/admin/roles` arrives with FEATURE-0109.
 */
const ADMIN_AREAS: readonly { group: string; paths: readonly string[] }[] = [
  {
    group: "People",
    paths: ["/admin/roster", "/admin/tasks", "/admin/staff", "/admin/roles", "/admin/tables"],
  },
  { group: "Money", paths: ["/admin/expenses"] },
  {
    group: "Business setup",
    paths: ["/admin/menu", "/admin/maintenance", "/admin/targets", "/admin/audit"],
  },
];

/**
 * A role's sidebar, from the screens its permissions open (`paths`) and the
 * optional later ones. Admin oversees and sets things up, so its sidebar
 * holds only the `/admin` screens; other roles have their own, then "My day".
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

  const screens = [...screensAt(paths), ...optional].filter(({ path }) =>
    path.startsWith("/admin/"),
  );
  const areas = ADMIN_AREAS.map((area) => ({
    group: area.group,
    screens: area.paths.flatMap((path) => screens.filter((screen) => screen.path === path)),
  }));
  // A screen added without choosing its area must still be reachable.
  const placed = new Set(ADMIN_AREAS.flatMap((area) => area.paths));
  areas.at(-1)?.screens.push(...screens.filter(({ path }) => !placed.has(path)));
  return areas.filter((area) => area.screens.length > 0);
}
