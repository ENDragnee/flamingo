import type { BookingWithContact, Folio } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createCheckOutApi } from "../testing/check-out-api";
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
  rooms: [roomOf("104", { ...refOf("104"), ...occupiedBy("Ahmed Ali") })],
});
const PAID = lineOf("line-paid", { kind: "payment", description: "Cash", amount: -350_000 });
const settled = () => folioOf({ lines: [lineOf("line-1"), PAID] });
const LATER_NIGHT = lineOf("line-late", { description: "Night of 31 Dec · Deluxe Double" });

function show({
  folio = folioOf(),
  booking = IN_104,
  seesFolio = true,
}: { folio?: Folio; booking?: BookingWithContact; seesFolio?: boolean } = {}) {
  const folioApi = createFolioApi(folio);
  const desk = createFrontDeskApi({ booking, board: BOARD });
  const checkOut = createCheckOutApi(folioApi, desk);
  server.use(...checkOut.handlers, ...folioApi.handlers, ...desk.handlers);
  const { queryClient } = renderWithProviders(
    <Booking
      id={booking.id}
      staffId={ME}
      {...(seesFolio && { folio: { timeZone: "Africa/Addis_Ababa" } })}
    />,
  );
  const user = userEvent.setup();
  const press = (name: string) => user.click(screen.getByRole("button", { name }));
  return {
    folioApi,
    desk: desk.state as { booking: BookingWithContact },
    checkOut,
    user,
    press,
    open: async () => {
      await user.click(await screen.findByRole("button", { name: "Check out" }));
      return within(await screen.findByRole("dialog", { name: "Check out" }));
    },
    /** What a live signal does. */
    refresh: () => queryClient.invalidateQueries(),
  };
}

type Sheet = ReturnType<typeof within>;
const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const noCheckOut = (sheet: Sheet) =>
  expect(sheet.queryByRole("button", { name: "Check out" })).not.toBeInTheDocument();
const canCheckOut = (sheet: Sheet) => sheet.findByRole("button", { name: "Check out" });

describe("checking out", () => {
  it('is closed until the balance is paid (spec "Balance due")', async () => {
    const page = show();
    const sheet = await page.open();
    expect(await sheet.findByRole("list", { name: "Folio lines" })).toHaveTextContent(
      "Night of 30 Dec · Deluxe Double 3,500.00 ETB",
    );
    expect(sheet.getByText("Balance due").parentElement).toHaveTextContent("3,500.00 ETB");
    const methods = sheet.getByRole("group", { name: "Take payment of 3,500.00 ETB by" });
    expect(
      within(methods)
        .getAllByRole("radio")
        .map((one) => one.closest("label")?.textContent),
    ).toEqual(["Cash", "Telebirr", "CBE Birr", "Card", "Enter by hand"]);
    // Correcting lines stays on the page.
    expect(sheet.queryByRole("button", { name: /^Reverse/ })).not.toBeInTheDocument();
    noCheckOut(sheet);

    await page.press("Record payment");
    expect(await sheet.findByText("3,500.00 ETB taken by Cash.")).toHaveRole("status");
    await canCheckOut(sheet);
    expect(sheet.queryByRole("group")).not.toBeInTheDocument();
    expect(page.checkOut.sent).toEqual([]);
  });

  it('is open once CBE Birr confirms the balance, with its reference (EPIC-04 spec "Check-out by CBE Birr")', async () => {
    const page = show({ folio: folioOf({ lines: [lineOf("line-1"), LATER_NIGHT] }) });
    const sheet = await page.open();
    await page.user.click(await sheet.findByRole("radio", { name: "CBE Birr" }));
    await page.user.type(sheet.getByLabelText("Guest's phone number"), "0911234568");
    await page.press("Charge");
    await sheet.findByRole("heading", { name: "Waiting for guest to approve" });
    expect(page.folioApi.started.map(({ body }) => body)).toEqual([
      { method: "cbe_birr", phone: "0911234568", amount: 700_000 },
    ]);
    noCheckOut(sheet);
    const balance = () => sheet.getByText("Balance due").parentElement;
    expect(balance()).toHaveTextContent("7,000.00 ETB");

    const code = await sheet.findByLabelText("Code from the guest");
    await page.user.type(code, "111111");
    await page.press("Confirm the code");
    await waitFor(() => expect(code).toHaveAccessibleDescription(/That code is not right/));
    noCheckOut(sheet);
    await page.user.clear(code);
    await page.user.type(code, "123456");
    await page.press("Confirm the code");

    expect(
      await sheet.findByText("7,000.00 ETB paid by CBE Birr. Reference SIM-charge-1."),
    ).toHaveRole("status");
    await canCheckOut(sheet);
    expect(balance()).toHaveTextContent("Balance due 0.00 ETB");
    expect(sheet.getByRole("list", { name: "Folio lines" })).toHaveTextContent(
      "CBE Birr -7,000.00 ETB",
    );
  });

  it('closes the folio and says so (spec "Settled folio")', async () => {
    const page = show({ folio: settled() });
    const sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");

    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toHaveRole("status");
    await sheetGone();
    const booking = screen.getByRole("region", { name: "Booking" });
    expect(booking).toHaveTextContent("Checked out");
    expect(booking).toHaveFocus();
    const folio = screen.getByRole("region", { name: "Folio" });
    expect(folio).toHaveTextContent("FolioClosed");
    expect(within(folio).getAllByRole("listitem")).toHaveLength(2);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(page.checkOut.sent).toEqual([{ body: { version: 0 }, key: expect.any(String) }]);
  });

  it('shows the shorter stay of a guest who leaves early (spec "Early departure")', async () => {
    const page = show({ folio: settled() });
    page.checkOut.state.leavesOn = "2026-12-31";
    const sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");
    expect(
      await screen.findByText(/The stay ends on Thu 31 Dec instead of Fri 1 Jan/),
    ).toBeVisible();
    expect(screen.getByRole("region", { name: "Booking" })).toHaveTextContent(
      "Wed 30 Dec 2026 to Thu 31 Dec 2026, 1 night",
    );
  });

  it("asks again before it takes the rest of a part payment", async () => {
    const page = show({ folio: folioOf({ lines: [lineOf("line-1"), barBill] }) });
    const sheet = await page.open();
    const amount = await sheet.findByLabelText("Amount (ETB)");
    await page.user.clear(amount);
    await page.user.type(amount, "3500");
    await page.press("Record payment");
    await sheet.findByText("3,500.00 ETB taken by Cash.");
    expect(sheet.queryByRole("button", { name: "Record payment" })).not.toBeInTheDocument();
    noCheckOut(sheet);
    await page.press("Take payment of 900.00 ETB");
    expect(sheet.getByLabelText("Amount (ETB)")).toHaveValue("900");
    await page.press("Record payment");
    await canCheckOut(sheet);
    expect(page.folioApi.payments.map(({ body }) => body.amount)).toEqual([350_000, 90_000]);
  });

  it("is there only for a guest who is in", async () => {
    show({ booking: detailsOf() });
    await screen.findByRole("region", { name: "Booking" });
    expect(screen.queryByRole("button", { name: "Check out" })).not.toBeInTheDocument();
  });
});

