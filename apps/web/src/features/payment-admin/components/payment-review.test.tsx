import type { PaymentReviewEntry } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { createReviewHandlers, manualEntry, overpaymentEntry } from "../testing/payment-admin-api";
import { PaymentReview } from "./payment-review.client";

function show(entries: readonly PaymentReviewEntry[]) {
  const api = createReviewHandlers(entries);
  server.use(...api.handlers);
  renderWithProviders(<PaymentReview timeZone="Africa/Addis_Ababa" />);
  return { ...api, user: userEvent.setup() };
}

const rows = async () =>
  within(await screen.findByRole("list", { name: "Payments to review" })).getAllByRole("listitem");
const reviewButton = (name: string) =>
  screen.findByRole("button", { name: `Mark reviewed ${name}` });
const EMPTY = /Nothing to review/;

describe("PaymentReview", () => {
  it("lists each payment in the server's order, with what admin checks it by", async () => {
    show([manualEntry({ tip: 5_000 }), overpaymentEntry()]);
    const [manual, over] = await rows();
    expect(manual).toHaveTextContent("20:00Wed 30 Dec");
    expect(manual).toHaveTextContent("Table 4 Manual");
    expect(manual).toHaveTextContent("Bill #12 · Taken by Hana Girma");
    expect(manual).toHaveTextContent("Reference: TB-1");
    expect(manual).toHaveTextContent("Reason: Telebirr was down");
    expect(manual).toHaveTextContent("Telebirr 570.00 ETB");
    expect(manual).toHaveTextContent("Tip 50.00 ETB");
    expect(over).toHaveTextContent("Table 7 Overpayment");
    expect(screen.getByText("2 to review")).toBeVisible();
  });

  it("says an overpayment is given back outside the system, and offers no refund", async () => {
    show([manualEntry(), overpaymentEntry()]);
    const [manual, over] = await rows();
    expect(over).toHaveTextContent("Give 320.00 ETB back to the guest.");
    expect(over).toHaveTextContent("nothing is refunded from here");
    expect(over).not.toHaveTextContent("Reason:");
    expect(within(over!).getAllByRole("button")).toHaveLength(1);
    expect(manual).not.toHaveTextContent("back to the guest");
  });

  it("names the room and guest for an inn payment", async () => {
    const folio = { id: "folio-1", bookingId: "booking-1", label: "Room 104 · Ahmed Ali" };
    show([manualEntry({}, { bill: null, folio })]);
    const [row] = await rows();
    expect(row).toHaveTextContent("Room 104 · Ahmed Ali");
    expect(row).toHaveTextContent("Room folio · Taken by Hana Girma");
  });

  it("takes a reviewed payment off the list, sent with a key", async () => {
    const { user, received } = show([manualEntry(), overpaymentEntry()]);
    await user.click(await reviewButton("Table 4, Telebirr 570.00 ETB"));
    expect(await screen.findByText("Reviewed: Table 4, Telebirr 570.00 ETB.")).toBeVisible();
    await waitFor(async () => expect(await rows()).toHaveLength(1));
    expect(received).toEqual([{ id: "payment-1", key: expect.stringMatching(/.+/) }]);
    // Its button is gone, so focus is kept near the list.
    expect(screen.getByRole("heading", { name: "Payments to review" })).toHaveFocus();
  });

  it("says when someone else reviewed it first, and reads the list again", async () => {
    const { user, reviewElsewhere } = show([manualEntry()]);
    const button = await reviewButton("Table 4, Telebirr 570.00 ETB");
    reviewElsewhere("payment-1");
    await user.click(button);
    expect(
      await screen.findByText(
        "Table 4, Telebirr 570.00 ETB: Someone else already reviewed this payment.",
      ),
    ).toHaveRole("alert");
    expect(await screen.findByText(EMPTY)).toBeVisible();
  });

  it("keeps a payment whose review got no answer, and sends it again under the same key", async () => {
    const { user, received, handlers } = show([manualEntry()]);
    const keys: (string | null)[] = [];
    server.use(
      http.post("*/api/v1/payments/:id/review", ({ request }) => {
        keys.push(request.headers.get("idempotency-key"));
        return HttpResponse.error();
      }),
    );
    await user.click(await reviewButton("Table 4, Telebirr 570.00 ETB"));
    expect(await screen.findByText(/Can't reach the server/)).toBeVisible();
    server.use(...handlers);
    await user.click(await reviewButton("Table 4, Telebirr 570.00 ETB"));
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(received.map(({ key }) => key)).toEqual(keys);
  });

  it("says so when there is nothing to review", async () => {
    show([]);
    expect(await screen.findByText(EMPTY)).toBeVisible();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("says so when the list cannot be read", async () => {
    show([]);
    server.use(
      http.get("*/api/v1/payments/review", () => HttpResponse.json(null, { status: 500 })),
    );
    expect(await screen.findByText(/Couldn't load the payments to review/)).toHaveRole("alert");
  });
});
