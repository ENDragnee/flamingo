import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { billOf, createPaymentHandlers, partOf, waitingOf } from "../testing/payment-api";
import { OpenBills } from "./open-bills.client";
import { TakePayment } from "./take-payment.client";

function show(payment: Parameters<typeof billOf>[0] = {}, approves = false) {
  const api = createPaymentHandlers(billOf(payment));
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(
    <TakePayment
      billId="bill-1"
      timeZone="Africa/Addis_Ababa"
      payable
      chargesRooms={false}
      approves={approves}
    />,
  );
  return {
    ...api,
    user: userEvent.setup(),
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
  };
}

async function open(payment: Parameters<typeof billOf>[0] = {}) {
  const api = show(payment);
  const { user } = api;
  const openSheet = async () => {
    await user.click(screen.getByRole("button", { name: "Take payment" }));
    return screen.findByRole("dialog", { name: "Take payment, Table 4" });
  };
  const sheet = await openSheet();
  const view = within(sheet);
  const press = (name: string | RegExp) => user.click(view.getByRole("button", { name }));
  const fill = async (label: string, text: string) => {
    const input = view.getByRole("textbox", { name: label });
    await user.clear(input);
    await user.type(input, text);
  };
  const choose = (label: string, option: string | RegExp) =>
    user.selectOptions(
      view.getByRole("combobox", { name: label }),
      view.getByRole("option", { name: option }),
    );
  return {
    ...api,
    openSheet,
    sheet,
    view,
    press,
    fill,
    choose,
    /** Once nothing is being sent any more. */
    settled: () =>
      waitFor(() =>
        expect(view.getByRole("button", { name: "Discount" })).toHaveAttribute(
          "aria-disabled",
          "false",
        ),
      ),
    /** 10% off the whole bill, for a long wait. */
    tenPercent: async () => {
      await press("Discount");
      await fill("Percent off", "10");
      await choose("Reason", "Long wait");
      await press("Apply discount");
    },
  };
}

describe("a discount", () => {
  it('is not sent without a reason (spec "Discount without reason")', async () => {
    const { view, press, fill, choose, adjustments, sheet } = await open();
    await press("Discount");
    expect(view.getByRole("heading", { name: "Discount" })).toHaveFocus();
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    await fill("Percent off", "10");
    await press("Apply discount");
    const reason = view.getByRole("combobox", { name: "Reason" });
    expect(reason).toHaveFocus();
    expect(reason).toHaveAccessibleDescription("Choose a reason");
    expect(adjustments).toEqual([]);

    await choose("Reason", "Long wait");
    await press("Apply discount");
    expect(
      await view.findByText("110.00 ETB taken off. The total is now 990.00 ETB."),
    ).toBeVisible();
    expect(sheet).toHaveTextContent("Subtotal1,100.00 ETB");
    expect(sheet).toHaveTextContent("Discounts and free items-110.00 ETB");
    const [row] = within(view.getByRole("list", { name: "On this bill" })).getAllByRole("listitem");
    expect(row).toHaveTextContent("10% off the whole bill");
    expect(row).toHaveTextContent("Long wait · Meron Cashier");
    expect(row).toHaveTextContent("Applied -110.00 ETB");
    expect(sheet).toContainElement(document.activeElement as HTMLElement);
    // The new part is paid at the new total.
    expect(await view.findByText("To take from the guest")).toBeVisible();
    expect(sheet).toHaveTextContent("To take from the guest990.00 ETB");
    expect(adjustments).toEqual([
      {
        write: "apply",
        id: "bill-1",
        body: { kind: "discount_percent", percent: 1_000, reason: "Long wait" },
        key: expect.any(String),
      },
    ]);
  });

  it("is in birr on one line, for a reason of its own", async () => {
    const { user, view, press, fill, choose, adjustments, sheet } = await open();
    await press("Discount");
    await user.click(view.getByRole("radio", { name: "Birr" }));
    await fill("Amount off (ETB)", "50.50");
    await view.findByRole("option", { name: "1× Tibs, 400.00 ETB" });
    await choose("On", "1× Tibs, 400.00 ETB");
    await choose("Reason", "Other");
    await press("Apply discount");
    expect(view.getByRole("textbox", { name: "Which reason?" })).toHaveAccessibleDescription(
      "Enter a reason",
    );
    await fill("Which reason?", "Cold food");
    await press("Apply discount");
    expect(await view.findByText(/^50\.50 ETB taken off/)).toBeVisible();
    await waitFor(() => expect(sheet).toHaveTextContent("50.50 ETB off 1× Tibs"));
    expect(adjustments[0]!.body).toEqual({
      kind: "discount_amount",
      amount: 5_050,
      roundItemId: "line-tibs",
      reason: "Cold food",
    });
  });

  it("can be applied before everything is served", async () => {
    const { view, tenPercent, sheet } = await open({ lock: "not_served", parts: [] });
    await tenPercent();
    expect(await view.findByText(/^110\.00 ETB taken off/)).toBeVisible();
    expect(sheet).toHaveTextContent("Payment unlocks once every item is served");
  });

  it("leaves the bill as it was on Back", async () => {
    const { view, press, adjustments } = await open();
    await press("Discount");
    await press("Back");
    expect(view.getByRole("button", { name: "Record payment" })).toBeEnabled();
    expect(adjustments).toEqual([]);
  });
});