describe("a check-out that is refused", () => {
  it("shows the night that was due after all, and goes on once it is paid", async () => {
    const page = show({ folio: settled() });
    page.checkOut.state.dueNight = LATER_NIGHT;
    const sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");
    expect(await sheet.findByText(/^Not checked out: the folio had 3,500.00 ETB due/)).toHaveRole(
      "alert",
    );
    expect(sheet.getByRole("list", { name: "Folio lines" })).toHaveTextContent("Night of 31 Dec");
    noCheckOut(sheet);
    await page.press("Record payment");
    await canCheckOut(sheet);
    expect(sheet.queryByText(/^Not checked out/)).not.toBeInTheDocument();
    await page.press("Check out");
    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toBeVisible();
    expect(page.checkOut.sent[1]!.key).not.toBe(page.checkOut.sent[0]!.key);
  });

  it("is a new request once the folio changed, also when the refusal itself was lost", async () => {
    const page = show({ folio: settled() });
    Object.assign(page.checkOut.state, { dueNight: LATER_NIGHT, next: "lost" });
    const sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");
    await sheet.findByText(/^No answer came, so the guest may be checked out/);
    await page.press("Record payment");
    await canCheckOut(sheet);
    await page.press("Check out");
    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toBeVisible();
  });

  it('follows a charge that waits, and opens once it is paid (spec "Charge still waiting")', async () => {
    const page = show({ folio: settled() });
    const sheet = await page.open();
    await canCheckOut(sheet);
    // Another device posts a night and charges the guest for it.
    page.folioApi.state.folio = folioOf({ lines: [lineOf("line-1")] });
    page.folioApi.charge({ method: "telebirr", phone: "0911234568", amount: 350_000 });
    await page.refresh();
    expect(
      await sheet.findByRole("heading", { name: "Waiting for guest to approve" }),
    ).toBeVisible();
    noCheckOut(sheet);
    page.folioApi.settle("charge-1", { status: "succeeded" });
    await page.refresh();
    expect(await sheet.findByText(/^3,500.00 ETB paid by Telebirr/)).toBeVisible();
    await canCheckOut(sheet);
  });

  it("says that a charge was started meanwhile, and shows it", async () => {
    const page = show({ folio: settled() });
    const sheet = await page.open();
    await canCheckOut(sheet);
    page.folioApi.charge({ method: "telebirr", phone: "0911234568", amount: 100_000 });
    await page.press("Check out");
    expect(
      await sheet.findByText(/^Not checked out: a charge of 1,000.00 ETB by Telebirr/),
    ).toHaveRole("alert");
    expect(sheet.getByRole("heading", { name: "Waiting for guest to approve" })).toBeVisible();
    noCheckOut(sheet);
  });

  it("goes again with the booking as it is now after someone else changed it", async () => {
    const page = show({ folio: settled() });
    const sheet = await page.open();
    await canCheckOut(sheet);
    page.desk.booking = { ...page.desk.booking, version: 4 };
    await page.press("Check out");
    expect(await sheet.findByText(/^Someone else changed this booking/)).toHaveRole("alert");
    await page.press("Check out");
    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toBeVisible();
    expect(page.checkOut.sent.map(({ body }) => body.version)).toEqual([0, 4]);
  });

  it("says so when someone else checked the guest out first", async () => {
    const page = show({ folio: settled() });
    const sheet = await page.open();
    await canCheckOut(sheet);
    page.desk.booking = { ...page.desk.booking, status: "checked_out", version: 1 };
    await page.press("Check out");
    expect(await sheet.findByText("Ahmed Ali is checked out already.")).toHaveRole("status");
    expect(sheet.queryByRole("alert")).not.toBeInTheDocument();
    noCheckOut(sheet);
  });
});

