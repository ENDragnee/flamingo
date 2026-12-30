import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { refuse } from "@/shared/testing/refusals";
import {
  boardOf,
  createFrontDeskApi,
  detailsOf,
  DOUBLE,
  freeOf,
  ME,
  refOf,
  roomOf,
  TWIN,
} from "../testing/front-desk-api";
import { Booking } from "./booking.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const DEPARTURE = "*/api/v1/inn/bookings/:id/departure";
const MOVE = "*/api/v1/inn/bookings/:id/move";
/** In room 104 from Wednesday 30 December to Friday 1 January. */
const IN_104 = detailsOf({ status: "checked_in", room: refOf("104"), version: 2 });
const BOARD = boardOf({ rooms: [roomOf("104", { ...refOf("104"), status: "occupied" })] });
/** Beside the guest's own type, full because of them, a Twin with 201 ready and 202 not. */
const TYPES = [
  freeOf({
    full: ["2026-12-30", "2026-12-31"],
    freeRooms: [
      { ...refOf("106"), status: "ready" },
      { ...refOf("105"), status: "dirty" },
    ],
  }),
  freeOf({
    roomType: TWIN,
    nightlyRate: 200_000,
    freeRooms: [
      { ...refOf("201"), status: "ready" },
      { ...refOf("202"), status: "cleaning" },
    ],
  }),
];

async function open(booking = IN_104, inn: Parameters<typeof createFrontDeskApi>[0] = {}) {
  const api = createFrontDeskApi({ booking, board: BOARD, types: TYPES, ...inn });
  server.use(...api.handlers);
  renderWithProviders(<Booking id={booking.id} staffId={ME} />);
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Change departure or move" }));
  const sheet = within(await screen.findByRole("dialog", { name: "Change departure or move" }));
  await sheet.findByLabelText("Room");
  return {
    ...api,
    user,
    sheet,
    room: () => sheet.getByLabelText("Room"),
    date: () => sheet.getByLabelText("Check-out"),
    leaveOn: (value: string) =>
      fireEvent.change(sheet.getByLabelText("Check-out"), { target: { value } }),
    roomsRead: () => sheet.findByRole("option", { name: "Room 201, Twin" }),
    press: (name: string) => user.click(sheet.getByRole("button", { name })),
  };
}

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
const details = () => screen.getByRole("region", { name: "Booking", hidden: true });

