import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { billOf, createPaymentHandlers, partOf } from "../testing/payment-api";
import { OpenBills } from "./open-bills.client";
import { TakePayment } from "./take-payment.client";

const SWITCHED_OFF = /^Charge to room is switched off now\./;

async function open(payment: Parameters<typeof billOf>[0] = {}, chargesRooms = true) {
  const api = createPaymentHandlers(billOf(payment));
  server.use(...api.handlers);
  renderWithProviders(
    <TakePayment
      billId="bill-1"
      timeZone="Africa/Addis_Ababa"
      approves={false}
      payable
      chargesRooms={chargesRooms}
    />,
  );
  const user = userEvent.setup();
  const openSheet = async () => {
    await user.click(screen.getByRole("button", { name: "Take payment" }));
    return screen.findByRole("dialog", { name: "Take payment, Table 4" });
  };
  const sheet = await openSheet();
  const view = within(sheet);
  await view.findByRole("radio", { name: "Cash" });
  const surname = () => view.getByRole("textbox", { name: "Guest's surname" });
  return {
    ...api,
    user,
    sheet,
    view,
    openSheet,
    surname,
    choose: () => user.click(view.getByRole("radio", { name: "Charge to room" })),
    /** Picks a room and types the surname, then sends it. */
    chargeRoom: async (number: string, name: string) => {
      await user.selectOptions(await view.findByRole("combobox", { name: "Room" }), number);
      await user.clear(surname());
      await user.type(surname(), name);
      await user.click(view.getByRole("button", { name: `Charge room ${number}` }));
    },
  };
}

