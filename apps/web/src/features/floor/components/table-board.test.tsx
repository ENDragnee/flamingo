import type { TableStatus } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { makeTestQueryClient, renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import { ABEL, boardTable, bookingAt, createFloorHandlers, ME } from "../testing/floor-api";
import { TableBoard } from "./table-board.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockReset());

const boardFor = (showsReservations: boolean) => (
  <TableBoard staffId={ME.id} showsReservations={showsReservations} timeZone="Africa/Addis_Ababa" />
);

function show(
  floor: Parameters<typeof createFloorHandlers>[0],
  { showsReservations = true, queryClient = makeTestQueryClient() } = {},
) {
  const api = createFloorHandlers(floor);
  server.use(...api.handlers);
  const view = renderWithProviders(boardFor(showsReservations), { queryClient });
  return { ...api, ...view, user: userEvent.setup() };
}

const bill = (status: TableStatus, total = 0) => ({ id: "bill-1", owner: ME, total, status });
const tile = (name: RegExp) => screen.findByRole("button", { name });

describe("TableBoard", () => {
  it.each<[TableStatus, string]>([
    ["ready_to_serve", "Ready to serve"],
    ["sent_back", "Sent back"],
    ["awaiting_cashier", "Awaiting cashier"],
    ["preparing", "Preparing"],
    ["not_sent", "Not sent"],
    ["seated", "Seated"],
  ])("shows %s as %j, with the bill's total and the waiter", async (status, text) => {
    show({ tables: [boardTable("V1", { waiter: ME, bill: bill(status, 69_000) })] });
    const table = await tile(/^V1/);
    expect(within(table).getByText(text)).toBeVisible();
    expect(table).toHaveTextContent("Occupied 690.00 ETB");
    expect(table).toHaveTextContent("Your table");
    expect(within(table).queryByText("Free")).not.toBeInTheDocument();
  });

  it("lists the tables by section, in the server's order", async () => {
    show({
      sections: [
        { id: "s-2", name: "Terrace", tables: [boardTable("T2"), boardTable("T10")] },
        { id: "s-1", name: "Lounge", tables: [boardTable("L1")] },
      ],
    });
    const terrace = await screen.findByRole("region", { name: "Terrace" });
    expect(
      within(terrace)
        .getAllByRole("button")
        .map((one) => one.textContent),
    ).toEqual(["T2FreeUnassigned", "T10FreeUnassigned"]);
    expect(screen.getAllByRole("heading", { level: 3 }).map((one) => one.textContent)).toEqual([
      "Terrace",
      "Lounge",
    ]);
  });

  it("shows another waiter's table as locked, and opens nothing", async () => {
    const { user, received } = show({
      tables: [boardTable("V1", { waiter: ABEL, bill: bill("preparing") })],
    });
    const locked = await screen.findByText("Locked");
    expect(screen.getByRole("listitem")).toHaveTextContent("Abel Tesfaye");
    expect(screen.getByRole("listitem")).toHaveTextContent("Preparing");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    await user.click(locked);
    expect(received).toEqual([]);
  });

  it("marks a table with an open guest call, beside its status", async () => {
    const call = { id: "call-1", createdAt: new Date().toISOString() };
    show({ tables: [boardTable("V1", { call, bill: bill("seated") }), boardTable("V2")] });
    const calling = await tile(/^V1/);
    expect(within(calling).getByText("Calling")).toBeVisible();
    expect(within(calling).getByText("Seated")).toBeVisible();
    expect(within(await tile(/^V2/)).queryByText("Calling")).not.toBeInTheDocument();
  });

  it("opens a table's bill once on a quick double tap, and goes to it", async () => {
    const { received } = show({ tables: [boardTable("V1"), boardTable("V2")] });
    const table = await tile(/^V1/);
    const other = await tile(/^V2/);
    // Before React draws anything in between.
    table.click();
    table.click();
    other.click();
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-V1"));
    expect(received).toEqual(["POST /bills table-V1"]);
    expect(push).toHaveBeenCalledTimes(1);
  });

  it("says when the day is not open, and lets them try again", async () => {
    const { user, received } = show({ tables: [boardTable("V1")], dayOpen: false });
    await user.click(await tile(/^V1/));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The day has not been opened yet. Ask the cashier.",
    );
    expect(push).not.toHaveBeenCalled();
    await user.click(await tile(/^V1/));
    await waitFor(() => expect(received).toHaveLength(2));
  });

  it("locks a table that was assigned to someone else meanwhile", async () => {
    const { user, elsewhere } = show({ tables: [boardTable("V1")] });
    const table = await tile(/^V1/);
    elsewhere.change("V1", { waiter: ABEL });
    await user.click(table);
    expect(await screen.findByText("This table is assigned to another waiter")).toBeVisible();
    expect(await screen.findByText("Locked")).toBeVisible();
    expect(push).not.toHaveBeenCalled();
  });

  it("says so when the tables cannot be read", async () => {
    createFloorHandlers();
    server.use(http.get("*/api/v1/floor", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(boardFor(false));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the tables");
  });
});

describe("TableBoard's reservations", () => {
  const SEVEN = "2026-12-30T16:00:00.000Z";
  const section = (count: number) => ({
    sectionId: "section-1",
    count,
    firstStartsAt: SEVEN,
  });
  const upcomingFails = (answer: () => Response) =>
    server.use(http.get("*/api/v1/reservations/upcoming", answer));

  it("shows a booked table's time on the venue's clock, its guest and its party", async () => {
    show({
      tables: [boardTable("L2"), boardTable("L3")],
      upcoming: { tables: [bookingAt("L2", "Saba", { partySize: 6 })] },
    });
    expect(await screen.findByText("Reserved 20:00")).toBeVisible();
    const table = await tile(/^L2/);
    expect(table).toHaveTextContent("L2FreeReserved 20:00Saba, 6 guestsUnassigned");
    expect(table).not.toHaveTextContent("late");
    expect(await tile(/^L3/)).toHaveTextContent("L3FreeUnassigned");
  });

  it("shows it on an occupied table, and on one locked to another waiter", async () => {
    show({
      tables: [
        boardTable("L1", { waiter: ME, bill: bill("preparing") }),
        boardTable("L2", { waiter: ABEL }),
      ],
      upcoming: { tables: [bookingAt("L1", "Saba"), bookingAt("L2", "Rahel")] },
    });
    expect(await screen.findAllByText("Reserved 20:00")).toHaveLength(2);
    const [mine, locked] = screen.getAllByRole("listitem");
    expect(mine).toHaveTextContent("Preparing");
    expect(mine).toHaveTextContent("Saba, 4 guests");
    expect(locked).toHaveTextContent("Locked");
    expect(locked).toHaveTextContent("Rahel, 4 guests");
    expect(within(locked!).queryByRole("button")).not.toBeInTheDocument();
  });

  it("marks only the guest who is over 30 minutes late", async () => {
    show({
      tables: [boardTable("L1"), boardTable("L2")],
      upcoming: { tables: [bookingAt("L1", "Saba", { late: true }), bookingAt("L2", "Rahel")] },
    });
    expect(await screen.findByText("Over 30 min late")).toBeVisible();
    expect(await tile(/^L1/)).toHaveTextContent("Over 30 min late");
    expect(await tile(/^L2/)).not.toHaveTextContent("late");
  });

  it.each([
    [1, "1 booking at 19:00"],
    [2, "2 bookings at 19:00"],
  ])("counts %i for any table of a section in its header alone", async (count, text) => {
    show({
      sections: [
        { id: "section-1", name: "Lounge", tables: [boardTable("L1")] },
        { id: "section-2", name: "VIP", tables: [boardTable("V1")] },
      ],
      upcoming: { sections: [section(count)] },
    });
    expect(await screen.findByText(text)).toBeVisible();
    expect(screen.getByRole("region", { name: "Lounge" })).toHaveTextContent(text);
    expect(screen.getByRole("region", { name: "VIP" })).not.toHaveTextContent("booking");
  });

  it("follows the frame's refetch, with no read of its own", async () => {
    const { queryClient, elsewhere, upcomingReads } = show({
      tables: [boardTable("L1"), boardTable("L2")],
      upcoming: { tables: [bookingAt("L1", "Saba")] },
    });
    expect(await screen.findByText("Saba, 4 guests")).toBeVisible();
    elsewhere.book({ tables: [bookingAt("L2", "Rahel")] });
    expect(upcomingReads.count).toBe(1);
    // What the staff frame's listener does on a signal (ARCH-007 §7).
    await queryClient.invalidateQueries();
    expect(await screen.findByText("Rahel, 4 guests")).toBeVisible();
    expect(screen.queryByText("Saba, 4 guests")).not.toBeInTheDocument();
    expect(upcomingReads.count).toBe(2);
  });

  it("asks for none, and shows none already read, without the Reservations screen", async () => {
    // The lounge was on, or someone else was signed in: the answer is still cached.
    const queryClient = makeTestQueryClient();
    queryClient.setDefaultOptions({ queries: { retry: false } });
    const floor = {
      tables: [boardTable("L1")],
      upcoming: { tables: [bookingAt("L1", "Saba")], sections: [section(2)] },
    };
    const before = show(floor, { queryClient });
    expect(await screen.findByText("Reserved 20:00")).toBeVisible();
    before.unmount();

    const { upcomingReads } = show(floor, { queryClient, showsReservations: false });
    expect(await tile(/^L1/)).toHaveTextContent("L1FreeUnassigned");
    await queryClient.invalidateQueries();
    expect(screen.queryByText(/Reserved|booking/)).not.toBeInTheDocument();
    expect(upcomingReads.count).toBe(0);
  });

  it("drops the bookings when the lounge is switched off while the board is open", async () => {
    const { queryClient } = show({
      tables: [boardTable("L1")],
      upcoming: { tables: [bookingAt("L1", "Saba")] },
    });
    expect(await screen.findByText("Reserved 20:00")).toBeVisible();
    upcomingFails(() => refuse(403, "forbidden", "Lounge reservations are switched off"));
    await queryClient.invalidateQueries();
    await waitFor(() => expect(screen.queryByText("Reserved 20:00")).not.toBeInTheDocument());
    expect(await tile(/^L1/)).toBeVisible();
    // Switched off is not a failure.
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
  });

  it("still opens tables when the reservations cannot be read, and says so", async () => {
    const { handlers, received } = createFloorHandlers({ tables: [boardTable("L1")] });
    server.use(...handlers);
    upcomingFails(() => HttpResponse.json(null, { status: 500 }));
    renderWithProviders(boardFor(true));
    expect(await screen.findByText(/Couldn't load the reservations/)).toBeVisible();
    await userEvent.setup().click(await tile(/^L1/));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/floor/bills/bill-L1"));
    expect(received).toEqual(["POST /bills table-L1"]);
  });

  it("keeps the last bookings when a later read fails", async () => {
    const { queryClient } = show({
      tables: [boardTable("L1")],
      upcoming: { tables: [bookingAt("L1", "Saba")] },
    });
    expect(await screen.findByText("Reserved 20:00")).toBeVisible();
    upcomingFails(() => HttpResponse.json(null, { status: 500 }));
    await queryClient.invalidateQueries();
    expect(screen.getByText("Reserved 20:00")).toBeVisible();
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
  });
});
