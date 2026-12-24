import { describe, expect, it } from "vitest";
import { STAFF_SCREENS } from "@/shared/staff-navigation";
import { navigationFor } from "./navigation";

const every = STAFF_SCREENS.map((screen) => screen.path);
const pathsOf = (role: string, paths: readonly string[]) =>
  navigationFor(role, paths).flatMap(({ screens }) => screens.map((screen) => screen.path));

describe("navigationFor admin", () => {
  it("has v4's areas, in order", () => {
    expect(navigationFor("admin", every).map(({ group }) => group)).toEqual([
      "People",
      "Money",
      "Business setup",
    ]);
  });

  it("holds every admin screen once and none that other roles work on", () => {
    const paths = pathsOf("admin", every);
    expect(paths.filter((path) => !path.startsWith("/admin/"))).toEqual([]);
    expect(paths).toEqual(
      expect.arrayContaining(every.filter((path) => path.startsWith("/admin/"))),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("leaves out an admin screen whose permission is refused", () => {
    expect(pathsOf("admin", ["/admin/staff"])).not.toContain("/admin/menu");
  });
});

describe("navigationFor other roles", () => {
  it("lists their own screens, then My day in their colour", () => {
    const groups = navigationFor("kitchen", ["/station/kitchen"]);
    expect(pathsOf("kitchen", ["/station/kitchen"])).toEqual(["/station/kitchen", "/my-day"]);
    expect(groups.at(-1)?.screens[0]?.tone).toBe("kitchen");
  });

  it("gives a role admin created its admin screens, but not the optional ones", () => {
    expect(pathsOf("manager", ["/admin/menu", "/floor"])).toEqual([
      "/admin/menu",
      "/floor",
      "/my-day",
    ]);
  });
});
