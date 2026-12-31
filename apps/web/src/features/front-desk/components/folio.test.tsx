import type { Folio, FolioLine } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { barBill, createFolioApi, folioOf, lineOf } from "../testing/folio-api";
import {
  boardOf,
  createFrontDeskApi,
  detailsOf,
  ME,
  occupiedBy,
  refOf,
  roomOf,
} from "../testing/front-desk-api";
import { Booking } from "./booking.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const IN_104 = detailsOf({ status: "checked_in", room: refOf("104"), folioId: "folio-1" });
const BOARD = boardOf({
  rooms: [
    roomOf("104", { ...refOf("104"), ...occupiedBy("Ahmed Ali") }),
    roomOf("105", refOf("105")),
    roomOf("201", { ...refOf("201"), ...occupiedBy("Sara Bekele") }),
  ],
});

type FolioApi = ReturnType<typeof createFolioApi>;

function show(folio: Folio | null = folioOf(), booking = IN_104, before?: (api: FolioApi) => void) {
  const api = createFolioApi(folio);
  before?.(api);
  server.use(...api.handlers, ...createFrontDeskApi({ booking, board: BOARD }).handlers);
  const { queryClient } = renderWithProviders(
    <Booking id={booking.id} staffId={ME} folio={{ timeZone: "Africa/Addis_Ababa" }} />,
  );
  const user = userEvent.setup();
  /** Also behind an open sheet, which hides the page. */
  const section = () => screen.findByRole("region", { name: "Folio", hidden: true });
  const openSheet = async (button: string | RegExp, name: string) => {
    await user.click(await screen.findByRole("button", { name: button }));
    return within(await screen.findByRole("dialog", { name }));
  };
  return {
    ...api,
    user,
    section,
    openPayment: (button = "Take a payment") => openSheet(button, "Take a payment"),
    openReverse: (line: string) => openSheet(`Reverse ${line}`, "Reverse"),
    press: (name: string) => user.click(screen.getByRole("button", { name })),
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
  };
}

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const type = async (
  { user }: Pick<ReturnType<typeof show>, "user">,
  label: string,
  value: string,
) => {
  const field = screen.getByLabelText(label);
  await user.clear(field);
  await user.type(field, value);
};