it('makes an item free with its reason (spec "Comp a dessert")', async () => {
  const { view, press, choose, sheet, adjustments, settled } = await open();
  await press("Free item");
  await press("Make it free");
  expect(view.getByRole("combobox", { name: "Item" })).toHaveAccessibleDescription(
    "Choose the item",
  );
  await view.findByRole("option", { name: /Mojito/ });
  await choose("Item", "1× Mojito (No sugar), 300.00 ETB");
  await choose("Reason", "Birthday");
  // 300 ETB is over the limit of 200.
  await press("Make it free");
  expect(await view.findByText(/^Sent to admin/)).toBeVisible();
  expect(adjustments[0]!.body).toEqual({
    kind: "comp",
    roundItemId: "line-mojito",
    reason: "Birthday",
  });
  await settled();

  // The line has its one adjustment now.
  await press("Free item");
  expect(
    view.getByRole("option", { name: "1× Mojito (No sugar), already has one" }),
  ).toBeDisabled();
  await press("Back");
  expect(sheet).toHaveTextContent("1× Mojito (No sugar), freeBirthday");
});

it("shows an item made free at 0 ETB, with its reason, at once under the limit", async () => {
  const { venue, view, press, choose, sheet } = await open();
  venue.discountLimit = 100_000;
  await press("Free item");
  await view.findByRole("option", { name: /Mojito/ });
  await choose("Item", "1× Mojito (No sugar), 300.00 ETB");
  await choose("Reason", "Birthday");
  await press("Make it free");
  expect(await view.findByText("300.00 ETB taken off. The total is now 800.00 ETB.")).toBeVisible();
  const row = within(view.getByRole("list", { name: "On this bill" })).getByRole("listitem");
  await waitFor(() => expect(row).toHaveTextContent("1× Mojito (No sugar), free (0.00 ETB)"));
  expect(row).toHaveTextContent("Birthday · Meron Cashier");
  expect(row).toHaveTextContent("Applied -300.00 ETB");
  expect(sheet).toHaveTextContent("Total800.00 ETB");
});