describe("Change departure", () => {
  it("keeps a guest longer in their room (Extend into a free night)", async () => {
    const { date, leaveOn, press, writes } = await open();
    expect(date()).toHaveValue("2027-01-01");
    expect(date()).toHaveAttribute("min", "2026-12-31");
    leaveOn("2027-01-02");
    await press("Save departure");
    expect(await screen.findByText("Ahmed Ali now stays until Sat 2 Jan.")).toHaveRole("status");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent("Sat 2 Jan 2027"));
    expect(writes.map(({ route, body }) => ({ route, body }))).toEqual([
      {
        route: "POST /inn/bookings/booking-1/departure",
        body: { checkOutDate: "2027-01-02", version: 2 },
      },
    ]);
  });

  it("offers a move when the room is booked after the stay (Room booked after the stay)", async () => {
    const { user, sheet, room, date, leaveOn, press, writes } = await open();
    server.use(
      http.post(DEPARTURE, () =>
        refuse(409, "conflict", "The room is booked on one of these nights", {
          reason: "room_booked",
          clash: { guestName: "Sara", checkInDate: "2027-01-01", checkOutDate: "2027-01-03" },
          moveTo: [
            { ...refOf("106"), roomType: DOUBLE },
            { ...refOf("201"), roomType: TWIN },
          ],
        }),
      ),
    );
    leaveOn("2027-01-02");
    await press("Save departure");
    await waitFor(() =>
      expect(room()).toHaveAccessibleDescription(
        "Room 104 is booked for Sara from Fri 1 Jan to Sun 3 Jan. The guest can stay longer in another room.",
      ),
    );
    const offers = within(sheet.getByRole("group", { name: "Rooms to move to" }));
    expect(offers.getAllByRole("button")).toHaveLength(2);
    await user.click(offers.getByRole("button", { name: "Move to room 106, Deluxe Double" }));
    expect(room()).toHaveFocus();
    expect(room()).toHaveValue(refOf("106").id);
    expect(date()).toHaveValue("2027-01-02");
    expect(sheet.queryByRole("group", { name: "Rooms to move to" })).not.toBeInTheDocument();
    // The same type, so there is no rate to choose.
    expect(sheet.queryByRole("radio")).not.toBeInTheDocument();
    await press("Move guest");

    expect(
      await screen.findByText(
        "Moved Ahmed Ali to room 106, until Sat 2 Jan. Room 104 needs cleaning.",
      ),
    ).toBeVisible();
    expect(writes.at(-1)).toMatchObject({
      route: "POST /inn/bookings/booking-1/move",
      body: { roomId: refOf("106").id, rate: "keep", checkOutDate: "2027-01-02", version: 2 },
    });
  });

  it.each([
    [
      { reason: "room_booked", moveTo: [] },
      "Room 104 is booked on a night of this stay. No other room is ready for the longer stay. Choose an earlier check-out.",
    ],
    [
      { reason: "no_room_free", nights: ["2027-01-01"] },
      "Every Deluxe Double is booked on Fri 1 Jan. Choose an earlier check-out, or a room of another type.",
    ],
  ])("says why it can't be %o and keeps the date", async (refused, text) => {
    const { room, date, leaveOn, press } = await open();
    server.use(http.post(DEPARTURE, () => refuse(409, "conflict", "Refused", refused)));
    leaveOn("2027-01-02");
    await press("Save departure");
    await waitFor(() => expect(room()).toHaveAccessibleDescription(text));
    expect(date()).toHaveValue("2027-01-02");
  });

  it("sends no date before the night in progress ends, and nothing when nothing changed", async () => {
    const { date, leaveOn, press, writes } = await open();
    leaveOn("2026-12-30");
    await press("Save departure");
    expect(date()).toHaveAccessibleDescription("Choose a date after Wed 30 Dec");
    expect(date()).toHaveFocus();
    leaveOn("2027-01-01");
    await press("Save departure");
    await sheetGone();
    expect(writes).toEqual([]);
  });

  it("says which night an overdue guest is charged at once", async () => {
    const { sheet, leaveOn } = await open(
      detailsOf({ ...IN_104, checkInDate: "2026-12-28", checkOutDate: "2026-12-30" }),
    );
    expect(sheet.getByText(/^Choose a later check-out to see the rooms/)).toBeVisible();
    leaveOn("2026-12-31");
    expect(sheet.getByText("The night of Wed 30 Dec will be charged at once.")).toBeVisible();
    expect(await sheet.findByRole("option", { name: "Room 201, Twin" })).toBeInTheDocument();
  });
});

