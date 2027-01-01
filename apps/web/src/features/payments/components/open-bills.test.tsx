import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { OpenBills } from "./open-bills.client";

const yonas = billOf({
  bill: { ...billOf().bill, id: "bill-2", number: 1043, kind: "tab", label: "Yonas" },
  total: 12_000,
  due: 12_000,
  parts: [partOf(2, 12_000)],
});

function show(...bills: Parameters<typeof createPaymentHandlers>) {
  const api = createPaymentHandlers(...bills);
  server.use(...api.handlers);
  renderWithProviders(<OpenBills timeZone="Africa/Addis_Ababa" chargesRooms={false} />);
  return { ...api, user: userEvent.setup() };
}

const rows = async () =>
  within(await screen.findByRole("list", { name: "Open bills" })).getAllByRole("listitem");

describe("OpenBills", () => {
  it("lists every open bill and tab with its owner and total", async () => {
    show(billOf(), yonas);
    const [first, second] = await rows();
    expect(first).toHaveTextContent("Table 4Bill #1042 · Hana Girma1,100.00 ETB");
    expect(second).toHaveTextContent("YonasBill #1043 · Hana Girma120.00 ETB");
    expect(screen.getByText("2 open")).toBeVisible();
  });

  it("takes payment on the bill that was chosen, which then leaves the list", async () => {
    const { user, received } = show(billOf(), yonas);
    await user.click(await screen.findByRole("button", { name: "Take payment Yonas" }));
    const sheet = within(await screen.findByRole("dialog", { name: "Take payment, Yonas" }));
    await user.click(await sheet.findByRole("button", { name: "Record payment" }));
    // The sheet stays to say what was paid.
    expect(await sheet.findByText("120.00 ETB taken by Cash.")).toBeVisible();
    expect(received[0]).toMatchObject({ partId: "part-2" });

    await user.click(sheet.getByRole("button", { name: "Close" }));
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(screen.getByRole("heading", { name: "Open bills" })).toHaveFocus();

    await user.click(screen.getByRole("button", { name: "Take payment Table 4" }));
    const other = within(await screen.findByRole("dialog", { name: "Take payment, Table 4" }));
    expect(await other.findByRole("button", { name: "Record payment" })).toBeVisible();
    expect(other.queryByText(/taken by/)).not.toBeInTheDocument();
  });

  it("says when no bill is open", async () => {
    show(billOf({ bill: { ...billOf().bill, status: "paid" } }));
    expect(await screen.findByText("No bills are open.")).toBeVisible();
  });

  it("takes no room before the day is open", async () => {
    const api = createPaymentHandlers();
    api.venue.dayOpen = false;
    server.use(...api.handlers);
    const { container } = renderWithProviders(
      <OpenBills timeZone="Africa/Addis_Ababa" chargesRooms={false} />,
    );
    expect(container).not.toBeEmptyDOMElement();
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("says so when the bills cannot be read", async () => {
    show();
    server.use(http.get("*/api/v1/day/close", () => HttpResponse.json(null, { status: 500 })));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the open bills");
  });
});
