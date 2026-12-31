import { describe, expect, it } from "vitest";
import { firstScreen, STAFF_SCREENS } from "@/shared/staff-navigation";
import { navigationFor } from "./navigation";

const every = STAFF_SCREENS.map((screen) => screen.path);
const pathsOf = (role: string, paths: readonly string[]) =>
  navigationFor(role, paths).flatMap(({ screens }) => screens.map((screen) => screen.path));

describe("navigationFor admin", () => {
  it("has v4's areas, in order", () => {
    expect(navigationFor("admin", every).map(({ group }) => group)).toEqual([
      "Oversight",
      "People",
      "Money",
      "Business setup",
    ]);
  });

  it("holds every admin screen once, and of the others only those its areas name", () => {
    const paths = pathsOf("admin", every);
    expect(paths.filter((path) => !path.startsWith("/admin/"))).toEqual([
      "/reservations",
      "/rooms",
      "/bookings",
      "/requests",
      "/housekeeping",
      "/stock",
    ]);
    expect(navigationFor("admin", every)[0]?.screens.map(({ path }) => path)).toEqual([
      "/admin/today",
      "/reservations",
      "/rooms",
      "/bookings",
      "/requests",
      "/housekeeping",
      "/admin/rooms",
    ]);
    expect(paths).toEqual(
      expect.arrayContaining(every.filter((path) => path.startsWith("/admin/"))),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("lands on the Overview, which is also the first in the sidebar", () => {
    expect(firstScreen(every)).toBe("/admin/today");
    expect(pathsOf("admin", every)[0]).toBe("/admin/today");
  });

  it("has neither Overview nor Reports while reports are off, and keeps the activity log", () => {
    const off = every.filter((path) => !["/admin/today", "/admin/reports"].includes(path));
    const paths = pathsOf("admin", off);
    expect(paths).not.toContain("/admin/today");
    expect(paths).not.toContain("/admin/reports");
    expect(paths).toContain("/admin/audit");
    expect(firstScreen(off)).toBe("/admin/staff");
  });

  it("has the payment review and reports under Money, and payment settings, the guest page and stock under Business setup", () => {
    const areaOf = (path: string) =>
      navigationFor("admin", every).find(({ screens }) => screens.some((one) => one.path === path))
        ?.group;
    expect(areaOf("/admin/payments")).toBe("Money");
    expect(areaOf("/admin/reports")).toBe("Money");
    expect(areaOf("/admin/payment-settings")).toBe("Business setup");
    expect(areaOf("/admin/site")).toBe("Business setup");
    expect(areaOf("/stock")).toBe("Business setup");
  });

  it("leaves out an admin screen whose permission is refused", () => {
    expect(pathsOf("admin", ["/admin/staff"])).not.toContain("/admin/menu");
  });

  it("has no Oversight while reports, the lounge and the inn are off, and keeps it for one of them", () => {
    const groups = (paths: readonly string[]) =>
      navigationFor("admin", paths).map(({ group }) => group);
    expect(groups(["/admin/staff"])).not.toContain("Oversight");
    expect(groups(["/admin/staff", "/reservations"])).toContain("Oversight");
    expect(groups(["/admin/staff", "/rooms", "/admin/rooms"])).toContain("Oversight");
  });
});

describe("navigationFor other roles", () => {
  it("gives waiters and front desk Reservations after the screens they work on", () => {
    expect(pathsOf("waiter", ["/reservations", "/floor"])).toEqual([
      "/floor",
      "/reservations",
      "/my-day",
    ]);
    expect(pathsOf("front_desk", ["/reservations", "/rooms", "/bookings"])).toEqual([
      "/rooms",
      "/bookings",
      "/reservations",
      "/my-day",
    ]);
  });

  it("gives front desk Requests last, so they land where they did, with the inn or the lounge off too", () => {
    const paths = ["/requests", "/reservations", "/rooms", "/bookings"];
    expect(pathsOf("front_desk", paths)).toEqual([
      "/rooms",
      "/bookings",
      "/reservations",
      "/requests",
      "/my-day",
    ]);
    expect(firstScreen(paths)).toBe("/rooms");
    expect(firstScreen(["/requests", "/reservations"])).toBe("/reservations");
  });

  it("gives the bartender and the kitchen Stock after their own queue", () => {
    expect(pathsOf("bartender", ["/stock", "/station/bar"])).toEqual([
      "/station/bar",
      "/stock",
      "/my-day",
    ]);
    expect(pathsOf("kitchen", ["/stock", "/station/kitchen"])).toEqual([
      "/station/kitchen",
      "/stock",
      "/my-day",
    ]);
  });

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