describe("the folio", () => {
  it('lists its lines in the order posted, and the balance due (spec "Two nights and a bar bill")', async () => {
    const lines: FolioLine[] = [
      lineOf("line-1", { postedBy: { id: ME, name: "Hana Front Desk" } }),
      lineOf("line-2", { description: "Night of 31 Dec · Deluxe Double" }),
      barBill,
      lineOf("line-4", { kind: "payment", description: "Cash", amount: -400_000 }),
    ];
    const { section } = show(folioOf({ lines }));
    const folio = within(await section());
    const items = within(folio.getByRole("list", { name: "Folio lines" })).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[0]).toHaveTextContent("Night of 30 Dec · Deluxe Double 3,500.00 ETB");
    // On the venue's clock, whatever the device's is.
    expect(items[0]).toHaveTextContent("Wed 30 Dec, 14:05 · Hana Front Desk");
    expect(items[1]).toHaveTextContent("Night audit");
    expect(items[2]).toHaveTextContent("T2 · part 1 of 2 900.00 ETB");
    expect(items[3]).toHaveTextContent("Cash -4,000.00 ETB");
    expect(within(items[3]!).queryByRole("button")).not.toBeInTheDocument();
    expect(await section()).toHaveTextContent("Balance due 3,900.00 ETB");
  });

  it("marks a line that was reversed, and says why by the reversal", async () => {
    const lines = [
      { ...barBill, reversed: true },
      lineOf("line-2", {
        kind: "reversal",
        description: "Reversed: T2 · part 1 of 2",
        amount: -90_000,
        reason: "Wrong room",
      }),
    ];
    const { section } = show(folioOf({ lines }));
    const items = within(await section()).getAllByRole("listitem");
    expect(items[0]).toHaveTextContent("T2 · part 1 of 2 Reversed");
    expect(items[1]).toHaveTextContent("Reason: Wrong room");
    expect(within(await section()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("can only be read once it is closed", async () => {
    const { section } = show(folioOf({ status: "closed" }), {
      ...IN_104,
      status: "checked_out",
    });
    expect(await section()).toHaveTextContent("FolioClosed");
    expect(within(await section()).queryByRole("button")).not.toBeInTheDocument();
  });

  it("is not there, and no error either, before check-in or for someone who may not see it", async () => {
    show(null, detailsOf());
    await screen.findByRole("region", { name: "Booking" });
    expect(screen.queryByRole("region", { name: "Folio" })).not.toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load the folio/)).not.toBeInTheDocument();
  });

  it("is left out without the permission", async () => {
    server.use(...createFrontDeskApi({ booking: IN_104, board: BOARD }).handlers);
    renderWithProviders(<Booking id="booking-1" staffId={ME} />);
    await screen.findByRole("region", { name: "Booking" });
    expect(screen.queryByRole("region", { name: "Folio" })).not.toBeInTheDocument();
  });
});

describe("taking a payment", () => {
  it('takes cash for a part of the balance (spec "Deposit on arrival")', async () => {
    const page = show(folioOf({ lines: [lineOf("line-1"), barBill] }));
    const sheet = await page.openPayment();
    expect(sheet.getByLabelText("Amount (ETB)")).toHaveValue("4400");
    expect(sheet.queryByLabelText(/Tip/)).not.toBeInTheDocument();
    await type(page, "Amount (ETB)", "3,500");
    await page.press("Record payment");

    expect(await screen.findByText("3,500.00 ETB taken by Cash.")).toHaveRole("status");
    await sheetGone();
    expect(await page.section()).toHaveTextContent("Cash -3,500.00 ETB");
    expect(await page.section()).toHaveTextContent("Balance due 900.00 ETB");
    expect(screen.getByText("Balance due").parentElement).toHaveFocus();
    expect(page.payments).toEqual([
      { body: { entry: "counter", method: "cash", amount: 350_000 }, key: expect.any(String) },
    ]);
    // The next one starts from what is left.
    expect((await page.openPayment()).getByLabelText("Amount (ETB)")).toHaveValue("900");
  });

  it('says what is due at the amount, and keeps what was typed (spec "More than is due")', async () => {
    const page = show();
    const sheet = await page.openPayment();
    await type(page, "Amount (ETB)", "5000");
    await page.press("Record payment");
    const amount = sheet.getByLabelText("Amount (ETB)");
    await waitFor(() =>
      expect(amount).toHaveAccessibleDescription("The folio has 3,500.00 ETB due"),
    );
    expect(amount).toHaveValue("5000");
  });

  it('says to ask the cashier while no day is open (spec "Day not open")', async () => {
    const page = show(folioOf(), IN_104, ({ state }) => (state.dayOpen = false));
    const sheet = await page.openPayment();
    await page.press("Record payment");
    expect(await sheet.findByText("The day has not been opened yet. Ask the cashier.")).toHaveRole(
      "alert",
    );
  });

  it("takes a card by its POS reference, with a reason once the API asks for one", async () => {
    const page = show(folioOf(), IN_104, ({ state }) => (state.cardProvider = true));
    const sheet = await page.openPayment();
    await page.user.click(sheet.getByRole("radio", { name: "Card" }));
    await page.press("Type the POS reference");
    expect(sheet.getByLabelText("POS approval reference")).toHaveFocus();
    await page.user.keyboard("APP-7");
    await page.press("Record payment");
    await waitFor(() =>
      expect(sheet.getByLabelText("Why is it typed in?")).toHaveAccessibleDescription(
        "Card is charged through the provider. Say why it is typed in instead",
      ),
    );
    await type(page, "Why is it typed in?", "Form would not open");
    await page.press("Record payment");
    expect(await screen.findByText("3,500.00 ETB taken by Card.")).toBeVisible();
    expect(page.payments.at(-1)!.body).toEqual({
      entry: "pos",
      method: "card",
      reference: "APP-7",
      reason: "Form would not open",
      amount: 350_000,
    });
  });

  it("sends only the very same request again after no answer, also once the sheet was closed", async () => {
    const page = show(folioOf({ lines: [lineOf("line-1"), lineOf("line-2")] }));
    let sheet = await page.openPayment();
    await type(page, "Amount (ETB)", "1000");
    page.state.next = "lost";
    await page.press("Record payment");
    expect(await sheet.findByText(/^No answer came/)).toHaveRole("alert");
    await page.user.type(sheet.getByLabelText("Amount (ETB)"), "9");
    await page.user.click(sheet.getByRole("radio", { name: "Enter by hand" }));
    await page.press("Close");
    await sheetGone();

    sheet = await page.openPayment();
    expect(sheet.getByLabelText("Amount (ETB)")).toHaveValue("1000");
    expect(sheet.getByRole("radio", { name: "Cash" })).toBeChecked();
    await page.press("Try again");
    expect(await screen.findByText("1,000.00 ETB taken by Cash.")).toBeVisible();
    const [first, second] = page.payments;
    expect(second).toEqual(first);
    // Taken once.
    expect(page.state.folio!.balance).toBe(600_000);
    await sheetGone();
    // The next one is a new request.
    await page.openPayment();
    await type(page, "Amount (ETB)", "1000");
    await page.press("Record payment");
    await waitFor(() => expect(page.payments).toHaveLength(3));
    expect(page.payments[2]!.key).not.toBe(first!.key);
  });

  it("has nothing to take once nothing is due", async () => {
    const paid = lineOf("line-2", { kind: "payment", description: "Cash", amount: -350_000 });
    const { section } = show(folioOf({ lines: [lineOf("line-1"), paid] }));
    expect(await section()).toHaveTextContent("Balance due 0.00 ETB");
    expect(screen.queryByRole("button", { name: "Take a payment" })).not.toBeInTheDocument();
  });

  it("says so when the folio is closed meanwhile", async () => {
    const page = show();
    const sheet = await page.openPayment();
    page.state.folio = folioOf({ status: "closed" });
    await page.press("Record payment");
    expect(await sheet.findByText(/^The folio is closed/)).toHaveRole("alert");
    expect(sheet.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
  });
});

describe("charging the guest", () => {
  const charge = async (page: ReturnType<typeof show>) => {
    const sheet = await page.openPayment();
    await page.user.click(sheet.getByRole("radio", { name: "Telebirr" }));
    await type(page, "Guest's phone number", "0911234568");
    await page.press("Charge");
    return sheet;
  };
  const WAITS = { name: "Waiting for guest to approve" };

  it('waits for the guest, then shows the payment (spec "Telebirr on the folio")', async () => {
    const page = show();
    const sheet = await charge(page);
    expect(await sheet.findByRole("heading", WAITS)).toHaveFocus();
    expect(sheet.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    expect(page.started).toEqual([
      {
        body: { method: "telebirr", phone: "0911234568", amount: 350_000 },
        key: expect.any(String),
      },
    ]);
    page.settle("charge-1", { status: "succeeded" });
    await page.refresh();
    expect(
      await screen.findByText("3,500.00 ETB paid by Telebirr. Reference SIM-charge-1."),
    ).toHaveRole("status");
    await sheetGone();
    expect(await page.section()).toHaveTextContent("Balance due 0.00 ETB");
  });

  it("picks up one started elsewhere, and says on the page what became of it", async () => {
    const page = show(folioOf(), IN_104, (api) =>
      api.charge({ method: "cbe_birr", phone: "0912345999", amount: 100_000 }),
    );
    expect(await page.section()).toHaveTextContent(
      "Waiting for the guest: 1,000.00 ETB by CBE Birr.",
    );
    const sheet = await page.openPayment("See the charge");
    await sheet.findByRole("heading", WAITS);
    await page.press("Close");
    await sheetGone();
    page.settle("charge-1", { status: "declined", failure: "declined_by_guest" });
    await page.refresh();
    expect(
      await screen.findByText("Declined by guest. 1,000.00 ETB by CBE Birr was not taken."),
    ).toHaveRole("alert");
    // Another try is for the same amount, by the same method.
    const again = await page.openPayment();
    expect(again.getByRole("radio", { name: "CBE Birr" })).toBeChecked();
    expect(again.getByLabelText("Amount (ETB)")).toHaveValue("1000");
  });

  it("is tried again as a new request, or paid another way", async () => {
    const page = show();
    const sheet = await charge(page);
    await sheet.findByRole("heading", WAITS);
    page.settle("charge-1", { status: "declined", failure: "declined_by_guest" });
    await page.refresh();
    const why = (await sheet.findByText("Declined by guest")).closest("[role=alert]");
    expect(why).toHaveTextContent("The folio is still due");
    await page.press("Try again");
    await sheet.findByRole("heading", WAITS);
    expect(page.started[1]!.body).toEqual(page.started[0]!.body);
    expect(page.started[1]!.key).not.toBe(page.started[0]!.key);

    await page.press("Cancel the charge");
    expect(await sheet.findByText("The charge was cancelled. Nothing was taken.")).toBeVisible();
    await page.user.click(await sheet.findByRole("radio", { name: "Cash" }));
    await page.press("Record payment");
    expect(await screen.findByText("3,500.00 ETB taken by Cash.")).toBeVisible();
  });

  it("starts one charge when the first answer was lost", async () => {
    const page = show();
    page.state.next = "unmade";
    const sheet = await charge(page);
    expect(await sheet.findByText(/^No answer came/)).toBeVisible();
    expect(sheet.getByLabelText("Guest's phone number")).toHaveAttribute("readonly");
    await page.press("Try again");
    await sheet.findByRole("heading", WAITS);
    expect(page.started[1]).toEqual(page.started[0]);
    expect(page.charges).toHaveLength(1);
  });

  it("offers the same method by hand when there is no provider", async () => {
    const page = show(folioOf(), IN_104, ({ state }) => (state.provider = "off"));
    const sheet = await charge(page);
    expect(await sheet.findByText(/^Mobile payment is not available now/)).toBeVisible();
    await page.press("Enter Telebirr by hand");
    expect(sheet.getByLabelText("Reference")).toHaveFocus();
    await page.user.keyboard("TB-1");
    await type(page, "Why by hand?", "Provider down");
    await page.press("Record payment");
    expect(await screen.findByText("3,500.00 ETB taken by Telebirr.")).toBeVisible();
    expect(page.payments[0]!.body).toMatchObject({ entry: "manual", method: "telebirr" });
  });
});

describe("reversing a line", () => {
  const NIGHT = "Night of 30 Dec · Deluxe Double";
  const BAR = "T2 · part 1 of 2";
  const both = () => folioOf({ lines: [lineOf("line-1"), barBill] });

  it('adds a reversal with a reason, and the line stays (spec "Wrong charge")', async () => {
    const page = show(both());
    const sheet = await page.openReverse(BAR);
    expect(sheet.getByText(`${BAR}, 900.00 ETB`)).toBeVisible();
    await page.press("Reverse the line");
    const reason = sheet.getByLabelText("Why is it reversed?");
    expect(reason).toHaveAccessibleDescription("Say why the line is reversed");
    expect(reason).toHaveFocus();
    await page.user.type(reason, "Wrong room");
    await page.press("Reverse the line");

    expect(await screen.findByText(`Reversed: ${BAR}.`, { selector: "output" })).toBeVisible();
    await sheetGone();
    const section = await page.section();
    expect(screen.getByText("Balance due").parentElement).toHaveFocus();
    const items = within(section).getAllByRole("listitem");
    expect(items[1]).toHaveTextContent(`${BAR} Reversed`);
    expect(items[2]).toHaveTextContent(`Reversed: ${BAR} -900.00 ETB`);
    expect(items[2]).toHaveTextContent("Reason: Wrong room");
    expect(section).toHaveTextContent("Balance due 3,500.00 ETB");
    expect(page.reversals).toEqual([
      { body: { lineId: "line-bar", reason: "Wrong room" }, key: expect.any(String) },
    ]);
  });

  it('moves a charged bill to the right room (spec "Move a charge to the right room")', async () => {
    const page = show(both());
    const sheet = await page.openReverse(BAR);
    const room = await sheet.findByRole("combobox");
    expect(
      within(room)
        .getAllByRole("option")
        .map((one) => one.textContent),
    ).toEqual(["None, only reverse it", "Room 201"]);
    await page.user.selectOptions(room, "Room 201");
    await type(page, "Why is it reversed?", "Wrong room");
    await type(page, "Surname of the guest in room 201", "Tadesse");
    await page.press("Move to room 201");
    const surname = sheet.getByLabelText("Surname of the guest in room 201");
    await waitFor(() =>
      expect(surname).toHaveAccessibleDescription(
        "That surname does not match the guest in this room.",
      ),
    );
    expect(surname).toHaveValue("Tadesse");
    await type(page, "Surname of the guest in room 201", "bekele");
    await page.press("Move to room 201");
    expect(await screen.findByText(`Moved to room 201: ${BAR}.`)).toBeVisible();
    expect(page.reversals.at(-1)!.body).toMatchObject({
      moveTo: { roomId: refOf("201").id, surname: "bekele" },
    });
  });

  it("says at the room that its guest has left", async () => {
    const page = show(both(), IN_104, ({ state }) => (state.surnames = {}));
    const sheet = await page.openReverse(BAR);
    const room = await sheet.findByRole("combobox");
    await page.user.selectOptions(room, "Room 201");
    await type(page, "Why is it reversed?", "Wrong room");
    await type(page, "Surname of the guest in room 201", "Bekele");
    await page.press("Move to room 201");
    await waitFor(() =>
      expect(room).toHaveAccessibleDescription("No guest is checked in to that room"),
    );
  });

  it('only reverses a night, and not one that is paid (spec "Reversal leaves the guest owed money")', async () => {
    const paid = lineOf("line-2", { kind: "payment", description: "Cash", amount: -350_000 });
    const page = show(folioOf({ lines: [lineOf("line-1"), paid] }));
    const sheet = await page.openReverse(NIGHT);
    expect(sheet.queryByRole("combobox")).not.toBeInTheDocument();
    await type(page, "Why is it reversed?", "Free night");
    await page.press("Reverse the line");
    expect(await sheet.findByText("Reversing it would leave the guest owed money")).toHaveRole(
      "alert",
    );
    expect(sheet.getByLabelText("Why is it reversed?")).toHaveValue("Free night");
  });

  it("shows that it went through although no answer came", async () => {
    const page = show(both());
    const sheet = await page.openReverse(BAR);
    await type(page, "Why is it reversed?", "Wrong room");
    page.state.next = "lost";
    await page.press("Reverse the line");
    expect(await sheet.findByText("The line has been reversed already.")).toHaveRole("alert");
    expect(sheet.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});
