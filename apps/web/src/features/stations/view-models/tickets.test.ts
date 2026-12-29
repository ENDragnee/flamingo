import { expect, it } from "vitest";
import { queuedTicket } from "../testing/stations-api";
import { canServe, isLate, itemsText } from "./tickets";

const approvedAt = "2026-12-29T18:00:00.000Z";

it.each([
  [14 * 60, false],
  [15 * 60, false],
  [15 * 60 + 1, true],
  [16 * 60, true],
])("after %i seconds of 15 minutes, late is %s", (seconds, late) => {
  expect(isLate({ approvedAt }, Date.parse(approvedAt) + seconds * 1000, 15)).toBe(late);
});

it("lets only a tab's owner serve, and only at the bar", () => {
  const tab = { id: "bill-2", label: "Yonas", kind: "tab" } as const;
  const own = queuedTicket("bar", 7, approvedAt, { bill: tab });
  expect(canServe(own, own.owner.id)).toBe(true);
  expect(canServe(own, "bartender-2")).toBe(false);
  expect(canServe(queuedTicket("kitchen", 7, approvedAt, { bill: tab }), own.owner.id)).toBe(false);
  // The same owner, on a table's bill.
  expect(canServe(queuedTicket("bar", 7, approvedAt), own.owner.id)).toBe(false);
});

it("puts a ticket's items on one line", () => {
  const items = [
    { itemName: "Tibs", serveName: "Regular", quantity: 2, note: "No chilli" },
    { itemName: "Kitfo", serveName: "Half", quantity: 1, note: null },
  ];
  expect(itemsText({ items })).toBe("2× Tibs · 1× Kitfo, Half");
});
