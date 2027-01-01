import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { TakePayment } from "./take-payment.client";

async function open(payment: Parameters<typeof billOf>[0] = {}) {
  const api = createPaymentHandlers(billOf(payment));
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(
    <TakePayment
      billId="bill-1"
      timeZone="Africa/Addis_Ababa"
      chargesRooms={false}
      approves={false}
      payable
    />,
  );
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "Take payment" }));
  const sheet = await screen.findByRole("dialog", { name: "Take payment, Table 4" });
  return {
    ...api,
    user,
    sheet,
    view: within(sheet),
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
    record: () => user.click(within(sheet).getByRole("button", { name: "Record payment" })),
  };
}

describe("TakePayment", () => {
  it('is locked while a ticket is prepared, and opens by itself (spec "One ticket still preparing")', async () => {
    const { bills, view, refresh } = await open({ lock: "not_served" });
    expect(view.getByText("Payment unlocks once every item is served")).toBeVisible();
    expect(view.getByRole("button", { name: "Record payment" })).toBeDisabled();
    expect(view.queryByRole("radio")).not.toBeInTheDocument();

    bills[0]!.lock = null;
    await refresh();
    expect(await view.findByRole("radio", { name: "Cash" })).toBeChecked();
    expect(view.getByRole("button", { name: "Record payment" })).toBeEnabled();
  });

  it("shows what is owed after discounts, and whose bill it is", async () => {
    const { sheet } = await open({ discountTotal: 10_000, total: 100_000, due: 100_000 });
    expect(sheet).toHaveTextContent("Bill #1042 · Hana Girma");
    expect(sheet).toHaveTextContent("Subtotal1,100.00 ETB");
    expect(sheet).toHaveTextContent("Discounts and free items-100.00 ETB");
    expect(sheet).toHaveTextContent("Total1,000.00 ETB");
  });

  it('shows a payment with its method, amount, taker and time on the venue\'s clock (spec "Pay by Telebirr")', async () => {
    const { sheet } = await open({
      paid: 69_000,
      due: 41_000,
      parts: [
        partOf(1, 69_000, {
          status: "paid",
          payments: [
            {
              id: "payment-1",
              method: "telebirr",
              entry: "gateway",
              amount: 69_000,
              tip: 1_000,
              reference: "SIM-1",
              manualReason: null,
              isOverpayment: false,
              takenBy: { id: "staff-hana", name: "Hana Girma" },
              at: "2026-12-30T17:05:00.000Z",
              reviewedBy: null,
              reviewedAt: null,
            },
          ],
        }),
        partOf(2, 41_000),
      ],
    });
    expect(sheet).toHaveTextContent(
      "Paid by Telebirr690.00 ETBSIM-1 · Taken by Hana Girma · 20:05 · tip 10.00 ETB",
    );
  });

  it("takes cash in one tap, and says the bill is closed", async () => {
    const { view, sheet, received, record, user } = await open();
    await record();
    expect(await view.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
    expect(view.getByText("This bill is paid and closed.")).toBeVisible();
    expect(sheet).toHaveTextContent("Paid by Cash1,100.00 ETBTaken by Meron Cashier");
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(received).toEqual([
      { partId: "part-1", body: { entry: "counter", method: "cash" }, key: expect.any(String) },
    ]);

    await user.click(view.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it('takes a card with its reference and a tip (spec "Card payment with tip")', async () => {
    const { view, sheet, received, record, user } = await open();
    await user.click(view.getByRole("radio", { name: "Card" }));
    await user.click(view.getByRole("button", { name: "Type the POS reference" }));
    await record();
    const reference = view.getByRole("textbox", { name: "POS approval reference" });
    expect(reference).toHaveAccessibleDescription("Enter the POS approval reference");
    expect(reference).toHaveFocus();
    expect(received).toEqual([]);

    await user.type(reference, "APP-48");
    await user.type(view.getByRole("textbox", { name: "Tip (ETB), optional" }), "100");
    expect(sheet).toHaveTextContent("To take from the guest1,200.00 ETB");
    expect(sheet).toHaveTextContent("Goes to Hana Girma.");
    await record();
    expect(
      await view.findByText("1,200.00 ETB taken by Card, with a 100.00 ETB tip."),
    ).toBeVisible();
    expect(sheet).toHaveTextContent("Total1,100.00 ETB");
    expect(received[0]!.body).toEqual({
      entry: "pos",
      method: "card",
      reference: "APP-48",
      tip: 10_000,
    });
  });

  it("asks why a card is typed in once the API says a provider is set for it", async () => {
    const { view, venue, received, record, user } = await open();
    venue.cardProvider = true;
    await user.click(view.getByRole("radio", { name: "Card" }));
    await user.click(view.getByRole("button", { name: "Type the POS reference" }));
    await user.type(view.getByRole("textbox", { name: "POS approval reference" }), "APP-49");
    expect(view.queryByRole("textbox", { name: "Why is it typed in?" })).not.toBeInTheDocument();
    await record();
    const reason = await view.findByRole("textbox", { name: "Why is it typed in?" });
    expect(reason).toHaveAccessibleDescription(/Say why it is typed in instead/);
    await user.type(reason, "Form would not open");
    await waitFor(() => expect(view.getByRole("button", { name: "Record payment" })).toBeVisible());
    await record();
    expect(await view.findByText("1,100.00 ETB taken by Card.")).toBeVisible();
    expect(received[1]!.body).toMatchObject({ entry: "pos", reason: "Form would not open" });
  });

  it("enters a payment by hand with a method, a reference and a reason", async () => {
    const { view, received, record, user } = await open();
    await user.click(view.getByRole("radio", { name: "Enter by hand" }));
    const methods = within(view.getByRole("group", { name: "Method" }));
    await user.click(methods.getByRole("radio", { name: "CBE Birr" }));
    await record();
    expect(view.getByText("Enter the reference")).toBeVisible();
    expect(view.getByText("Say why it is entered by hand")).toBeVisible();
    await user.type(view.getByRole("textbox", { name: "Reference" }), "CBE-7");
    await user.type(view.getByRole("textbox", { name: "Why by hand?" }), "Provider down");
    await record();
    expect(await view.findByText("1,100.00 ETB taken by CBE Birr.")).toBeVisible();
    expect(received[0]!.body).toEqual({
      entry: "manual",
      method: "cbe_birr",
      reference: "CBE-7",
      reason: "Provider down",
    });
  });

  it("sends a payment that got no answer again under the same key, also after closing", async () => {
    const { view, next, received, record, user } = await open();
    next.answer = "unmade";
    await record();
    expect(await view.findByText(/Can't reach the server/)).toBeVisible();
    next.answer = "unmade";
    await waitFor(() => expect(view.getByRole("button", { name: "Record payment" })).toBeVisible());
    await record();
    await waitFor(() => expect(received).toHaveLength(2));
    expect(await view.findByText(/Can't reach the server/)).toBeVisible();

    await user.click(view.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: "Take payment" }));
    const again = within(await screen.findByRole("dialog"));
    expect(again.queryByText(/Can't reach the server/)).not.toBeInTheDocument();
    await user.click(await again.findByRole("button", { name: "Record payment" }));
    expect(await again.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
    expect(received).toHaveLength(3);
    expect(new Set(received.map(({ key }) => key)).size).toBe(1);
  });

  it("shows a payment whose answer was lost as taken, not to be taken twice", async () => {
    const { view, next, received, record } = await open();
    next.answer = "lost";
    await record();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(received).toHaveLength(1);
  });

  it("sends one payment for a double tap", async () => {
    const { view, received, user } = await open();
    await user.dblClick(view.getByRole("button", { name: "Record payment" }));
    expect(await view.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
    expect(received).toHaveLength(1);
  });

  it("says that someone else was first", async () => {
    const { view, bills, record } = await open();
    const [bill] = bills;
    Object.assign(bill!.parts[0]!, { status: "paid" });
    Object.assign(bill!, { lock: "closed", bill: { ...bill!.bill, status: "paid" } });
    await record();
    expect(await view.findByText("Not taken: This was already paid.")).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
  });

  it("takes only the next part of a bill that is already split", async () => {
    const parts = [partOf(1, 60_000), partOf(2, 50_000)];
    const { view, sheet, received, record } = await open({ parts });
    expect(sheet).toHaveTextContent("Part 1 of 2 600.00 ETB Due");
    await record();
    expect(await view.findByText("600.00 ETB taken by Cash.")).toBeVisible();
    expect(sheet).toHaveTextContent("Part 1 of 2 600.00 ETB Paid");
    expect(sheet).toHaveTextContent("Part 2 of 2 500.00 ETB Due");
    expect(sheet).toHaveTextContent("Still due500.00 ETB");
    await waitFor(() => expect(view.getByRole("button", { name: "Record payment" })).toBeVisible());
    await record();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(received.map(({ partId }) => partId)).toEqual(["part-1", "part-2"]);
  });

  it("closes a bill with nothing to pay", async () => {
    const { view, received, user } = await open({
      discountTotal: 110_000,
      total: 0,
      due: 0,
      parts: [partOf(1, 0)],
    });
    expect(view.queryByRole("textbox")).not.toBeInTheDocument();
    await user.click(view.getByRole("button", { name: "Close the bill" }));
    expect(await view.findByText("Closed with nothing to pay.")).toBeVisible();
    expect(received[0]!.body).toEqual({ entry: "counter", method: "cash" });
  });

  it("says so when what is owed cannot be read", async () => {
    createPaymentHandlers();
    server.use(
      http.get("*/api/v1/bills/:id/payment", () => HttpResponse.json(null, { status: 500 })),
    );
    renderWithProviders(
      <TakePayment
        billId="bill-1"
        timeZone="Africa/Addis_Ababa"
        chargesRooms={false}
        approves={false}
        payable
      />,
    );
    await userEvent.click(screen.getByRole("button", { name: "Take payment" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load what is owed.");
  });

  it("has no button once there is nothing to pay on the bill", () => {
    renderWithProviders(
      <TakePayment
        billId="bill-1"
        timeZone="Africa/Addis_Ababa"
        chargesRooms={false}
        approves={false}
        payable={false}
      />,
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