describe("Move", () => {
  it("moves to a ready room of another type once the rate is chosen (Guest moves)", async () => {
    const { user, sheet, room, roomsRead, press, writes } = await open();
    await roomsRead();
    expect(
      within(room())
        .getAllByRole("option")
        .map(({ textContent }) => textContent),
    ).toEqual(["Stay in room 104", "Room 106, Deluxe Double", "Room 201, Twin"]);
    await user.selectOptions(room(), "Room 201, Twin");
    expect(sheet.getByText(/Room 104 goes to housekeeping/)).toBeVisible();
    await press("Move guest");
    expect(sheet.getByText("Choose the rate")).toBeVisible();
    expect(writes).toEqual([]);
    const keep = sheet.getByRole("radio", { name: /Keep the Deluxe Double rate/ });
    expect(keep).toHaveFocus();
    expect(keep.closest("label")).toHaveTextContent("3,500.00");
    expect(
      sheet.getByRole("radio", { name: /Take the Twin rate/ }).closest("label"),
    ).toHaveTextContent("2,000.00");
    await user.click(keep);
    await user.type(sheet.getByLabelText("Reason (optional)"), " Noise ");
    await press("Move guest");

    expect(
      await screen.findByText("Moved Ahmed Ali to room 201. Room 104 needs cleaning."),
    ).toHaveRole("status");
    await waitFor(() => expect(details()).toHaveTextContent("Room 201, booked as Deluxe Double"));
    expect(writes[0]!.body).toEqual({
      roomId: refOf("201").id,
      rate: "keep",
      reason: "Noise",
      version: 2,
    });
  });

  it("asks again about the rate for another room, and sends the new one", async () => {
    const { user, sheet, room, roomsRead, press, writes } = await open();
    await roomsRead();
    await user.selectOptions(room(), "Room 201, Twin");
    await user.click(sheet.getByRole("radio", { name: /Keep/ }));
    await user.selectOptions(room(), "Room 106, Deluxe Double");
    await user.selectOptions(room(), "Room 201, Twin");
    expect(sheet.getByRole("radio", { name: /Keep/ })).not.toBeChecked();
    await user.click(sheet.getByRole("radio", { name: /Take the Twin rate/ }));
    await press("Move guest");
    await sheetGone();
    expect(writes[0]!.body).toMatchObject({ rate: "new" });
  });

  it("says that the room is no longer ready, and keeps it named", async () => {
    const { user, state, room, roomsRead, press } = await open();
    await roomsRead();
    await user.selectOptions(room(), "Room 106, Deluxe Double");
    server.use(
      http.post(MOVE, () => {
        state.types = [TYPES[1]!];
        return refuse(409, "conflict", "Room is not ready", {
          reason: "room_not_ready",
          status: "out_of_order",
          note: "Leak",
        });
      }),
    );
    await press("Move guest");
    await waitFor(() =>
      expect(room()).toHaveAccessibleDescription(
        "Room is not ready. Room 106 is out of order: Leak. Choose another room.",
      ),
    );
    expect(room()).toHaveDisplayValue("Room 106, Deluxe Double, not ready or not free");
  });

  it("follows what someone else changed, and goes again with the new version", async () => {
    const { user, state, sheet, room, roomsRead, press, writes } = await open();
    await roomsRead();
    await user.selectOptions(room(), "Room 106, Deluxe Double");
    state.booking = { ...IN_104, checkOutDate: "2027-01-03", version: 3 };
    await press("Move guest");
    expect(await sheet.findByText(/^Someone else changed this booking meanwhile/)).toHaveRole(
      "alert",
    );
    expect(sheet.getByLabelText("Check-out")).toHaveValue("2027-01-03");
    await press("Move guest");
    await screen.findByText(/^Moved Ahmed Ali to room 106/);
    // The date that someone else saved is not sent as this one's change.
    expect(writes.at(-1)!.body).toEqual({ roomId: refOf("106").id, rate: "keep", version: 3 });
  });

  it("says that the guest has left meanwhile", async () => {
    const { state, leaveOn, press } = await open();
    leaveOn("2027-01-02");
    state.booking = { ...IN_104, status: "checked_out" };
    await press("Save departure");
    expect(await screen.findByText(/^The guest is no longer checked in/)).toHaveRole("alert");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent("Checked out"));
    expect(details()).toHaveFocus();
    expect(screen.queryByRole("button", { name: /Change/ })).not.toBeInTheDocument();
  });
});

describe("No answer", () => {
  it("lets it go again when it was not saved", async () => {
    const { sheet, leaveOn, press } = await open();
    server.use(http.post(DEPARTURE, () => HttpResponse.error(), { once: true }));
    leaveOn("2027-01-02");
    await press("Save departure");
    expect(await sheet.findByText(/^No answer came, so nothing may be saved yet/)).toBeVisible();
    await press("Try again");
    expect(await screen.findByText("Ahmed Ali now stays until Sat 2 Jan.")).toBeVisible();
  });

  it("says so when it was saved after all", async () => {
    const { state, sheet, leaveOn, press } = await open();
    server.use(
      http.post(DEPARTURE, () => {
        state.booking = { ...IN_104, checkOutDate: "2027-01-02", version: 3 };
        return HttpResponse.error();
      }),
    );
    leaveOn("2027-01-02");
    await press("Save departure");
    expect(await sheet.findByText("No answer came, but the change is saved.")).toBeVisible();
    expect(sheet.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });
});

it.each(["booked", "checked_out", "cancelled", "no_show"] as const)(
  "is not offered for a booking that is %s",
  async (status) => {
    server.use(...createFrontDeskApi({ booking: detailsOf({ status }) }).handlers);
    renderWithProviders(<Booking id="booking-1" staffId={ME} />);
    await screen.findByRole("region", { name: "Booking" });
    expect(
      screen.queryByRole("button", { name: "Change departure or move" }),
    ).not.toBeInTheDocument();
  },
);
