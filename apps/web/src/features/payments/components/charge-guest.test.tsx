import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { TakePayment } from "./take-payment.client";

type Api = ReturnType<typeof createPaymentHandlers>;

async function open(payment: Parameters<typeof billOf>[0] = {}, before?: (api: Api) => void) {
  const api = createPaymentHandlers(billOf(payment));
  before?.(api);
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
  const openSheet = async () => {
    await user.click(screen.getByRole("button", { name: "Take payment" }));
    return screen.findByRole("dialog", { name: "Take payment, Table 4" });
  };
  const sheet = await openSheet();
  const view = within(sheet);
  const press = async (name: string) => user.click(await view.findByRole("button", { name }));
  return {
    ...api,
    user,
    sheet,
    view,
    openSheet,
    press,
    /** Starts a charge on another device. */
    elsewhere: api.charge,
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
    charge: async (phone = "0912345678", method = "Telebirr") => {
      await user.click(await view.findByRole("radio", { name: method }));
      await user.type(view.getByRole("textbox", { name: "Guest's phone number" }), phone);
      await press("Charge");
    },
    waits: () => view.findByRole("heading", { name: "Waiting for guest to approve" }),
  };
}

const PHONE = { phone: "0912345678" };

describe("charging the guest's phone", () => {
  it('waits for the guest, then shows the payment and its reference (spec "Start a Telebirr charge")', async () => {
    const { user, view, sheet, charge, waits, started, reads, settle } = await open();
    await user.click(view.getByRole("radio", { name: "Telebirr" }));
    await user.type(view.getByRole("textbox", { name: "Tip (ETB), optional" }), "100");
    await charge();
    expect(await waits()).toHaveFocus();
    expect(sheet).toHaveTextContent("Telebirr · 09•••••678 1,200.00 ETB");
    expect(sheet).toHaveTextContent("Ask the guest to approve it on their phone");
    expect(sheet).toHaveTextContent(/1:(30|2\d) left/);
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(started).toEqual([
      {
        partId: "part-1",
        body: { method: "telebirr", ...PHONE, tip: 10_000 },
        key: expect.any(String),
      },
    ]);

    // No signal comes: the sheet reads the charge itself.
    settle("charge-1", { status: "succeeded" });
    expect(
      await view.findByText(/^1,200.00 ETB paid by Telebirr, with/, {}, { timeout: 5_000 }),
    ).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(sheet).toHaveTextContent("Paid by Telebirr1,100.00 ETBSIM-charge-1 · Taken by");
    const read = reads.length;
    await new Promise((resolve) => setTimeout(resolve, 3_300));
    expect(reads).toHaveLength(read);
  }, 15_000);

  it('waits on whatever the guest\'s phone shows (spec "Guest shows a success screen")', async () => {
    const { view, sheet, charge, waits, bills, reads, refresh } = await open();
    await charge();
    await waits();
    expect(sheet).toHaveTextContent(
      "It is paid only once Telebirr confirms it, whatever the guest's phone shows.",
    );
    const read = reads.length;
    await refresh();
    await waitFor(() => expect(reads.length).toBeGreaterThan(read));
    // The provider was asked again and has not confirmed.
    await waits();
    expect(view.queryByText(/paid by Telebirr/)).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(bills[0]!.parts[0]).toMatchObject({ status: "due", payments: [] });
  });

  it("asks for a phone number that can be charged", async () => {
    const { charge, view, started } = await open();
    await charge("0812");
    const phone = view.getByRole("textbox", { name: "Guest's phone number" });
    expect(phone).toHaveAccessibleDescription(/Enter the guest's phone number/);
    expect(phone).toHaveFocus();
    expect(started).toEqual([]);
  });

  it('sends one charge for a double tap (spec "Double tap")', async () => {
    const { user, view, waits, started } = await open();
    await user.click(view.getByRole("radio", { name: "Telebirr" }));
    await user.type(view.getByRole("textbox", { name: "Guest's phone number" }), PHONE.phone);
    await user.dblClick(view.getByRole("button", { name: "Charge" }));
    await waits();
    expect(started).toHaveLength(1);
  });

  it("shows the charge that already waits, started on another device", async () => {
    const { view, sheet, waits, press, elsewhere } = await open();
    elsewhere("part-1", { method: "cbe_birr", phone: "0912345999" });
    await press("Record payment");
    await waits();
    expect(view.getByText(/A charge is waiting for the guest on this part/)).toBeVisible();
    expect(sheet).toHaveTextContent("CBE Birr · 09•••••999");
    // Once it is over, so is what was refused because of it.
    await press("Cancel the charge");
    expect(await view.findByText(/The charge was cancelled/)).toBeVisible();
    expect(view.queryByText(/A charge is waiting/)).not.toBeInTheDocument();
  });

  it("picks a waiting charge up when the sheet is opened, and again after closing it", async () => {
    const { press, waits, openSheet, settle } = await open({}, (api) => {
      api.charge("part-1", { method: "telebirr", ...PHONE });
    });
    await waits();
    await press("Close");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    settle("charge-1", { status: "declined", failure: "declined_by_guest" });
    const again = within(await openSheet());
    expect(await again.findByText("Declined by guest")).toBeVisible();
    expect(again.getByRole("radio", { name: "Telebirr" })).toBeChecked();
  });

  it("stays on its part of a split bill while another part is paid", async () => {
    const parts = [partOf(1, 60_000), partOf(2, 50_000)];
    const { user, view, charge, waits, press, settle, refresh } = await open({ parts });
    await charge();
    await waits();
    expect(view.getByRole("heading", { name: "Pay part 1" })).toBeVisible();
    await user.click(view.getByRole("radio", { name: /^Part 2 of 2/ }));
    await press("Record payment");
    expect(await view.findByText("500.00 ETB taken by Cash.")).toBeVisible();
    await waits();
    settle("charge-1", { status: "succeeded" });
    await refresh();
    expect(await view.findByText(/^600.00 ETB paid by Telebirr/)).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
  });
});

describe("a charge that takes nothing", () => {
  it('says why, keeps the part due, and is tried again as a new request (spec "Guest declines")', async () => {
    const { view, sheet, charge, waits, press, settle, refresh, started, received, user } =
      await open();
    await charge();
    await waits();
    settle("charge-1", { status: "declined", failure: "declined_by_guest" });
    await refresh();
    const alert = (await view.findByText("Declined by guest")).closest("[role=alert]");
    expect(alert).toHaveTextContent("1,100.00 ETB by Telebirr from 09•••••678 was not taken.");
    expect(sheet).toHaveTextContent("To take from the guest1,100.00 ETB");

    // The phone is still there.
    await press("Try again");
    await waits();
    expect(started.map(({ body }) => body.phone)).toEqual([PHONE.phone, PHONE.phone]);
    expect(new Set(started.map(({ key }) => key)).size).toBe(2);

    settle("charge-2", { status: "expired", failure: "timed_out" });
    await refresh();
    expect(await view.findByText("No answer in time")).toBeVisible();
    await user.click(view.getByRole("radio", { name: "Cash" }));
    await press("Record payment");
    expect(await view.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
    expect(received).toHaveLength(1);
  });

  it("keeps its key when no answer came, and gets a new one once that charge is over", async () => {
    const { view, next, charge, waits, press, settle, refresh, started } = await open();
    next.answer = "unmade";
    await charge();
    expect(await view.findByText(/Can't reach the server/)).toBeVisible();
    // This one is made, and only its answer is lost: the bill shows it.
    next.answer = "lost";
    await press("Charge");
    await waits();
    expect(started[1]!.key).toBe(started[0]!.key);

    settle("charge-1", { status: "failed", failure: "insufficient_balance" });
    await refresh();
    expect(await view.findByText("Not enough balance")).toBeVisible();
    await press("Try again");
    await waits();
    expect(started[2]!.key).not.toBe(started[0]!.key);
  });

  for (const provider of ["off", "unreachable"] as const) {
    it(`offers the same method by hand when the provider is ${provider}`, async () => {
      const { view, user, charge, press, received } = await open({}, ({ venue }) => {
        venue.provider = provider;
      });
      await charge(PHONE.phone, "CBE Birr");
      expect(
        await view.findByText(
          provider === "off"
            ? /Mobile payment is not available now/
            : "CBE Birr can't be reached now",
        ),
      ).toBeVisible();
      await press("Enter CBE Birr by hand");
      expect(view.getByRole("radio", { name: "Enter by hand" })).toBeChecked();
      const methods = within(view.getByRole("group", { name: "Method" }));
      expect(methods.getByRole("radio", { name: "CBE Birr" })).toBeChecked();
      expect(view.getByRole("textbox", { name: "Reference" })).toHaveFocus();
      await user.keyboard("CBE-7");
      await user.type(view.getByRole("textbox", { name: "Why by hand?" }), "Provider down");
      await press("Record payment");
      expect(await view.findByText("1,100.00 ETB taken by CBE Birr.")).toBeVisible();
      expect(received[0]!.body).toMatchObject({ entry: "manual", method: "cbe_birr" });
    });
  }
});

describe("cancelling a charge", () => {
  it("frees the part for another method", async () => {
    const { view, charge, waits, press, cancels, user } = await open();
    await charge();
    await waits();
    await press("Cancel the charge");
    expect(await view.findByText("The charge was cancelled. Nothing was taken.")).toBeVisible();
    expect(cancels).toEqual([{ chargeId: "charge-1", key: expect.any(String) }]);
    await user.click(await view.findByRole("radio", { name: "Cash" }));
    await press("Record payment");
    expect(await view.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
  });

  it("shows the payment when the guest had just paid", async () => {
    const { view, venue, charge, waits, press } = await open();
    await charge();
    await waits();
    venue.tooLate = true;
    await press("Cancel the charge");
    expect(await view.findByText(/^1,100.00 ETB paid by Telebirr/)).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
  });

  it("reads the charge again when it no longer waits", async () => {
    const { view, charge, waits, press, settle } = await open();
    await charge();
    await waits();
    settle("charge-1", { status: "failed", failure: "wrong_pin" });
    await press("Cancel the charge");
    expect(await view.findByText("Wrong PIN too many times")).toBeVisible();
    expect(view.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

describe("what the guest must do", () => {
  it("is a code typed here, and a wrong one is said beside it", async () => {
    const { view, user, charge, waits, press, codes } = await open();
    await charge(PHONE.phone, "CBE Birr");
    await waits();
    const code = await view.findByRole("textbox", { name: "Code from the guest" });
    await press("Confirm the code");
    expect(code).toHaveAccessibleDescription("Enter the code the guest received");
    await user.type(code, "111111");
    await press("Confirm the code");
    await waitFor(() => expect(code).toHaveAccessibleDescription(/That code is not right/));
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Confirm the code" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await user.clear(code);
    await user.type(code, "123456");
    await press("Confirm the code");
    expect(await view.findByText(/^1,100.00 ETB paid by CBE Birr/)).toBeVisible();
    expect(codes.map((sent) => sent.code)).toEqual(["111111", "123456"]);
  });

  it("is a code to enter in their own app", async () => {
    const { view, sheet, waits } = await open({}, (api) => {
      api.charge("part-1", { method: "cbe_birr", ...PHONE });
      api.charges[0]!.action = { kind: "payment_code", code: "4000000001" };
    });
    await waits();
    expect(await view.findByText("4000000001")).toBeVisible();
    expect(sheet).toHaveTextContent(
      "Show the guest this code. They enter it in their CBE Birr app",
    );
    expect(view.queryByRole("textbox")).not.toBeInTheDocument();
  });
});
