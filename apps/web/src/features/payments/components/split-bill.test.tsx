import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { chargeOf, pendingOf } from "@/shared/testing/charges";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { OpenBills } from "./open-bills.client";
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
  const view = within(sheet);
  const press = (name: string) => user.click(view.getByRole("button", { name }));
  return {
    ...api,
    user,
    sheet,
    view,
    press,
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
    /** Once nothing is being sent any more. */
    settled: () =>
      waitFor(() =>
        expect(view.getByRole("button", { name: "Record payment" })).toHaveAttribute(
          "aria-disabled",
          "false",
        ),
      ),
    count: async (parts: string) => {
      const input = view.getByRole("textbox", { name: "Number of parts" });
      await user.clear(input);
      if (parts) await user.type(input, parts);
    },
    byItem: async () => {
      await press("Split the bill");
      await user.click(view.getByRole("radio", { name: "By item" }));
      await view.findByRole("group", { name: "Who had what?" });
    },
    put: (item: string, part: number) =>
      user.selectOptions(view.getByRole("combobox", { name: item }), `Part ${part}`),
  };
}

describe("splitting evenly", () => {
  it('shows the parts the API answers (spec "Three ways")', async () => {
    const { view, sheet, press, count, splits } = await open({
      subtotal: 100_000,
      total: 100_000,
      due: 100_000,
      parts: [partOf(1, 100_000)],
    });
    await press("Split the bill");
    expect(view.getByRole("heading", { name: "Split the bill" })).toHaveFocus();
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    await count("3");
    await press("Split evenly");

    expect(await view.findByText("Split evenly into 3 parts.")).toBeVisible();
    const rows = within(view.getByRole("list", { name: "3 of 3 parts due" }));
    const [first, ...others] = rows.getAllByRole("listitem");
    expect(first).toHaveTextContent("Part 1 of 3 333.34 ETB Due");
    expect(others).toHaveLength(2);
    expect(others[0]).toHaveTextContent("Part 2 of 3 333.33 ETB Due");
    expect(others[1]).toHaveTextContent("Part 3 of 3 333.33 ETB Due");
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(splits).toEqual([{ body: { mode: "even", parts: 3 }, key: expect.any(String) }]);
  });

  it("takes 2 to 20 parts, and sends nothing else", async () => {
    const { view, press, count, splits } = await open();
    await press("Split the bill");
    for (const wrong of ["1", "21", ""]) {
      await count(wrong);
      await press("Split evenly");
      const input = view.getByRole("textbox", { name: "Number of parts" });
      expect(input).toHaveAccessibleDescription("Enter 2 to 20 parts");
      expect(input).toHaveFocus();
    }
    expect(splits).toEqual([]);
    await count("20");
    await press("Split evenly");
    expect(await view.findByText("Split evenly into 20 parts.")).toBeVisible();
  });

  it('pays any part on its own (spec "Two of three parts paid")', async () => {
    const { view, sheet, press, count, user, received, settled } = await open();
    await press("Split the bill");
    await count("3");
    await press("Split evenly");
    await view.findByText("Split evenly into 3 parts.");
    await settled();

    await user.click(view.getByRole("radio", { name: /^Part 3 of 3/ }));
    expect(view.getByRole("heading", { name: "Pay part 3" })).toBeVisible();
    await press("Record payment");
    expect(await view.findByRole("list", { name: "2 of 3 parts due" })).toBeVisible();
    expect(sheet).toHaveTextContent("Part 3 of 3 366.66 ETB Paid");
    expect(view.getByRole("radio", { name: /^Part 1 of 3/ })).toBeChecked();
    expect(view.getByText(/its split can no longer change/)).toBeVisible();
    expect(view.queryByRole("button", { name: "Change the split" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Back to one part" })).not.toBeInTheDocument();

    await settled();
    await press("Record payment");
    expect(await view.findByRole("list", { name: "1 of 3 parts due" })).toBeVisible();
    await settled();
    await press("Record payment");
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(view.getByRole("list", { name: "All 3 parts are paid" })).toBeVisible();
    expect(received.map(({ partId }) => partId)).toEqual([
      "split-1-part-3",
      "split-1-part-1",
      "split-1-part-2",
    ]);
  });

  it("goes back to one part", async () => {
    const { view, press, splits, settled } = await open({
      parts: [partOf(1, 55_000, { mode: "even" }), partOf(2, 55_000, { mode: "even" })],
    });
    await press("Back to one part");
    expect(await view.findByText("The bill is one part again.")).toBeVisible();
    expect(view.queryByRole("list", { name: /parts due/ })).not.toBeInTheDocument();
    await settled();
    expect(view.getByRole("button", { name: "Split the bill" })).toBeVisible();
    expect(splits[0]!.body).toEqual({ mode: "whole" });
  });
});

describe("splitting by item", () => {
  it('blocks payment while an item is in no part (spec "Item left unassigned")', async () => {
    const { view, sheet, press, byItem, put, splits, received } = await open();
    await byItem();
    expect(sheet).toHaveTextContent("Not in a part yet: 2× Beer, 1× Mojito, 1× Tibs");
    expect(sheet).toHaveTextContent("300.00 ETB · No sugar");
    await put("Beer, 1 of 2", 1);
    await put("Beer, 2 of 2", 2);
    await put("Tibs", 2);
    expect(sheet).toHaveTextContent("Not in a part yet: 1× Mojito");
    expect(sheet).toHaveTextContent("Payment is blocked until every item is in a part.");
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();

    await press("Split by item");
    expect(view.getByText("Put every item in a part first.")).toBeVisible();
    const mojito = view.getByRole("combobox", { name: "Mojito" });
    expect(mojito).toHaveFocus();
    expect(mojito).toBeInvalid();
    expect(splits).toEqual([]);
    expect(received).toEqual([]);

    await put("Mojito", 1);
    expect(sheet).toHaveTextContent("Every item is in a part.");
    await press("Split by item");
    expect(await view.findByText("Split by item into 2 parts.")).toBeVisible();
    expect(sheet).toHaveTextContent("Part 1 of 2 1× Beer, 1× Mojito 500.00 ETB Due");
    expect(sheet).toHaveTextContent("Part 2 of 2 1× Beer, 1× Tibs 600.00 ETB Due");
    expect(view.getByRole("button", { name: "Record payment" })).toBeVisible();
    expect(splits[0]!.body).toEqual({
      mode: "by_item",
      parts: [
        {
          lines: [
            { roundItemId: "line-beer", quantity: 1 },
            { roundItemId: "line-mojito", quantity: 1 },
          ],
        },
        {
          lines: [
            { roundItemId: "line-beer", quantity: 1 },
            { roundItemId: "line-tibs", quantity: 1 },
          ],
        },
      ],
    });
  });

  it("starts a change from how the items are split now", async () => {
    const { view, sheet, press, byItem, put, count, settled } = await open();
    await byItem();
    for (const item of ["Beer, 1 of 2", "Beer, 2 of 2", "Mojito"]) await put(item, 1);
    await put("Tibs", 2);
    await press("Split by item");
    await view.findByText("Split by item into 2 parts.");
    await settled();

    await press("Change the split");
    expect(view.getByRole("radio", { name: "By item" })).toBeChecked();
    expect(view.getByRole("combobox", { name: "Tibs" })).toHaveDisplayValue("Part 2");
    await count("3");
    await press("Split by item");
    expect(view.getByText(/Part 3 has no items/)).toBeVisible();
    await put("Mojito", 3);
    await press("Split by item");
    expect(await view.findByText("Split by item into 3 parts.")).toBeVisible();
    expect(sheet).toHaveTextContent("Part 3 of 3 1× Mojito 300.00 ETB Due");
  });

  it("leaves the bill as it was on Back", async () => {
    const { view, press, byItem, splits, sheet } = await open();
    await byItem();
    await press("Back");
    expect(view.getByRole("button", { name: "Record payment" })).toBeEnabled();
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    expect(splits).toEqual([]);
  });
});

describe("a split that does not go through", () => {
  it("says why the API refused it", async () => {
    const { view, bills, press } = await open({ parts: [partOf(1, 55_000), partOf(2, 55_000)] });
    bills[0]!.parts[0]!.status = "paid"; // On another phone.
    await press("Change the split");
    await press("Split evenly");
    expect(
      await view.findByText("Part of this bill is paid, so its split can no longer change"),
    ).toBeVisible();
    // The step is over, and the reason stays.
    expect(await view.findByRole("list", { name: "1 of 2 parts due" })).toBeVisible();
    expect(
      view.getByText("Part of this bill is paid, so its split can no longer change"),
    ).toBeVisible();
  });

  it("is sent again under the same key when no answer came", async () => {
    const { view, next, press, splits } = await open();
    await press("Split the bill");
    next.answer = "unmade";
    await press("Split evenly");
    expect(await view.findByText(/Can't reach the server/)).toBeVisible();
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Split evenly" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await press("Split evenly");
    expect(await view.findByText("Split evenly into 2 parts.")).toBeVisible();
    expect(splits).toHaveLength(2);
    expect(splits[0]!.key).toBe(splits[1]!.key);
  });

  it("shows the parts when only the answer was lost", async () => {
    const { view, next, press, splits } = await open();
    await press("Split the bill");
    next.answer = "lost";
    await press("Split evenly");
    expect(await view.findByRole("list", { name: "2 of 2 parts due" })).toBeVisible();
    expect(splits).toHaveLength(1);
  });

  it("is a new request once a round dropped the parts, though it asks for the same", async () => {
    const { view, bills, press, refresh, splits, settled } = await open();
    await press("Split the bill");
    await press("Split evenly");
    await view.findByRole("list", { name: "2 of 2 parts due" });
    await settled();

    bills[0]!.parts = [partOf(1, 110_000, { id: "part-after-round" })];
    await refresh();
    await view.findByRole("button", { name: "Split the bill" });
    await press("Split the bill");
    await press("Split evenly");
    expect(await view.findByRole("list", { name: "2 of 2 parts due" })).toBeVisible();
    await settled();
    expect(view.getByRole("list", { name: "2 of 2 parts due" })).toBeVisible();
    expect(splits[0]!.key).not.toBe(splits[1]!.key);
  });

  it("is sent once for a double tap", async () => {
    const { view, press, user, splits } = await open();
    await press("Split the bill");
    await user.dblClick(view.getByRole("button", { name: "Split evenly" }));
    expect(await view.findByText("Split evenly into 2 parts.")).toBeVisible();
    expect(splits).toHaveLength(1);
  });
});

describe("a split that can't be made", () => {
  it("is not offered while payment is locked", async () => {
    const { view } = await open({ lock: "not_served" });
    expect(view.queryByRole("button", { name: /split/i })).not.toBeInTheDocument();
  });

  it("is not offered while a charge waits, and the other part can be paid", async () => {
    const pendingCharge = pendingOf(chargeOf({ amount: 55_000 }));
    const { view, press, user } = await open({
      parts: [partOf(1, 55_000, { pendingCharge }), partOf(2, 55_000)],
    });
    expect(view.getByText("Waiting for the guest")).toBeVisible();
    expect(view.getByText(/the split can't change now/)).toBeVisible();
    expect(view.queryByRole("button", { name: "Change the split" })).not.toBeInTheDocument();
    // The sheet opens on the part whose guest is being asked, which takes nothing else.
    expect(view.getByRole("radio", { name: /^Part 1 of 2/ })).toBeChecked();
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    await user.click(view.getByRole("radio", { name: /^Part 2 of 2/ }));
    await press("Record payment");
    expect(await view.findByText("550.00 ETB taken by Cash.")).toBeVisible();
  });
});

it("closes a part with nothing to pay, not the bill", async () => {
  const { view, press } = await open({ parts: [partOf(1, 0), partOf(2, 110_000)] });
  await press("Close this part");
  expect(await view.findByRole("list", { name: "1 of 2 parts due" })).toBeVisible();
  expect(view.queryByText("This bill is paid and closed.")).not.toBeInTheDocument();
});

it("splits a bill from the cashier's open bills", async () => {
  const api = createPaymentHandlers(billOf());
  server.use(...api.handlers);
  renderWithProviders(<OpenBills timeZone="Africa/Addis_Ababa" chargesRooms={false} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Take payment Table 4" }));
  const view = within(await screen.findByRole("dialog", { name: "Take payment, Table 4" }));
  await user.click(await view.findByRole("button", { name: "Split the bill" }));
  await user.click(view.getByRole("button", { name: "Split evenly" }));
  expect(await view.findByRole("list", { name: "2 of 2 parts due" })).toBeVisible();
});
