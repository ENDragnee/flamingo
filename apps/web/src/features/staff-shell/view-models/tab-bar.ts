import { isOptionalScreen, type StaffScreen } from "@/shared/staff-navigation";

/** The most screens the phone tab bar shows before the rest go under "More". */
export const TAB_BAR_LIMIT = 4;

/**
 * Splits a role's screens for the phone tab bar: up to `limit` tabs, and the
 * rest under a "More" menu. A role with `limit` screens or fewer gets no menu.
 * Optional later screens come last, so they never take a tab from a real one.
 */
export function splitTabBar<T extends Pick<StaffScreen, "path">>(
  screens: readonly T[],
  limit = TAB_BAR_LIMIT,
): { tabs: T[]; more: T[] } {
  const ordered = [
    ...screens.filter(({ path }) => !isOptionalScreen(path)),
    ...screens.filter(({ path }) => isOptionalScreen(path)),
  ];
  return { tabs: ordered.slice(0, limit), more: ordered.slice(limit) };
}
