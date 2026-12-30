import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createCloseHandlers, OPEN_DAY, YONAS } from "../testing/day-api";
import { BusinessDay } from "./business-day.client";
import { ClosedDay } from "./closed-day.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockClear());

const sheet = () => screen.findByRole("dialog", { name: "Close the day" });
const counted = async () =>
  within(await sheet()).findByRole("textbox", { name: "Counted cash (ETB)" });
const note = () => screen.getByRole("textbox", { name: "Note" });
const submit = () => screen.getByRole("button", { name: "Close the day for good" });

/** Opens the close on the cashier's screen. */
async function startClose(api: ReturnType<typeof createCloseHandlers>) {
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(<BusinessDay canClose />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Close the day" }));
  return { user, queryClient };
}

describe("closing the day", () => {
  it("is not offered to someone who may not", async () => {
    server.use(...createCloseHandlers().handlers);
    renderWithProviders(<BusinessDay canClose={false} />);
    expect(await screen.findByText("The day is open")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Close the day" })).not.toBeInTheDocument();
  });

  it("lists what is still open with its owner and total, and takes no count (Tab still open)", async () => {
    await startClose(createCloseHandlers([YONAS]));
    const row = await within(await sheet()).findByRole("listitem");
    expect(row).toHaveTextContent("Yonas");
    expect(row).toHaveTextContent("Sara Bartender");
    expect(row).toHaveTextContent("450.00 ETB");
    expect(screen.queryByRole("form", { name: "Cash count" })).not.toBeInTheDocument();
  });

  it("shows the totals, the expected cash and a short drawer, and needs a note (Drawer short)", async () => {
    const api = createCloseHandlers();
    const { user } = await startClose(api);
    await user.type(await counted(), "12,250");
    const dialog = await sheet();
    expect(within(dialog).getByRole("row", { name: /^Cash 14/ })).toHaveTextContent(
      "10,300.00 ETB99.50 ETB",
    );
    expect(within(dialog).getByRole("row", { name: /^Card 3/ })).toHaveTextContent("5,500.00 ETB");
    expect(dialog).toHaveTextContent("Expected cash12,400.00 ETB");
    expect(dialog).toHaveTextContent("Drawer150.00 ETB short");
    expect(dialog).toHaveTextContent("Closing can't be undone");

    await user.click(submit());
    expect(note()).toHaveAccessibleDescription("The drawer is short: say why before closing");
    expect(note()).toHaveFocus();
    expect(api.sent).toHaveLength(0);

    await user.type(note(), "Change given twice");
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/cashier/days/${OPEN_DAY.id}`));
    expect(api.sent).toEqual([
      { body: { countedCash: 1_225_000, note: "Change given twice" }, key: expect.any(String) },
    ]);
    expect(await screen.findByRole("form", { name: "Open the day" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("closes a right drawer without a note, and asks for a count first", async () => {
    const api = createCloseHandlers();
    const { user } = await startClose(api);
    const input = await counted();
    await user.click(submit());
    expect(input).toHaveAccessibleDescription(/or 0 if it is empty/);
    expect(input).toHaveFocus();

    await user.type(input, "12400");
    expect(await sheet()).toHaveTextContent("DrawerRight");
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(api.sent.map(({ body }) => body)).toEqual([{ countedCash: 1_240_000 }]);
  });

  it("says why when a bill was opened meanwhile, and keeps the count for after", async () => {
    const api = createCloseHandlers();
    const { user, queryClient } = await startClose(api);
    await user.type(await counted(), "12400");
    api.venue.bills = [YONAS];
    await user.click(submit());

    expect(await within(await sheet()).findByRole("listitem")).toHaveTextContent("Yonas");
    expect(within(await sheet()).getByRole("alert")).toHaveTextContent(
      "Close every bill and tab first: Yonas",
    );
    expect(push).not.toHaveBeenCalled();

    api.venue.bills = [];
    await queryClient.invalidateQueries();
    expect(await counted()).toHaveValue("12400");
    expect(within(await sheet()).getByRole("alert")).toBeEmptyDOMElement();
  });

  it("shows the new expected cash when a payment changed it, and asks for the note", async () => {
    const api = createCloseHandlers();
    const { user } = await startClose(api);
    await user.type(await counted(), "12400");
    api.venue.cash += 20_000;
    await user.click(submit());

    await waitFor(async () =>
      expect(await sheet()).toHaveTextContent("Expected cash12,600.00 ETB"),
    );
    expect(await sheet()).toHaveTextContent("Drawer200.00 ETB short");
    expect(note()).toHaveAccessibleDescription("The drawer is short: say why before closing");
    expect(within(await sheet()).getByRole("alert")).toHaveTextContent("expected cash changed");
  });

  it("says that someone closed first, and leads to the closed day", async () => {
    const api = createCloseHandlers();
    const { user } = await startClose(api);
    await user.type(await counted(), "12400");
    api.venue.open = false;
    await user.click(submit());

    expect(await screen.findByRole("link", { name: "See the closed day" })).toHaveAttribute(
      "href",
      `/cashier/days/${OPEN_DAY.id}`,
    );
    expect(within(await sheet()).getByRole("alert")).toHaveTextContent("No business day is open");
    expect(push).not.toHaveBeenCalled();
  });

  it("sends a close that got no answer again under the same key, also from a sheet opened again", async () => {
    const api = createCloseHandlers();
    const { user } = await startClose(api);
    const keys: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/day/close",
        ({ request }) => {
          keys.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.type(await counted(), "12400");
    await user.click(submit());
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();

    await user.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Close the day" }));
    await user.type(await counted(), "12400");
    await user.click(submit());
    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(api.sent.map(({ key }) => key)).toEqual(keys);
  });
});

describe("ClosedDay", () => {
  it("shows the record read-only (View a closed day)", async () => {
    const api = createCloseHandlers();
    api.venue.open = false;
    server.use(...api.handlers);
    renderWithProviders(<ClosedDay dayId={OPEN_DAY.id} />);

    const record = await screen.findByRole("region", { name: "Closed day" });
    for (const text of [
      "Tuesday 29 December 2026",
      "by Meron Cashier",
      "Opening float2,000.50 ETB",
      "Expected cash12,400.00 ETB",
      "Counted cash12,250.00 ETB",
      "Drawer150.00 ETB short",
      "Change given twice",
    ]) {
      expect(record).toHaveTextContent(text);
    }
    expect(within(record).getByRole("row", { name: /^Card 3/ })).toHaveTextContent("100.00 ETB");
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("says so when there is no such closed day", async () => {
    server.use(...createCloseHandlers().handlers);
    renderWithProviders(<ClosedDay dayId="nothing" />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "There is no closed day at this address.",
    );
  });
});
