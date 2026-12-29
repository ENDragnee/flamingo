import type { TableStatus } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ABEL, boardTable, createFloorHandlers, ME } from "../testing/floor-api";
import { TableBoard } from "./table-board.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockReset());

function show(floor: Parameters<typeof createFloorHandlers>[0]) {
  const api = createFloorHandlers(floor);
  server.use(...api.handlers);
  renderWithProviders(<TableBoard staffId={ME.id} />);
  return { ...api, user: userEvent.setup() };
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
    renderWithProviders(<TableBoard staffId={ME.id} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the tables");
  });
});
