import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, within } from "@testing-library/react";
import { http } from "msw";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { CurrentStaff } from "@/server/staff";
import { refuse } from "@/shared/testing/refusals";
import { createAuditApi, entryOf, ME } from "../testing/audit-api";
import { LatestActivity } from "./latest-activity";

const getStaff = vi.fn<() => Promise<Partial<CurrentStaff> | null>>();
vi.mock("@/server/staff", () => ({ getStaff: () => getStaff() }));
vi.mock("@/env", () => ({ env: { VENUE_TIME_ZONE: "Africa/Addis_Ababa" } }));

beforeEach(() => {
  // 01:00 on 31 December in Addis Ababa.
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-30T22:00:00.000Z") });
  getStaff.mockResolvedValue({ id: ME, screens: ["/admin/today", "/admin/audit"] });
});
afterEach(() => vi.useRealTimers());

async function show(world: Parameters<typeof createAuditApi>[0] = {}) {
  const api = createAuditApi(world);
  server.use(...api.handlers);
  const { container } = renderWithProviders(<>{await LatestActivity()}</>);
  return { ...api, container };
}

it("shows the latest 8 entries in words, yesterday's with their date", async () => {
  const today = entryOf("20", { at: "2026-12-30T21:30:00.000Z", action: "day.closed" });
  const older = Array.from({ length: 11 }, (_, i) => entryOf(String(i)));
  const { reads } = await show({ entries: [today, ...older] });
  const rows = within(await screen.findByRole("list", { name: "Latest activity" })).getAllByRole(
    "listitem",
  );
  expect(rows).toHaveLength(8);
  expect(rows[0]).toHaveTextContent("00:30 Meron Tadesse Business day closed");
  expect(rows[1]).toHaveTextContent("20:0030 Dec 2026 Meron Tadesse Bill voided");
  // Not today only, which the API would read by itself.
  expect(reads).toEqual(["?from=2026-12-01"]);
  expect(screen.getByRole("link", { name: "Open the activity log" })).toHaveAttribute(
    "href",
    "/admin/audit",
  );
});

it("says when there is none", async () => {
  await show();
  expect(await screen.findByText("No activity in the last 30 days.")).toBeVisible();
});

it("says so when it cannot be read", async () => {
  const api = createAuditApi();
  server.use(
    http.get("*/api/v1/audit", () => refuse(500, "internal", "Something broke")),
    ...api.handlers,
  );
  renderWithProviders(<>{await LatestActivity()}</>);
  expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the latest activity.");
});

it("asks for nothing without staff.audit.view", async () => {
  getStaff.mockResolvedValue({ id: ME, screens: ["/admin/today"] });
  const { reads, container } = await show({ entries: [entryOf("1")] });
  expect(container).toBeEmptyDOMElement();
  expect(reads).toEqual([]);
});
