import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { refuseFields } from "@/shared/testing/refusals";
import { boardOf, createFrontDeskApi, detailsOf, ME } from "../testing/front-desk-api";
import { Booking } from "./booking.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const CANCEL = "*/api/v1/inn/bookings/:id/cancel";

async function open(booking = detailsOf(), inn: Parameters<typeof createFrontDeskApi>[0] = {}) {
  const api = createFrontDeskApi({ booking, ...inn });
  server.use(...api.handlers);
  renderWithProviders(<Booking id={booking.id} staffId={ME} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Cancel or no-show" }));
  const sheet = within(await screen.findByRole("dialog", { name: "Cancel or no-show" }));
  return {
    ...api,
    user,
    sheet,
    choose: (name: string) => user.click(sheet.getByRole("radio", { name })),
    send: () => user.click(sheet.getByRole("button", { name: "Close booking" })),
  };
}

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
/** Also behind the open sheet, which hides the page. */
const details = () => screen.getByRole("region", { name: "Booking", hidden: true });

describe("Cancel or no-show", () => {
  it("cancels with a note (Guest cancels)", async () => {
    const { user, sheet, choose, send, writes } = await open();
    expect(sheet.getByText("Ahmed Ali, Any Deluxe Double, Wed 30 Dec to Fri 1 Jan")).toBeVisible();
    await choose("Cancelled");
    await user.type(sheet.getByRole("textbox", { name: "Note (optional)" }), " Changed plans ");
    expect(writes).toEqual([]);
    await send();

    expect(await screen.findByText(/^Ahmed Ali: cancelled/)).toHaveRole("status");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent("Ahmed AliCancelled"));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(details()).toHaveFocus();
    expect(writes).toEqual([
      {
        route: "POST /inn/bookings/booking-1/cancel",
        key: expect.any(String),
        body: { note: "Changed plans" },
      },
    ]);
  });

  it("marks a no-show once the check-in date has passed (Guest never arrives)", async () => {
    const { sheet, choose, send, writes } = await open(detailsOf(), {
      board: boardOf({ today: "2026-12-31" }),
    });
    await choose("No-show");
    expect(sheet.queryByRole("textbox")).not.toBeInTheDocument();
    await send();

    expect(await screen.findByText(/^Ahmed Ali: marked a no-show/)).toBeVisible();
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent("Ahmed AliNo-show"));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(writes).toEqual([
      { route: "POST /inn/bookings/booking-1/no-show", key: expect.any(String), body: null },
    ]);
  });

  it("says that the guest may still arrive today, until something else is chosen", async () => {
    const { sheet, choose, send } = await open();
    await choose("No-show");
    await send();
    expect(await sheet.findByText(/^The guest may still arrive today/)).toHaveRole("alert");
    expect(details()).toHaveTextContent("Ahmed AliBooked");
    await choose("Cancelled");
    expect(sheet.queryByText(/may still arrive/)).not.toBeInTheDocument();
  });

  it("asks what happened before sending anything", async () => {
    const { sheet, send, writes } = await open();
    await send();
    expect(sheet.getByText("Choose what happened")).toBeVisible();
    expect(sheet.getByRole("radio", { name: "Cancelled" })).toHaveFocus();
    expect(writes).toEqual([]);
  });

  it("keeps the booking when asked to, and starts afresh the next time", async () => {
    const { user, sheet, choose, writes } = await open();
    await choose("Cancelled");
    await user.click(sheet.getByRole("button", { name: "Keep booking" }));
    await sheetGone();
    const button = screen.getByRole("button", { name: "Cancel or no-show" });
    expect(button).toHaveFocus();
    await user.click(button);
    expect(await screen.findByRole("radio", { name: "Cancelled" })).not.toBeChecked();
    expect(writes).toEqual([]);
  });

  it.each([
    ["cancelled", /^Someone else closed this booking first/, "Cancelled"],
    ["checked_in", /^Someone else has checked the guest in/, "In house"],
  ] as const)("says who was first when it is %s by now", async (status, text, badge) => {
    const { state, choose, send } = await open();
    state.booking = detailsOf({ status });
    await choose("Cancelled");
    await send();
    expect(await screen.findByText(text)).toHaveRole("alert");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent(`Ahmed Ali${badge}`));
    expect(screen.queryByRole("button", { name: "Cancel or no-show" })).not.toBeInTheDocument();
  });

  it("sends only the same request again, under the same key, when no answer came", async () => {
    const { user, sheet, choose, send, writes } = await open();
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        CANCEL,
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await choose("Cancelled");
    await send();
    expect(await sheet.findByText(/^No answer came/)).toHaveRole("alert");
    await choose("No-show");
    expect(sheet.getByRole("radio", { name: "Cancelled" })).toBeChecked();
    await user.click(sheet.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/^Ahmed Ali: cancelled/)).toBeVisible();
    expect(writes.map(({ key }) => key)).toEqual(lost);
  });

  it("shows a refused note beside its field", async () => {
    const { sheet, choose, send } = await open();
    server.use(
      http.post(CANCEL, () =>
        refuseFields(422, "validation", "Some fields are not valid", { note: "Too long" }),
      ),
    );
    await choose("Cancelled");
    await send();
    expect(await sheet.findByText("Too long")).toBeVisible();
    expect(sheet.getByRole("textbox")).toBeInvalid();
    expect(sheet.queryByText("Some fields are not valid")).not.toBeInTheDocument();
  });

  it.each(["checked_in", "checked_out", "cancelled", "no_show"] as const)(
    "is not offered for one that is %s",
    async (status) => {
      server.use(...createFrontDeskApi({ booking: detailsOf({ status }) }).handlers);
      renderWithProviders(<Booking id="booking-1" staffId={ME} />);
      await screen.findByRole("region", { name: "Booking" });
      expect(screen.queryByRole("button", { name: "Cancel or no-show" })).not.toBeInTheDocument();
    },
  );
});
