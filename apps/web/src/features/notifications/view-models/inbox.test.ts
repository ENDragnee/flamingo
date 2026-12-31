import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { STAFF_SCREENS } from "@/shared/staff-navigation";
import { notice } from "../testing/inbox-api";
import { DETAIL_PAGES, destination, rowsOf, type Opens } from "./inbox";

const waiter: Opens = { screens: ["/floor"], opensTabs: true };
const bartender: Opens = { screens: ["/station/bar", "/stock"], opensTabs: true };
const cashier: Opens = { screens: ["/cashier"], opensTabs: false };
const frontDesk: Opens = { screens: ["/rooms", "/bookings", "/requests"], opensTabs: false };
const admin: Opens = { screens: STAFF_SCREENS.map((screen) => screen.path), opensTabs: true };

describe("destination", () => {
  it.each([
    ["a waiter's bill", "/floor/bills/b1", waiter, "/floor/bills/b1"],
    ["a bartender's bill, without the floor", "/floor/bills/b1", bartender, "/floor/bills/b1"],
    ["the bill of a discount for admin", "/floor/bills/b1", admin, "/floor/bills/b1"],
    ["a guest call", "/floor", waiter, "/floor"],
    ["an overpaid bill for a cashier, who may not open it", "/floor/bills/b1", cashier, null],
    ["a closed day", "/cashier/days/d1", cashier, "/cashier/days/d1"],
    ["a closed day for someone without the cashier's screen", "/cashier/days/d1", waiter, null],
    ["a booking", "/bookings/k1", frontDesk, "/bookings/k1"],
    ["a booking for admin", "/bookings/k1", admin, "/bookings/k1"],
    ["a page not built under a screen they have: that screen", "/rooms/r1", frontDesk, "/rooms"],
    ["a booking for someone without its screen", "/bookings/k1", cashier, null],
    ["a request: the list of requests", "/requests/r1", frontDesk, "/requests"],
    ["a request for admin", "/requests/r1", admin, "/requests"],
    ["a request for someone without its screen", "/requests/r1", waiter, null],
    ["a stock item running low", "/stock?item=s1", bartender, "/stock?item=s1"],
    ["a stock item for admin", "/stock?item=s1", admin, "/stock?item=s1"],
    ["a stock item for someone without the screen", "/stock?item=s1", waiter, null],
    ["a table's code", "/admin/tables/qr-codes/t1", admin, "/admin/tables/qr-codes/t1"],
    ["a table's code for someone who may not see it", "/admin/tables/qr-codes/t1", waiter, null],
    ["no link", null, admin, null],
    ["an address outside the app", "https://example.com/floor", admin, null],
    ["another host's path", "//example.com/floor", admin, null],
  ])("leads to %s", (_, href, person, expected) => {
    expect(destination(href, person)).toBe(expected);
  });

  it("knows every page with an id that is built", () => {
    const root = path.resolve(import.meta.dirname, "../../../app/(staff)");
    const pages = readdirSync(root, { recursive: true, encoding: "utf8" })
      .filter((file) => file.endsWith("page.tsx") && file.includes("["))
      .map((file) => `/${path.dirname(file).split(path.sep).join("/")}`)
      // The two stations are screens of their own.
      .filter((route) => route !== "/station/[station]");
    const unknown = pages.filter(
      (route) => !DETAIL_PAGES.some(({ path: page }) => page.test(route.replace(/\[.+?\]/g, "1"))),
    );
    expect(pages).toContain("/floor/bills/[id]");
    expect(unknown).toEqual([]);
  });
});

describe("rowsOf", () => {
  it("keeps a dismissed notification in the place it had", () => {
    const [a, b, c] = ["18:02", "18:01", "18:00"].map((time) =>
      notice(time, `2026-12-30T${time}:00.000Z`),
    ) as [ReturnType<typeof notice>, ReturnType<typeof notice>, ReturnType<typeof notice>];
    expect(rowsOf([a, c], [{ notification: b, done: true }])).toEqual([a, b, c]);
    // Still in the inbox while the server is asked.
    expect(rowsOf([a, b, c], [{ notification: b, done: false }])).toEqual([a, b, c]);
  });
});
