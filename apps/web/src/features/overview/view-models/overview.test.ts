import { describe, expect, it } from "vitest";
import { dashboardOf } from "../testing/dashboard-api";
import { dayText, revenueParts } from "./overview";

const ZONE = "Africa/Addis_Ababa";

describe("dayText", () => {
  const open = dashboardOf().day!;

  it("says when the open day was opened, on the venue's clock", () => {
    expect(dayText(open, ZONE)).toEqual({
      title: "Wed 30 Dec",
      status: "open",
      detail: "Opened at 09:05",
    });
  });

  it("says when the last day was closed, with the date once it is past midnight", () => {
    const closed = { ...open, status: "closed" as const };
    expect(dayText({ ...closed, closedAt: "2026-12-30T20:40:00.000Z" }, ZONE).detail).toBe(
      "Closed at 23:40",
    );
    // 00:40 there, while it is still 30 December in UTC.
    expect(dayText({ ...closed, closedAt: "2026-12-30T21:40:00.000Z" }, ZONE).detail).toBe(
      "Closed at Thu 31 Dec, 00:40",
    );
  });

  it("has no status before the first day", () => {
    expect(dayText(null, ZONE)).toMatchObject({ title: "No business day yet", status: null });
  });
});

describe("revenueParts", () => {
  const labels = (dashboard: ReturnType<typeof dashboardOf>) =>
    revenueParts(dashboard).map(({ label }) => label);

  it("adds up to the revenue", () => {
    const dashboard = dashboardOf();
    const sum = revenueParts(dashboard).reduce((total, { amount }) => total + amount, 0);
    expect(sum).toBe(dashboard.money.revenue);
  });

  it("keeps the room nights while the inn is off, as long as there are any", () => {
    const { money } = dashboardOf();
    expect(labels(dashboardOf({ inn: null }))).toEqual(["Bar", "Kitchen", "Room nights"]);
    expect(labels(dashboardOf({ inn: null, money: { ...money, rooms: 0 } }))).toEqual([
      "Bar",
      "Kitchen",
    ]);
  });
});
