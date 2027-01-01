import { QueryClient } from "@tanstack/react-query";
import { listNotificationsQueryKey, type Dashboard } from "@waldo/api-client";
import type { NotificationView } from "@waldo/contracts";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { refetchLive } from "@/shared/own-pace.client";
import { createDashboardApi, dashboardOf, ME } from "../testing/dashboard-api";
import { Overview } from "./overview.client";

const waits: NotificationView = {
  id: "notice-1",
  kind: "discount_needs_approval",
  title: "Table 4: 300.00 ETB discount waits for approval",
  body: "Hana Girma: Group booking",
  href: "/floor/bills/bill-4",
  createdAt: "2026-12-30T16:00:00.000Z",
};

interface Shown {
  notices?: NotificationView[];
  reviewsPayments?: boolean;
  approvesDiscounts?: boolean;
}

function show(
  change: Partial<Dashboard> = {},
  { notices = [], reviewsPayments = true, approvesDiscounts = true }: Shown = {},
) {
  const api = createDashboardApi(dashboardOf(change));
  server.use(...api.handlers);
  const queryClient = new QueryClient();
  // As the frame's inbox keeps it.
  queryClient.setQueryData(listNotificationsQueryKey(), { data: notices });
  renderWithProviders(
    <Overview
      staffId={ME}
      timeZone="Africa/Addis_Ababa"
      reviewsPayments={reviewsPayments}
      approvesDiscounts={approvesDiscounts}
    />,
    { queryClient },
  );
  return { ...api, queryClient, user: userEvent.setup() };
}

const part = (name: string) => screen.findByRole("region", { name });

