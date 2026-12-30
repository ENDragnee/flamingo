import { describe, expect, it } from "vitest";
import { STAFF_SCREENS } from "@/shared/staff-navigation";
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

  it("holds every admin screen once, and of the others only those Oversight names", () => {
    const paths = pathsOf("admin", every);
    expect(paths.filter((path) => !path.startsWith("/admin/"))).toEqual([
      "/reservations",
      "/rooms",
      "/bookings",
      "/housekeeping",
    ]);
    expect(navigationFor("admin", every)[0]?.screens.map(({ path }) => path)).toEqual([
      "/reservations",
      "/rooms",
      "/bookings",
      "/housekeeping",
      "/admin/rooms",
    ]);
    expect(paths).toEqual(
      expect.arrayContaining(every.filter((path) => path.startsWith("/admin/"))),
    );
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("has the payment review under Money, and its settings under Business setup", () => {
    const areaOf = (path: string) =>
      navigationFor("admin", every).find(({ screens }) => screens.some((one) => one.path === path))
        ?.group;
    expect(areaOf("/admin/payments")).toBe("Money");
    expect(areaOf("/admin/payment-settings")).toBe("Business setup");
  });

  it("leaves out an admin screen whose permission is refused", () => {
    expect(pathsOf("admin", ["/admin/staff"])).not.toContain("/admin/menu");
  });

  it("has no Oversight while the lounge and the inn are off, and keeps it for one of them", () => {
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
