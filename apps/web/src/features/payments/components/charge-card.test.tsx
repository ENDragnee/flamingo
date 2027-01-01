import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { billOf, CARD_FORM, createPaymentHandlers } from "../testing/payment-api";
import { TakePayment } from "./take-payment.client";

type Api = ReturnType<typeof createPaymentHandlers>;

async function open(before?: (api: Api) => void) {
  const api = createPaymentHandlers(billOf());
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
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
    chooseCard: async () => user.click(await view.findByRole("radio", { name: "Card" })),
    waits: () => view.findByRole("heading", { name: "Waiting for the card payment" }),
    formLink: () => view.findByRole("link", { name: "Open the card form (new tab)" }),
  };
}

describe("charging a card", () => {
  it("offers the provider's form in a new tab, and is paid once the API says so", async () => {
    const { user, view, sheet, chooseCard, press, waits, formLink, started, settle, refresh } =
      await open();
    await chooseCard();
    expect(view.queryByRole("textbox", { name: "Guest's phone number" })).not.toBeInTheDocument();
    await user.type(view.getByRole("textbox", { name: "Tip (ETB), optional" }), "100");
    await press("Charge");
    expect(await waits()).toHaveFocus();
    // No phone number: the API refuses one.
    expect(started).toEqual([
      { partId: "part-1", body: { method: "card", tip: 10_000 }, key: expect.any(String) },
    ]);
    const link = await formLink();
    expect(link).toHaveAttribute("href", CARD_FORM);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(sheet).toHaveTextContent("Card 1,200.00 ETB");
    expect(sheet).toHaveTextContent("Open the card form and let the guest enter their card on it");
    expect(sheet).not.toHaveTextContent(/approve|phone/);

    // Opening the form pays nothing, and it can be opened again.
    await user.click(link);
    await refresh();
    expect(await formLink()).toBeVisible();
    expect(view.queryByText("This bill is paid and closed.")).not.toBeInTheDocument();

    settle("charge-1", { status: "succeeded" });
    await refresh();
    expect(
      await view.findByText(/^1,200.00 ETB paid by Card, with a 100.00 ETB tip/),
    ).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(sheet).toHaveTextContent("Paid by Card1,100.00 ETBSIM-charge-1 · Taken by");
  });

  it("has the form again after the sheet was closed, also for a charge found waiting", async () => {
    const { press, waits, formLink, openSheet } = await open((api) => {
      api.charge("part-1", { method: "card" });
    });
    await waits();
    expect(await formLink()).toHaveAttribute("href", CARD_FORM);
    await press("Close");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const again = within(await openSheet());
    expect(await again.findByRole("link", { name: /^Open the card form/ })).toBeVisible();
  });

  it("has no link while there is no form, or to an address that is not https", async () => {
    const { view, waits, refresh, charges } = await open((api) => {
      api.charge("part-1", { method: "card" });
      api.charges[0]!.action = { kind: "ussd_push" };
    });
    await waits();
    expect(await view.findByText("Getting the card form.")).toBeVisible();
    expect(view.queryByRole("link")).not.toBeInTheDocument();
    charges[0]!.action = { kind: "redirect", url: "http://cards.test/1" };
    await refresh();
    expect(await view.findByText(/address is not safe to open/)).toBeVisible();
    expect(view.queryByRole("link")).not.toBeInTheDocument();
  });

  it("says why a card took nothing, and tries again as a new request", async () => {
    const { view, chooseCard, press, waits, settle, refresh, started } = await open();
    await chooseCard();
    await press("Charge");
    await waits();
    settle("charge-1", { status: "declined", failure: "declined_by_guest" });
    await refresh();
    const alert = (await view.findByText("Card declined")).closest("[role=alert]");
    expect(alert).toHaveTextContent("1,100.00 ETB by Card was not taken.");
    await press("Try again");
    await waits();
    expect(new Set(started.map(({ key }) => key)).size).toBe(2);
  });

  it("is cancelled, and the reference can be typed instead", async () => {
    const { view, chooseCard, press, waits, cancels } = await open();
    await chooseCard();
    await press("Charge");
    await waits();
    await press("Cancel the charge");
    expect(await view.findByText(/Close the card form if it is still open/)).toBeVisible();
    expect(cancels).toHaveLength(1);
    await press("Type the POS reference");
    expect(view.getByRole("textbox", { name: "POS approval reference" })).toHaveFocus();
  });
});

describe("the typed POS reference", () => {
  it("is one tap from Card, and back", async () => {
    const { view, chooseCard, press } = await open();
    await chooseCard();
    await press("Type the POS reference");
    expect(view.getByRole("radio", { name: "Card" })).toBeChecked();
    expect(view.getByRole("textbox", { name: "POS approval reference" })).toHaveFocus();
    expect(view.getByRole("button", { name: "Record payment" })).toBeVisible();
    await press("Use the card form instead");
    expect(view.getByRole("button", { name: "Charge" })).toBeVisible();
    expect(view.getByRole("button", { name: "Type the POS reference" })).toHaveFocus();
  });

  for (const provider of ["off", "unreachable"] as const) {
    it(`is offered first when the provider is ${provider}`, async () => {
      const { view, user, chooseCard, press, received } = await open(({ venue }) => {
        venue.provider = provider;
      });
      await chooseCard();
      await press("Charge");
      expect(
        await view.findByText(
          provider === "off"
            ? /Card payment through the provider is not available now/
            : "The card provider can't be reached now",
        ),
      ).toBeVisible();
      const typed = view.getByRole("button", { name: "Type the POS reference" });
      const charge = view.getByRole("button", {
        name: provider === "off" ? "Charge" : "Try again",
      });
      expect(typed.compareDocumentPosition(charge)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
      expect(view.queryByRole("button", { name: /by hand$/ })).not.toBeInTheDocument();

      await user.click(typed);
      await user.keyboard("APP-50");
      await press("Record payment");
      expect(await view.findByText("1,100.00 ETB taken by Card.")).toBeVisible();
      expect(received.map(({ body }) => body)).toEqual([
        { entry: "pos", method: "card", reference: "APP-50" },
      ]);
    });
  }
});