describe("The figures", () => {
  it("shows the open day with its revenue, tips and expected cash", async () => {
    show();
    const day = await part("Business day");
    expect(day).toHaveTextContent("Wed 30 Dec Open Opened at 09:05");
    expect(day).toHaveTextContent(
      "Revenue 4,190.00 ETB Bar 240.00 ETB Kitchen 450.00 ETB Room nights 3,500.00 ETB",
    );
    expect(day).toHaveTextContent("Tips 50.00 ETB");
    expect(day).toHaveTextContent("Expected cash 2,740.00 ETB In the drawer now");
  });

  it("marks the last day closed, with its close time", async () => {
    const day = dashboardOf().day!;
    show({ day: { ...day, status: "closed", closedAt: "2026-12-30T21:40:00.000Z" } });
    expect(await part("Business day")).toHaveTextContent(
      "Wed 30 Dec Closed Closed at Thu 31 Dec, 00:40",
    );
    expect(screen.getByText("When the day was closed")).toBeVisible();
  });

  it("says so before the first day, and still counts the floor", async () => {
    show({ day: null });
    expect(await part("Business day")).toHaveTextContent("No business day yet");
    expect(screen.queryByText("In the drawer now")).not.toBeInTheDocument();
    expect(await part("Floor")).toHaveTextContent("Tables occupied 4 of 18");
  });

  it("has a card each for the bar, the kitchen, the inn, the floor and the lounge", async () => {
    show();
    expect(await part("Bar")).toHaveTextContent(
      /Revenue 240\.00 ETB.*Tickets waiting 2 late 5.*Ready for pickup 1/,
    );
    const kitchen = await part("Kitchen");
    expect(kitchen).toHaveTextContent(/Tickets waiting 3.*Ready for pickup 4/);
    expect(kitchen).not.toHaveTextContent("late");
    expect(await part("Inn")).toHaveTextContent(
      /Rooms occupied 7 of 12.*Out of order 1.*Arrivals 2.*Departures 1 overdue 3/,
    );
    expect(await part("Floor")).toHaveTextContent(
      /Open bills 6.*Open tabs 2.*Rounds awaiting the cashier 1.*Guest calls 3/,
    );
    expect(await part("Reservations today")).toHaveTextContent(
      /Booked 1 late 4.*Seated 2.*Completed 5/,
    );
  });

  it("leaves out the inn and the lounge while they are off, not the room nights", async () => {
    show({ inn: null, lounge: null });
    expect(await part("Business day")).toHaveTextContent("Room nights 3,500.00 ETB");
    expect(screen.queryByRole("region", { name: "Inn" })).not.toBeInTheDocument();
    expect(screen.queryByRole("region", { name: "Reservations today" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Rooms occupied|Arrivals|Departures/)).not.toBeInTheDocument();
  });

  it("lists what was received by method, with overpayments and room charges apart", async () => {
    const { money } = dashboardOf();
    show({
      money: {
        ...money,
        received: {
          ...money.received,
          overpayments: { amount: 30_000, tips: 2_000, count: 1 },
          chargedToRooms: { amount: 12_000, count: 2 },
        },
      },
    });
    const received = await part("Money received");
    const row = (name: string) => within(received).getByRole("row", { name: new RegExp(name) });
    expect(row("Cash")).toHaveTextContent(/2.*690\.00 ETB.*50\.00 ETB/);
    expect(row("CBE Birr")).toHaveTextContent(/0.*0\.00 ETB/);
    expect(row("Overpayments")).toHaveTextContent(/1.*300\.00 ETB.*20\.00 ETB/);
    expect(received).toHaveTextContent("2 bill payments charged to rooms, 120.00 ETB");
  });
});

describe("Needs you", () => {
  it("says when nothing waits", async () => {
    show();
    expect(await part("Needs you")).toHaveTextContent("Nothing needs you right now.");
  });

  it("leads to the bill of a discount that waits, and to the payment review", async () => {
    show({ needsYou: { approvals: 1, reviews: 1 } }, { notices: [waits] });
    const needsYou = within(await part("Needs you"));
    expect(needsYou.getByText("1 discount or free item to approve")).toBeVisible();
    expect(needsYou.getByRole("link", { name: waits.title })).toHaveAttribute("href", waits.href);
    expect(needsYou.getByRole("link", { name: "1 payment to review" })).toHaveAttribute(
      "href",
      "/admin/payments",
    );
    expect(needsYou.queryByText(/without a link/)).not.toBeInTheDocument();
  });

  it("still counts one whose notification was dismissed, and says why it has no link", async () => {
    show({ needsYou: { approvals: 2, reviews: 0 } }, { notices: [waits] });
    const needsYou = within(await part("Needs you"));
    expect(needsYou.getByText("2 discounts or free items to approve")).toBeVisible();
    expect(needsYou.getAllByRole("link")).toHaveLength(1);
    expect(needsYou.getByText(/^1 without a link/)).toBeVisible();
  });

  it("has no links for someone who only sees the dashboard", async () => {
    show(
      { needsYou: { approvals: 2, reviews: 3 } },
      { reviewsPayments: false, approvesDiscounts: false },
    );
    const needsYou = within(await part("Needs you"));
    expect(needsYou.getByText("3 payments to review")).toBeVisible();
    expect(needsYou.queryByRole("link")).not.toBeInTheDocument();
    expect(needsYou.queryByText(/without a link/)).not.toBeInTheDocument();
  });
});

describe("Reading it again", () => {
  it("follows a signal", async () => {
    const { world, queryClient } = show();
    await part("Bar");
    const { money } = dashboardOf();
    world.answer = dashboardOf({ money: { ...money, bar: 93_000 } });
    act(() => void refetchLive(queryClient));
    await waitFor(
      () => expect(screen.getByRole("region", { name: "Bar" })).toHaveTextContent("930.00 ETB"),
      { timeout: 4_000 },
    );
  });

  it("counts a round sent to the cashier, without a reload (Round sent)", async () => {
    const { world, queryClient } = show();
    expect(await part("Floor")).toHaveTextContent("Rounds awaiting the cashier 1");
    const { floor } = dashboardOf();
    world.answer = dashboardOf({ floor: { ...floor, roundsAwaiting: 2 } });
    act(() => void refetchLive(queryClient));
    await waitFor(
      () =>
        expect(screen.getByRole("region", { name: "Floor" })).toHaveTextContent(
          "Rounds awaiting the cashier 2",
        ),
      { timeout: 4_000 },
    );
  });

  it("keeps the figures when a later read fails, and says how old they are", async () => {
    const { world, queryClient } = show();
    await part("Bar");
    world.answer = "down";
    act(() => void refetchLive(queryClient));
    expect(await screen.findByRole("alert", {}, { timeout: 4_000 })).toHaveTextContent(
      "Couldn't load the figures. These are from 20:00.",
    );
    expect(screen.getByRole("region", { name: "Bar" })).toBeVisible();
  });

  it("takes the figures away once they are refused", async () => {
    const { world, queryClient } = show();
    await part("Bar");
    world.answer = null;
    act(() => void refetchLive(queryClient));
    expect(await screen.findByRole("alert", {}, { timeout: 4_000 })).toHaveTextContent(
      "You can't see these figures any more.",
    );
    expect(screen.queryByRole("region", { name: "Bar" })).not.toBeInTheDocument();
  });

  it("can be tried again when the first read fails", async () => {
    const { world, user } = show();
    world.answer = "down";
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    world.answer = dashboardOf();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await part("Bar")).toBeVisible();
  });
});
