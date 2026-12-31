import { PERMISSIONS, type StaffPermission } from "@waldo/capabilities";
import { describe, expect, it } from "vitest";
import {
  firstScreen,
  flagForScreen,
  navigationGroups,
  screenForPath,
  STAFF_SCREENS,
  titleForPath,
  toneForRole,
} from "./staff-navigation";

const every = STAFF_SCREENS.map((screen) => screen.path);

describe("STAFF_SCREENS", () => {
  it("draws exactly the screens that permissions open", () => {
    const opened = PERMISSIONS.flatMap((p: StaffPermission) => p.screens ?? []).map((s) => s.path);
    expect(new Set(opened)).toEqual(new Set(every));
    expect(new Set(every).size).toBe(every.length);
  });
});

describe("navigationGroups", () => {
  it("groups screens under their headings, in order, each heading once", () => {
    const groups = navigationGroups(every).map((g) => g.group);
    expect(groups[0]).toBe("Manage");
    expect(new Set(groups).size).toBe(groups.length);
  });

  it("holds only the screens given", () => {
    const screens = navigationGroups(["/station/kitchen"]).flatMap((g) => g.screens);
    expect(screens.map((s) => s.path)).toEqual(["/station/kitchen"]);
  });
});

describe("flagForScreen", () => {
  it("names the flag of the screen's module, and none for a required one", () => {
    expect(flagForScreen("/rooms")).toBe("inn");
    expect(flagForScreen("/housekeeping")).toBe("inn");
    expect(flagForScreen("/admin/rooms")).toBe("inn");
    expect(flagForScreen("/reservations")).toBe("lounge");
    expect(flagForScreen("/admin/today")).toBe("reporting");
    expect(flagForScreen("/admin/reports")).toBe("reporting");
    expect(flagForScreen("/requests")).toBe("requests");
    expect(flagForScreen("/stock")).toBe("stock");
    expect(flagForScreen("/admin/site")).toBeUndefined();
    expect(flagForScreen("/admin/audit")).toBeUndefined();
    expect(flagForScreen("/floor")).toBeUndefined();
    expect(flagForScreen("/nowhere")).toBeUndefined();
  });
});

describe("firstScreen", () => {
  it("is the first in sidebar order, or the home page", () => {
    expect(firstScreen(["/cashier", "/floor"])).toBe("/floor");
    expect(firstScreen(["/stock", "/station/bar"])).toBe("/station/bar");
    expect(firstScreen(["/stock", "/station/kitchen"])).toBe("/station/kitchen");
    expect(firstScreen([])).toBe("/");
  });
});

describe("toneForRole", () => {
  it("falls back to the first screen's colour for a role admin created", () => {
    expect(toneForRole("bartender", [])).toBe("bar");
    expect(toneForRole("host", ["/bookings"])).toBe("front-desk");
  });
});

describe("titleForPath", () => {
  it("calls a bill a bill, for waiters and bartenders alike", () => {
    expect(titleForPath("/floor/bills/42")?.label).toBe("Bill");
    expect(titleForPath("/floor")?.label).toBe("Floor");
    expect(titleForPath("/sign-in")).toBeUndefined();
  });

  it("calls a closed day a closed day, not the cashier's approvals", () => {
    expect(titleForPath("/cashier/days/42")?.label).toBe("Closed day");
    expect(titleForPath("/cashier")?.label).toBe("Approvals");
  });

  it("calls one booking a booking, and the lists Bookings", () => {
    expect(titleForPath("/bookings/42")?.label).toBe("Booking");
    expect(titleForPath("/bookings")?.label).toBe("Bookings");
  });

  it("calls the tables' codes QR codes, and the list Tables", () => {
    expect(titleForPath("/admin/tables/qr-codes")?.label).toBe("QR codes");
    expect(titleForPath("/admin/tables/qr-codes/42")?.label).toBe("QR codes");
    expect(titleForPath("/admin/tables")?.label).toBe("Tables");
  });

  it("tells the payment review from the payment settings", () => {
    expect(titleForPath("/admin/payments")?.label).toBe("Payment review");
    expect(titleForPath("/admin/payment-settings")?.label).toBe("Payment settings");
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