describe("a split bill", () => {
  const parts = [partOf(1, 55_000, { mode: "even" }), partOf(2, 55_000, { mode: "even" })];

  it("is one part again, which is said before and after", async () => {
    const { view, press, fill, choose, settled } = await open({ parts });
    expect(view.getByText(/makes the bill one part again/)).toBeVisible();
    await press("Discount");
    expect(view.getByText(/This bill is split into 2 parts/)).toBeVisible();
    await fill("Percent off", "10");
    await choose("Reason", "Complaint");
    await press("Apply discount");
    expect(await view.findByText(/The bill is one part again\.$/)).toBeVisible();
    await settled();
    expect(view.queryByRole("list", { name: /parts due/ })).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Split the bill" })).toBeVisible();
  });

  it("keeps its discounts once a part is paid", async () => {
    const { view } = await open({
      parts: [{ ...parts[0]!, status: "paid" }, parts[1]!],
      adjustments: [waitingOf({ status: "applied", amount: 30_000 })],
    });
    expect(view.getByText("300.00 ETB off the whole bill")).toBeVisible();
    expect(view.getByText(/nor its discounts/)).toBeVisible();
    for (const name of ["Discount", "Free item", /^Remove/]) {
      expect(view.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });
});

describe('over the limit (spec "Over the limit")', () => {
  it("waits with the total unchanged, and opens once admin approves", async () => {
    const { user, view, press, fill, choose, sheet, change, refresh, settled } = await open();
    await press("Discount");
    await user.click(view.getByRole("radio", { name: "Birr" }));
    await fill("Amount off (ETB)", "300");
    await choose("Reason", "Group booking");
    await press("Apply discount");
    expect(await view.findByText(/^Sent to admin/)).toBeVisible();
    await settled();
    const row = within(view.getByRole("list", { name: "On this bill" })).getByRole("listitem");
    expect(row).toHaveTextContent("Waiting for admin approval");
    expect(sheet).toHaveTextContent("Total1,100.00 ETB");
    expect(view.getByRole("button", { name: "Record payment" })).toBeDisabled();

    change("adjustment-1", "approve");
    await refresh();
    expect(
      await view.findByText("Sara Admin approved the discount: 300.00 ETB taken off."),
    ).toBeVisible();
    expect(view.queryByText(/^Sent to admin/)).not.toBeInTheDocument();
    expect(sheet).toHaveTextContent("Total800.00 ETB");
    expect(view.getByRole("button", { name: "Record payment" })).toBeEnabled();
  });

  it("says it was declined, also when the sheet was closed meanwhile", async () => {
    const { user, view, change, openSheet } = await open({
      lock: "adjustment_pending",
      parts: [],
      adjustments: [waitingOf()],
    });
    await user.click(view.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    change("adjustment-waiting", "decline");
    const again = within(await openSheet());
    expect(
      await again.findByText("The discount that was waiting was declined or removed."),
    ).toBeVisible();
    expect(again.getByRole("button", { name: "Record payment" })).toBeEnabled();
  });

  it("is withdrawn with Remove", async () => {
    const { view, press, adjustments } = await open({
      lock: "adjustment_pending",
      parts: [],
      adjustments: [waitingOf()],
    });
    await press("Remove 300.00 ETB off the whole bill");
    expect(await view.findByText("Removed. The total is now 1,100.00 ETB.")).toBeVisible();
    expect(await view.findByRole("radio", { name: "Cash" })).toBeChecked();
    expect(adjustments).toMatchObject([{ write: "remove", id: "adjustment-waiting" }]);
  });
});

describe("a change that does not go through", () => {
  it("says why the API refused it", async () => {
    const { view, bills, tenPercent } = await open();
    bills[0]!.parts[0]!.status = "paid"; // On another phone.
    await tenPercent();
    expect(await view.findByText("Part of this bill is paid")).toBeVisible();
  });

  it("says that someone else was first to remove it", async () => {
    const { view, change, press } = await open({
      adjustments: [waitingOf({ status: "applied", amount: 30_000 })],
    });
    change("adjustment-waiting", "remove");
    await press(/^Remove/);
    expect(await view.findByText("Not changed: This discount was already handled.")).toBeVisible();
  });

  it("is sent again under the same key when no answer came", async () => {
    const { view, next, press, tenPercent, adjustments } = await open();
    next.answer = "unmade";
    await tenPercent();
    expect(await view.findByText(/^No answer came from the server/)).toBeVisible();
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Apply discount" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await press("Apply discount");
    expect(await view.findByText(/^110\.00 ETB taken off/)).toBeVisible();
    expect(adjustments).toHaveLength(2);
    expect(adjustments[0]!.key).toBe(adjustments[1]!.key);
  });

  it("is sent once for a double tap", async () => {
    const { user, view, press, fill, choose, adjustments } = await open();
    await press("Discount");
    await fill("Percent off", "10");
    await choose("Reason", "Long wait");
    await user.dblClick(view.getByRole("button", { name: "Apply discount" }));
    expect(await view.findByText(/^110\.00 ETB taken off/)).toBeVisible();
    expect(adjustments).toHaveLength(1);
  });
});

describe("the same discount again is a new request", () => {
  it("after it was removed", async () => {
    const { view, press, tenPercent, settled, adjustments, bills } = await open();
    await tenPercent();
    await view.findByText(/^110\.00 ETB taken off/);
    await settled();
    await press(/^Remove/);
    await view.findByText(/^Removed/);
    await settled();
    // The step the first one was typed in stays closed, though the bill is as it was then.
    expect(view.queryByRole("textbox", { name: "Percent off" })).not.toBeInTheDocument();
    await tenPercent();
    await view.findByText(/^110\.00 ETB taken off/);
    await settled();
    expect(bills[0]!.adjustments).toHaveLength(1);
    expect(view.getByRole("button", { name: "Remove 10% off the whole bill" })).toBeVisible();
    expect(new Set(adjustments.map(({ key }) => key)).size).toBe(3);
  });

  it("after its answer was lost and someone else removed it, on a locked bill", async () => {
    const { view, next, change, refresh, tenPercent, settled, adjustments, bills } = await open({
      lock: "not_served",
      parts: [],
    });
    next.answer = "lost";
    await tenPercent();
    // It was made, so the step is over and the bill shows it.
    const discount = { name: "Remove 10% off the whole bill" };
    expect(await view.findByRole("button", discount)).toBeVisible();
    expect(view.getByText(/^No answer came from the server/)).toBeVisible();
    await settled();

    change("adjustment-1", "remove");
    await refresh();
    await waitFor(() => expect(view.queryByRole("button", discount)).not.toBeInTheDocument());
    await tenPercent();
    expect(await view.findByRole("button", discount)).toBeVisible();
    await settled();
    expect(bills[0]!.adjustments).toHaveLength(1);
    expect(adjustments[0]!.key).not.toBe(adjustments[1]!.key);
  });
});

describe("admin on the bill", () => {
  const waiting = { lock: "adjustment_pending" as const, parts: [], adjustments: [waitingOf()] };
  const panel = () => screen.findByRole("region", { name: "Discounts to approve" });

  it("approves what waits, without the sheet", async () => {
    const { user, adjustments } = show(waiting, true);
    const view = within(await panel());
    expect(await view.findByRole("listitem")).toHaveTextContent("300.00 ETB off the whole bill");
    expect(view.getByText("Group booking · Meron Cashier")).toBeVisible();
    await user.dblClick(view.getByRole("button", { name: /^Approve/ }));
    expect(
      await view.findByText("Approved: 300.00 ETB taken off. The total is now 800.00 ETB."),
    ).toBeVisible();
    expect(view.queryByRole("button")).not.toBeInTheDocument();
    expect(await panel()).toHaveFocus();
    expect(adjustments).toEqual([
      { write: "approve", id: "adjustment-waiting", body: null, key: expect.any(String) },
    ]);
  });

  it("declines, and the total stays", async () => {
    const { user } = show(waiting, true);
    const view = within(await panel());
    await user.click(await view.findByRole("button", { name: /^Decline/ }));
    expect(await view.findByText("Declined. The total stays 1,100.00 ETB.")).toBeVisible();
  });

  it("says that someone decided first", async () => {
    const { user, change } = show(waiting, true);
    const view = within(await panel());
    const approve = await view.findByRole("button", { name: /^Approve/ });
    change("adjustment-waiting", "decline");
    await user.click(approve);
    expect(
      await view.findByText("Not saved: Someone else already decided on this, or it was removed."),
    ).toBeVisible();
    await waitFor(() => expect(view.queryByRole("button")).not.toBeInTheDocument());
  });

  it("is not asked when nothing waits, and nobody else is", async () => {
    show(waiting);
    expect(screen.queryByRole("region", { name: "Discounts to approve" })).not.toBeInTheDocument();
  });
});

it("applies a discount from the cashier's open bills", async () => {
  const api = createPaymentHandlers(billOf());
  server.use(...api.handlers);
  renderWithProviders(<OpenBills timeZone="Africa/Addis_Ababa" chargesRooms={false} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Take payment Table 4" }));
  const view = within(await screen.findByRole("dialog", { name: "Take payment, Table 4" }));
  await user.click(await view.findByRole("button", { name: "Discount" }));
  await user.type(view.getByRole("textbox", { name: "Percent off" }), "10");
  await user.selectOptions(view.getByRole("combobox", { name: "Reason" }), "Complaint");
  await user.click(view.getByRole("button", { name: "Apply discount" }));
  expect(await view.findByText(/^110\.00 ETB taken off/)).toBeVisible();
  await user.click(view.getByRole("button", { name: "Close" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  // The list's total is after discounts.
  expect(await screen.findByText("990.00 ETB")).toBeVisible();
});