describe("a check-out with no answer", () => {
  it("does not look like a failure when the guest is out", async () => {
    const page = show({ folio: settled() });
    page.checkOut.state.next = "lost";
    const sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");
    expect(await sheet.findByText("No answer came, but Ahmed Ali is checked out.")).toHaveRole(
      "status",
    );
    expect(sheet.queryByRole("alert")).not.toBeInTheDocument();
    await page.user.click(sheet.getAllByRole("button", { name: "Close" }).at(-1)!);
    await sheetGone();
    expect(screen.getByRole("region", { name: "Booking" })).toHaveFocus();
  });

  it("goes again under the same key, also once the sheet was closed", async () => {
    const page = show({ folio: settled() });
    page.checkOut.state.next = "unmade";
    let sheet = await page.open();
    await canCheckOut(sheet);
    await page.press("Check out");
    expect(await sheet.findByText(/^No answer came, so the guest may be checked out/)).toHaveRole(
      "alert",
    );
    await page.press("Close");
    await sheetGone();
    sheet = await page.open();
    await page.press("Try again");
    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toBeVisible();
    expect(page.checkOut.sent[1]).toEqual(page.checkOut.sent[0]);
  });
});

describe("payments on the check-out sheet", () => {
  it("says to ask the cashier while no day is open", async () => {
    const page = show();
    page.folioApi.state.dayOpen = false;
    const sheet = await page.open();
    await sheet.findByLabelText("Amount (ETB)");
    await page.press("Record payment");
    expect(await sheet.findByText("The day has not been opened yet. Ask the cashier.")).toHaveRole(
      "alert",
    );
    noCheckOut(sheet);
  });

  it("keeps a payment with no answer locked in both sheets", async () => {
    const page = show();
    page.folioApi.state.next = "lost";
    await page.user.click(await screen.findByRole("button", { name: "Take a payment" }));
    const payment = within(await screen.findByRole("dialog", { name: "Take a payment" }));
    await page.press("Record payment");
    await payment.findByText(/^No answer came/);
    await page.press("Close");
    await sheetGone();

    const sheet = await page.open();
    // It was taken, but only the same request says so.
    noCheckOut(sheet);
    await page.press("Try again");
    await canCheckOut(sheet);
    const [first, second] = page.folioApi.payments;
    expect(second).toEqual(first);
  });
});

describe("without the permission to see folios", () => {
  it("checks out a settled guest, and says who can take what is due", async () => {
    const page = show({ seesFolio: false });
    const sheet = await page.open();
    expect(sheet.getByText(/^You can't see this guest's folio/)).toBeVisible();
    await page.press("Check out");
    expect(
      await sheet.findByText(/Someone who takes folio payments has to settle it first/),
    ).toHaveRole("alert");
    expect(sheet.queryByRole("list")).not.toBeInTheDocument();

    page.folioApi.state.folio = settled();
    await page.press("Check out");
    expect(await screen.findByText("Checked Ahmed Ali out of room 104.")).toBeVisible();
    expect(screen.queryByRole("region", { name: "Folio" })).not.toBeInTheDocument();
  });
});
