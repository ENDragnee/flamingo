import { STAFF_ROLES } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import {
  firstScreenFor,
  navigationGroups,
  screenForPath,
  screensForRole,
  STAFF_SCREENS,
} from "./staff-navigation";

const paths = (role: Parameters<typeof screensForRole>[0]) =>
  screensForRole(role).map((s) => s.path);

describe("screensForRole", () => {
  it("shows kitchen staff only the kitchen queue", () => {
    expect(paths("kitchen")).toEqual(["/station/kitchen"]);
  });

  it("shows admin every screen", () => {
    expect(paths("admin")).toEqual(STAFF_SCREENS.map((s) => s.path));
  });

  it("keeps admin screens away from every other role", () => {
    for (const role of STAFF_ROLES.filter((r) => r !== "admin")) {
      expect(paths(role).some((p) => p.startsWith("/admin"))).toBe(false);
    }
  });

  it("gives every role at least one screen", () => {
    for (const role of STAFF_ROLES) expect(paths(role).length).toBeGreaterThan(0);
  });
});

describe("navigationGroups", () => {
  it("groups admin's screens under their headings, in order, each heading once", () => {
    const groups = navigationGroups("admin").map((g) => g.group);
    expect(groups[0]).toBe("Manage");
    expect(new Set(groups).size).toBe(groups.length);
  });
});

describe("firstScreenFor", () => {
  it("lands each role on its first screen", () => {
    expect(firstScreenFor("admin")).toBe("/admin/staff");
    expect(firstScreenFor("bartender")).toBe("/station/bar");
    expect(firstScreenFor("housekeeping")).toBe("/housekeeping");
  });

  it("lands an unknown or missing role on the home page", () => {
    expect(firstScreenFor("astronaut")).toBe("/");
    expect(firstScreenFor(null)).toBe("/");
  });
});

describe("screenForPath", () => {
  it("finds the screen a deeper path belongs to", () => {
    expect(screenForPath("/floor/bills/42")?.path).toBe("/floor");
    expect(screenForPath("/admin/staff")?.label).toBe("Staff");
  });

  it("does not match a path that only starts with the same letters", () => {
    expect(screenForPath("/floorplan")).toBeUndefined();
    expect(screenForPath("/sign-in")).toBeUndefined();
  });
});