describe("Charge to room", () => {
  it('lists only the rooms the API gives, by number (spec "Room not occupied")', async () => {
    const { view, inn, choose } = await open();
    expect(inn.reads).toBe(0);
    await choose();
    const room = await view.findByRole("combobox", { name: "Room" });
    expect(within(room).getAllByRole("option")).toHaveLength(3);
    expect(room).toHaveTextContent("Choose a room104201");
    expect(inn.reads).toBe(1);
  });

  it("charges the room with the tip, and says which room", async () => {
    const { view, sheet, roomCharges, received, user, choose, chargeRoom } = await open();
    await choose();
    await user.type(await view.findByRole("textbox", { name: "Tip (ETB), optional" }), "100");
    expect(sheet).toHaveTextContent("To charge to the room1,200.00 ETB");
    await chargeRoom("104", "ALI");
    expect(
      await view.findByText("1,200.00 ETB charged to room 104, with a 100.00 ETB tip."),
    ).toBeVisible();
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(sheet).toHaveTextContent("Paid by Room");
    expect(roomCharges).toEqual([
      {
        partId: "part-1",
        body: { roomId: "room-104", surname: "ALI", tip: 10_000 },
        key: expect.any(String),
      },
    ]);
    expect(received).toEqual([]);
  });

  it("asks for the room and the surname before anything is sent", async () => {
    const { view, surname, roomCharges, user, choose } = await open();
    await choose();
    const room = await view.findByRole("combobox", { name: "Room" });
    await user.click(view.getByRole("button", { name: "Charge the room" }));
    expect(room).toHaveAccessibleDescription("Choose a room");
    expect(room).toHaveFocus();
    expect(surname()).toHaveAccessibleDescription("Enter the guest's surname");
    expect(roomCharges).toEqual([]);
  });

  it('keeps what was typed after a wrong surname (spec "Wrong surname")', async () => {
    const { view, bills, surname, roomCharges, choose, chargeRoom } = await open();
    await choose();
    await chargeRoom("104", "Tadesse");
    await waitFor(() =>
      expect(surname()).toHaveAccessibleDescription(
        "That surname does not match the guest in this room.",
      ),
    );
    expect(surname()).toHaveValue("Tadesse");
    expect(view.getByRole("combobox", { name: "Room" })).toHaveValue("room-104");
    expect(bills[0]!.paid).toBe(0);

    await waitFor(() =>
      expect(view.getByRole("button", { name: "Charge room 104" })).toBeVisible(),
    );
    await chargeRoom("104", "Ali");
    expect(await view.findByText("1,100.00 ETB charged to room 104.")).toBeVisible();
    // The first was answered, so this is a new request.
    expect(new Set(roomCharges.map(({ key }) => key)).size).toBe(2);
  });

  it("says for how long a room is refused, until another one is picked", async () => {
    const { view, inn, user, choose, chargeRoom } = await open();
    inn.blocked["room-104"] = 720;
    await choose();
    await chargeRoom("104", "Ali");
    const room = view.getByRole("combobox", { name: "Room" });
    await waitFor(() =>
      expect(room).toHaveAccessibleDescription(
        "Too many wrong surnames. This room can't be charged for 12 minutes.",
      ),
    );
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Charge room 104" })).toBeVisible(),
    );
    await user.selectOptions(room, "201");
    expect(room).not.toHaveAccessibleDescription();
  });

  it("reads the rooms again when the guest has just checked out", async () => {
    const { view, inn, choose, chargeRoom } = await open();
    await choose();
    const room = await view.findByRole("combobox", { name: "Room" });
    inn.rooms = inn.rooms.filter(({ number }) => number !== "104");
    await chargeRoom("104", "Ali");
    await waitFor(() => expect(room).toHaveTextContent("Choose a room201"));
    expect(room).not.toHaveTextContent("104");
    expect(room).toHaveValue("");
    expect(room).toHaveAccessibleDescription(
      "No guest is checked in to that room any more. Choose another room.",
    );
  });

  it("says when there is no room to charge, and takes another payment", async () => {
    const { view, inn, received, user, choose } = await open();
    inn.rooms = [];
    await choose();
    expect(await view.findByText(/^No room has a checked-in guest now/)).toBeVisible();
    expect(view.queryByRole("textbox")).not.toBeInTheDocument();
    expect(view.getByRole("radio", { name: "Charge to room" })).toHaveFocus();
    await user.click(view.getByRole("radio", { name: "Cash" }));
    expect(view.getByRole("radio", { name: "Cash" })).toHaveFocus();
    await user.click(view.getByRole("button", { name: "Record payment" }));
    expect(await view.findByText("1,100.00 ETB taken by Cash.")).toBeVisible();
    expect(received).toHaveLength(1);
  });

  it("says when the rooms can't be read", async () => {
    const { view, choose } = await open();
    server.use(
      http.get("*/api/v1/inn/rooms/chargeable", () => HttpResponse.json(null, { status: 500 })),
    );
    await choose();
    // It asks once more first.
    expect(
      await view.findByText(/^Couldn't load the rooms\./, {}, { timeout: 4_000 }),
    ).toBeVisible();
  });

  it('charges one part, and the other is paid in cash (spec "Split bill with room charge")', async () => {
    const parts = [partOf(1, 60_000), partOf(2, 50_000)];
    const { view, sheet, roomCharges, received, user, choose, chargeRoom } = await open({ parts });
    await choose();
    await chargeRoom("104", "Ali");
    expect(await view.findByText("600.00 ETB charged to room 104.")).toBeVisible();
    expect(sheet).toHaveTextContent("Part 1 of 2 600.00 ETB Paid");
    expect(await view.findByRole("heading", { name: "Pay part 2" })).toBeVisible();
    expect(view.getByRole("radio", { name: "Cash" })).toBeChecked();
    await waitFor(() => expect(view.getByRole("button", { name: "Record payment" })).toBeVisible());
    await user.click(view.getByRole("button", { name: "Record payment" }));
    expect(await view.findByText("This bill is paid and closed.")).toBeVisible();
    expect(roomCharges.map(({ partId }) => partId)).toEqual(["part-1"]);
    expect(received.map(({ partId }) => partId)).toEqual(["part-2"]);
  });

  it("sends a charge that got no answer again under the same key", async () => {
    const { view, next, roomCharges, user, choose, chargeRoom } = await open();
    await choose();
    next.answer = "unmade";
    await chargeRoom("104", "Ali");
    expect(await view.findByText(/Can't reach the server/)).toBeVisible();
    await user.click(await view.findByRole("button", { name: "Charge room 104" }));
    expect(await view.findByText("1,100.00 ETB charged to room 104.")).toBeVisible();
    expect(roomCharges).toHaveLength(2);
    expect(new Set(roomCharges.map(({ key }) => key)).size).toBe(1);
  });

  it("says so when a charge to the guest's phone was started meanwhile", async () => {
    const { view, charge, roomCharges, choose, chargeRoom } = await open();
    await choose();
    await view.findByRole("combobox", { name: "Room" });
    charge("part-1", { method: "telebirr", phone: "0911223344" });
    await chargeRoom("104", "Ali");
    expect(
      await view.findByText("A charge is waiting for the guest on this part. Cancel it first"),
    ).toBeVisible();
    expect(await view.findByText("Waiting for guest to approve")).toBeVisible();
    expect(roomCharges).toHaveLength(1);
  });
});

describe("Charge to room, switched off", () => {
  it('is not offered (spec "Inn switched off")', async () => {
    const { view, inn } = await open({}, false);
    expect(view.queryByRole("radio", { name: "Charge to room" })).not.toBeInTheDocument();
    expect(view.getByRole("radio", { name: "Enter by hand" })).toBeVisible();
    expect(inn.reads).toBe(0);
  });

  it("goes once a charge is refused for it, with nothing to tap twice", async () => {
    const { view, sheet, inn, received, user, openSheet, choose, chargeRoom } = await open();
    await choose();
    await view.findByRole("combobox", { name: "Room" });
    inn.on = false;
    await chargeRoom("104", "Ali");
    const note = await view.findByText(SWITCHED_OFF);
    expect(note).toHaveFocus();
    expect(view.queryByRole("radio", { name: "Charge to room" })).not.toBeInTheDocument();
    expect(view.queryByRole("button", { name: /Charge|Record/ })).not.toBeInTheDocument();

    // It stays gone while another way is chosen, which can be used at once.
    await user.click(view.getByRole("radio", { name: "Cash" }));
    expect(sheet).not.toHaveTextContent("switched off");
    expect(view.queryByRole("radio", { name: "Charge to room" })).not.toBeInTheDocument();
    expect(view.getByRole("button", { name: "Record payment" })).toBeVisible();
    expect(received).toEqual([]);

    // Opened again it asks anew: the inn may be on by now.
    inn.on = true;
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Record payment" })).toHaveAttribute(
        "aria-disabled",
        "false",
      ),
    );
    await user.click(view.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    const again = within(await openSheet());
    await user.click(await again.findByRole("radio", { name: "Charge to room" }));
    expect(await again.findByRole("combobox", { name: "Room" })).toBeVisible();
  });

  it("goes when the rooms are refused for it", async () => {
    const { view, inn, choose } = await open();
    inn.on = false;
    await choose();
    expect(await view.findByText(SWITCHED_OFF)).toHaveFocus();
    expect(view.queryByRole("radio", { name: "Charge to room" })).not.toBeInTheDocument();
  });
});

describe("Charge to room on the cashier's screen", () => {
  it("is offered on an open bill", async () => {
    server.use(...createPaymentHandlers().handlers);
    renderWithProviders(<OpenBills timeZone="Africa/Addis_Ababa" chargesRooms />);
    await userEvent.click(await screen.findByRole("button", { name: "Take payment Table 4" }));
    expect(await screen.findByRole("radio", { name: "Charge to room" })).toBeVisible();
  });
});
