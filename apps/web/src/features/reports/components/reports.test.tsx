import { QueryClient } from "@tanstack/react-query";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { delay, http, HttpResponse } from "msw";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { refetchLive } from "@/shared/own-pace.client";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import { createReportsApi, ME, OPEN_DAY, revenueOf } from "../testing/reports-api";
import { Reports } from "./reports.client";

/** 01:00 on 31 December in Addis Ababa. */
const NOW = new Date("2026-12-30T22:00:00.000Z");

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOW });
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function show(
  world: Parameters<typeof createReportsApi>[0] = {},
  first: Parameters<typeof server.use> = [],
) {
  const api = createReportsApi(world);
  server.use(...first, ...api.handlers);
  const queryClient = new QueryClient();
  renderWithProviders(<Reports staffId={ME} timeZone="Africa/Addis_Ababa" filtersStaff={false} />, {
    queryClient,
  });
  return { ...api, queryClient, user: userEvent.setup() };
}

const part = (name: string) => screen.findByRole("region", { name });
const button = (name: string) => screen.getByRole("button", { name });
const setDate = (label: "From" | "To", value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
const rowsOf = (table: HTMLElement) =>
  within(table)
    .getAllByRole("row")
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent));

const SLOW = "This report took too long. Choose a shorter range.";

