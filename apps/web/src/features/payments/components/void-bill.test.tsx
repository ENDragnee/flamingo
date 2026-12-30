import { useQuery } from "@tanstack/react-query";
import {
  getBillOptions,
  getDayClosePreviewQueryKey,
  getTableBoardQueryKey,
  listApprovalsQueryKey,
  listOpenTabsQueryKey,
} from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { VoidBill } from "./void-bill.client";

/** Stands in for the bill's screen, which reads the bill. */
function BillOnScreen() {
  const { data } = useQuery({ ...getBillOptions({ path: { id: "bill-1" } }), staleTime: 0 });
  return data ? <VoidBill bill={data.data} name="Table 4" /> : null;
}

/** Asked for in a test: the keys carry the API address the handlers set. */
const lists = () => [
  getTableBoardQueryKey(),
  listOpenTabsQueryKey(),
  getDayClosePreviewQueryKey(),
  listApprovalsQueryKey(),
];

async function open(payment: Parameters<typeof billOf>[0] = {}) {
  const api = createPaymentHandlers(billOf(payment));
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(<BillOnScreen />);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Void bill" }));
  const sheet = await screen.findByRole("dialog", { name: "Void the bill, Table 4?" });
  const view = within(sheet);
  return {
    ...api,
    user,
    sheet,
    view,
    reason: () => view.getByRole("textbox", { name: "Reason" }),
    confirm: () => user.click(view.getByRole("button", { name: "Void this bill" })),
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
    /** The lists that will be read again when they are next shown. */
    stale: () => invalidate.mock.calls.map(([filters]) => filters?.queryKey),
  };
}

const gone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

describe("VoidBill", () => {
  it("says what a void does, and sends nothing without a reason", async () => {
    const { sheet, view, reason, confirm, voids, user } = await open();
    expect(sheet).toHaveTextContent("Bill #1042 · Hana Girma");
    expect(view.getAllByRole("listitem").map((item) => item.textContent)).toEqual([
      "The bill closes unpaid.",
      "Its table is free for other guests.",
      "What the bar and the kitchen have not served yet is cancelled.",
    ]);
    expect(view.getByText("This can't be undone.")).toBeVisible();

    await user.type(reason(), "   ");
    await confirm();
    expect(reason()).toHaveAccessibleDescription("Say why the bill is voided");
    expect(reason()).toHaveFocus();
    expect(voids).toEqual([]);
  });

  it("voids once with the reason, then says so and has the lists read again", async () => {
    const { view, reason, voids, user, stale, bills } = await open();
    await user.type(reason(), " Guests left ");
    await user.dblClick(view.getByRole("button", { name: "Void this bill" }));
    await gone();
    const done = screen.getByText("Bill voided. Table 4 is free.");
    expect(done).toBeVisible();
    expect(done.parentElement).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Void bill" })).not.toBeInTheDocument();
    expect(voids).toEqual([{ body: { reason: "Guests left" }, key: expect.any(String) }]);
    expect(bills[0]!.bill.status).toBe("voided");
    expect(stale()).toEqual(expect.arrayContaining(lists()));
  });

  it("keeps the bill, and forgets what was typed", async () => {
    const { view, reason, voids, user } = await open();
    await user.type(reason(), "Wrong table");
    await user.click(view.getByRole("button", { name: "Keep the bill" }));
    await gone();
    await user.click(screen.getByRole("button", { name: "Void bill" }));
    expect(await screen.findByRole("textbox", { name: "Reason" })).toHaveValue("");
    expect(voids).toEqual([]);
  });

  const PAID = partOf(1, 55_000, {
    status: "paid",
    payments: [
      {
        id: "payment-1",
        method: "cash",
        entry: "counter",
        amount: 55_000,
        tip: 0,
        reference: null,
        manualReason: null,
        isOverpayment: false,
        takenBy: { id: "staff-meron", name: "Meron Cashier" },
        at: "2026-12-30T09:00:00.000Z",
        reviewedBy: null,
        reviewedAt: null,
      },
    ],
  });

  it('says in the API\'s words that a part is paid (spec "Void after a partial payment")', async () => {
    const { view, reason, confirm, bills, user } = await open({
      parts: [PAID, partOf(2, 55_000)],
    });
    await user.type(reason(), "Guests left");
    await confirm();
    expect(await view.findByText("This bill has a payment, so it cannot be voided")).toBeVisible();
    expect(reason()).toHaveValue("Guests left");
    expect(bills[0]!.bill.status).toBe("open");
    // Changing the reason starts over.
    await user.type(reason(), "!");
    expect(view.queryByText(/has a payment/)).not.toBeInTheDocument();
  });

  it("says why when someone closed the bill first", async () => {
    const { view, reason, confirm, bills, user } = await open();
    await user.type(reason(), "Guests left");
    bills[0]!.bill.status = "paid";
    await confirm();
    expect(await view.findByText("This bill is closed")).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toHaveFocus();
    expect(view.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("shows the bill voided when the answer was lost", async () => {
    const { view, reason, confirm, next, voids, user } = await open();
    next.answer = "lost";
    await user.type(reason(), "Guests left");
    await confirm();
    expect(await view.findByText("This bill was voided.")).toBeVisible();
    expect(voids).toHaveLength(1);
    await user.click(view.getByRole("button", { name: "Close" }));
    await gone();
    expect(screen.queryByRole("button", { name: "Void bill" })).not.toBeInTheDocument();
  });

  it("sends the same void again under the same key after no answer came", async () => {
    const { view, reason, confirm, next, voids, user } = await open();
    next.answer = "unmade";
    await user.type(reason(), "Guests left");
    await confirm();
    expect(await view.findByText(/^No answer came from the server/)).toBeVisible();
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Void this bill" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await confirm();
    await gone();
    expect(voids).toHaveLength(2);
    expect(voids[0]!.key).toBe(voids[1]!.key);
  });

  it("is not offered on a bill that is closed", async () => {
    const api = createPaymentHandlers(billOf());
    api.bills[0]!.bill.status = "voided";
    server.use(...api.handlers);
    const { queryClient } = renderWithProviders(<BillOnScreen />);
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