describe("The dates", () => {
  it("starts on the last 7 days, and counts from the open day after midnight", async () => {
    const { reads, tipReads, user } = show();
    await part("Revenue");
    expect(reads).toEqual(["?from=2026-12-24&to=2026-12-30"]);
    expect(tipReads).toEqual(reads);
    expect(button("Last 7 days")).toHaveAttribute("aria-pressed", "true");
    await user.click(button("Today"));
    await waitFor(() => expect(reads.at(-1)).toBe("?from=2026-12-30&to=2026-12-30"));
    expect(screen.getByLabelText("From")).toHaveValue("2026-12-30");
  });

  it("counts from the venue's calendar date when no day is open", async () => {
    const { reads } = show({ day: null });
    await waitFor(() => expect(reads).toEqual(["?from=2026-12-25&to=2026-12-31"]));
  });

  it("asks nothing when the business day can't be read, until it is tried again", async () => {
    const { reads, user } = show({ day: "refused" });
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the business day");
    expect(reads).toEqual([]);
    server.use(http.get("*/api/v1/day", () => HttpResponse.json({ data: OPEN_DAY })));
    await user.click(button("Try again"));
    await waitFor(() => expect(reads).toEqual(["?from=2026-12-24&to=2026-12-30"]));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("takes dates typed by hand when the business day can't be read", async () => {
    const { reads } = show({ day: "refused" });
    await screen.findByRole("alert");
    setDate("From", "2026-12-01");
    setDate("To", "2026-12-15");
    expect(await part("Revenue")).toHaveTextContent("4,190.00 ETB");
    expect(reads).toEqual(["?from=2026-12-01&to=2026-12-15"]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends dates typed by hand once both are there, with no preset chosen", async () => {
    const { reads } = show();
    await part("Revenue");
    setDate("From", "");
    expect(screen.getByLabelText("From")).toHaveAccessibleDescription("Choose a date");
    expect(screen.getByText("Choose both dates to see the report.")).toBeVisible();
    setDate("From", "2026-12-01");
    await waitFor(() => expect(reads.at(-1)).toBe("?from=2026-12-01&to=2026-12-30"));
    expect(reads).toHaveLength(2);
    expect(button("Last 7 days")).toHaveAttribute("aria-pressed", "false");
  });

  it.each(["Choose at most 366 days", "The end date is before the start date"])(
    "puts a refused range at its date: %s",
    async (words) => {
      const no = () => refuseFields(422, "validation", "Some fields are not valid", { to: words });
      show({}, [http.get("*/api/v1/reports/revenue", no), http.get("*/api/v1/reports/tips", no)]);
      await waitFor(() => expect(screen.getByLabelText("To")).toHaveAccessibleDescription(words));
      expect(screen.getByLabelText("From")).toBeValid();
      expect(screen.getAllByText(words)).toHaveLength(1);
      expect(screen.getByRole("alert")).toHaveTextContent("Change the date marked above");
      expect(screen.queryByRole("region")).not.toBeInTheDocument();
    },
  );
});

describe("The figures", () => {
  it("shows bar and kitchen apart, room nights, and the change on the period before", async () => {
    show();
    const revenue = await part("Revenue");
    expect(revenue).toHaveTextContent("28 Dec 2026 to 29 Dec 2026");
    expect(revenue).toHaveTextContent(
      "Revenue 4,190.00 ETB Up 5% on the 2 days before (4,000.00 ETB)",
    );
    expect(revenue).toHaveTextContent(
      "Food and drink 690.00 ETB Bar 240.00 ETB · Kitchen 450.00 ETB",
    );
    expect(revenue).toHaveTextContent(
      "Room nights 3,500.00 ETB 1 night sold, 3,500.00 ETB on average",
    );
    expect(revenue).not.toHaveTextContent("change until");
  });

  it("breaks it down by day, section, staff member, method, item and tips", async () => {
    show();
    expect(rowsOf(await screen.findByRole("table", { name: "Revenue per day" }))).toEqual([
      ["Mon 28 Dec", "240.00 ETB", "0.00 ETB", "0.00 ETB", "240.00 ETB"],
      ["Tue 29 Dec", "0.00 ETB", "450.00 ETB", "3,500.00 ETB", "3,950.00 ETB"],
    ]);
    const table = (name: string) => rowsOf(screen.getByRole("table", { name }));
    expect(table("Food and drink by section")).toEqual([
      ["Lounge", "400.00 ETB"],
      ["Terrace (removed)", "200.00 ETB"],
      ["Tabs", "90.00 ETB"],
    ]);
    expect(table("Food and drink by staff member")).toEqual([
      ["Hana Girma Waiter", "500.00 ETB"],
      ["Abel Bekele Bartender, deactivated", "190.00 ETB"],
    ]);
    expect(table("Best sellers")).toEqual([["Tibs", "3", "450.00 ETB"]]);
    const received = await part("Money received");
    expect(received).toHaveTextContent("Cash2500.00 ETB50.00 ETB");
    expect(received).toHaveTextContent("Overpayments110.00 ETB0.00 ETB");
    expect(received).toHaveTextContent(
      "1 bill payment charged to rooms, 190.00 ETB: revenue, but not money received;",
    );
    expect(await part("Tips")).toHaveTextContent("60.00 ETB in all");
    expect(table("Tips by staff member")).toEqual([
      ["Hana Girma Waiter", "60.00 ETB", "50.00 ETB", "2"],
      ["Abel Bekele Bartender, deactivated", "0.00 ETB", "0.00 ETB", "1"],
    ]);
  });

  it("shows under a business chip only what is that business's, and says what is not", async () => {
    const { reads, user } = show();
    await part("Revenue");
    await user.click(button("Bar"));
    const revenue = await part("Revenue");
    expect(revenue).toHaveTextContent("Bar 240.00 ETB");
    for (const text of ["4,190.00", "450.00", "3,500.00", "before"]) {
      expect(revenue).not.toHaveTextContent(text);
    }
    expect(revenue).toHaveTextContent("The file has every business.");
    expect(rowsOf(screen.getByRole("table", { name: "Revenue per day" }))[0]).toEqual([
      "Mon 28 Dec",
      "240.00 ETB",
    ]);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    expect(screen.getByText(/are not split by business/)).toBeVisible();
    await user.click(button("Inn"));
    expect(await part("Revenue")).toHaveTextContent("Room nights 3,500.00 ETB 1 night sold");
    // The browser filters the answer it has.
    expect(reads).toHaveLength(1);
  });

  it("draws bars for 366 days, and none for one", async () => {
    const byDay = Array.from({ length: 366 }, (_, at) => ({
      date: new Date(Date.UTC(2026, 0, 1 + at)).toISOString().slice(0, 10),
      bar: 100,
      kitchen: 0,
      rooms: 0,
    }));
    const { user } = show({ revenue: revenueOf({ byDay }) });
    const days = await part("Revenue per day");
    await user.click(button("Bar"));
    expect(days.querySelectorAll("svg")).toHaveLength(1);
    expect(days.querySelectorAll("rect.fill-role-admin")).toHaveLength(366);
    expect(within(days).getAllByRole("row")).toHaveLength(367);
    document.body.innerHTML = "";

    show({ revenue: revenueOf({ byDay: byDay.slice(0, 1) }) });
    expect((await part("Revenue per day")).querySelector("svg")).toBeNull();
  });
});

describe("Reading the report", () => {
  it("says today's figures change, and reads both reports again only when asked", async () => {
    const { reads, tipReads, queryClient, user } = show({
      revenue: revenueOf({ includesOpenDay: true }),
    });
    expect(await screen.findByText("Today's figures change until the day is closed")).toBeVisible();
    // A signal does not have it read: the reports are not live.
    await act(() => refetchLive(queryClient));
    expect(reads).toHaveLength(1);
    await user.click(await screen.findByRole("button", { name: "Refresh" }));
    await waitFor(() => expect([reads.length, tipReads.length]).toEqual([2, 2]));
  });

  it("says it is loading", async () => {
    show({}, [http.get("*/api/v1/reports/revenue", () => delay("infinite"))]);
    expect(await screen.findByText(/^Loading the report/)).toBeVisible();
  });

  it("says when it took too long, and sends it again only when asked", async () => {
    let asked = 0;
    const { reads, user } = show({}, [
      http.get("*/api/v1/reports/revenue", () => {
        asked += 1;
        return asked === 1 ? refuse(503, "unavailable", SLOW) : undefined;
      }),
    ]);
    expect(await screen.findByRole("alert")).toHaveTextContent(SLOW);
    // Longer than the query library's first retry.
    await new Promise((resolve) => setTimeout(resolve, 1_300));
    expect(asked).toBe(1);
    await user.click(button("Try again"));
    expect(await part("Revenue")).toHaveTextContent("4,190.00 ETB");
    expect(reads).toHaveLength(1);
  });

  it("takes the figures away once they may not be seen", async () => {
    const { user } = show({ revenue: revenueOf({ includesOpenDay: true }) });
    const refresh = await screen.findByRole("button", { name: "Refresh" });
    server.use(
      http.get("*/api/v1/reports/revenue", () => refuse(403, "forbidden", "Reports are off")),
    );
    await user.click(refresh);
    expect(await screen.findByRole("alert")).toHaveTextContent("You can't see the reports");
    expect(screen.queryByText("4,190.00 ETB")).not.toBeInTheDocument();
  });
});

describe("Download CSV", () => {
  const names: string[] = [];
  beforeEach(() => {
    names.length = 0;
    // jsdom has neither.
    URL.createObjectURL = () => "blob:1";
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
  });

  it("saves each report under the server's name, for the dates on screen", async () => {
    const { exports, user } = show();
    await user.click(await screen.findByRole("button", { name: "Download CSV of revenue" }));
    expect(await screen.findByText(/^Downloaded flamingo-revenue-/)).toBeVisible();
    await user.click(await screen.findByRole("button", { name: "Download CSV of tips" }));
    expect(await screen.findByText(/^Downloaded flamingo-tips-/)).toBeVisible();
    expect(exports).toEqual([
      "revenue?from=2026-12-28&to=2026-12-29",
      "tips?from=2026-12-24&to=2026-12-30",
    ]);
    expect(names).toEqual([
      "flamingo-revenue-2026-12-28-to-2026-12-29.csv",
      "flamingo-tips-2026-12-28-to-2026-12-29.csv",
    ]);
  });

  it("says a refusal on the screen until the dates change", async () => {
    const { user } = show({}, [
      http.get("*/api/v1/reports/tips/export", () => refuse(503, "unavailable", SLOW)),
    ]);
    await user.click(await screen.findByRole("button", { name: "Download CSV of tips" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(`Nothing was downloaded. ${SLOW}`);
    expect(names).toEqual([]);
    await user.click(button("Today"));
    await waitFor(() => expect(screen.queryByRole("alert")).not.toBeInTheDocument());
  });
});
