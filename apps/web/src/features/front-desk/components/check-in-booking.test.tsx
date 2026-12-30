import { server } from "@waldo/testing/msw";
import { makeTestQueryClient, renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import {
  boardOf,
  checkInRoomOf,
  createFrontDeskApi,
  detailsOf,
  ME,
  refOf,
  roomOf,
} from "../testing/front-desk-api";
import { Booking } from "./booking.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const CHECK_IN = "*/api/v1/inn/bookings/:id/check-in";
const WITH_104 = detailsOf({ room: refOf("104") });

async function open(booking = WITH_104, inn: Parameters<typeof createFrontDeskApi>[0] = {}) {
  const api = createFrontDeskApi({
    booking,
    checkInRooms: [
      checkInRoomOf("104", { booked: booking.room?.number === "104" }),
      checkInRoomOf("106"),
      checkInRoomOf("105", { status: "dirty" }),
    ],
    ...inn,
  });
  server.use(...api.handlers);
  const queryClient = makeTestQueryClient();
  renderWithProviders(<Booking id={booking.id} staffId={ME} />, { queryClient });
  const user = userEvent.setup();
  await user.click(await screen.findByRole("button", { name: "Check in" }));
  const sheet = within(await screen.findByRole("dialog", { name: "Check in" }));
  await sheet.findByLabelText("Ready room");
  return {
    ...api,
    user,
    sheet,
    room: () => sheet.getByLabelText("Ready room"),
    number: () => sheet.getByLabelText("ID number"),
    fillId: async () => {
      await user.selectOptions(sheet.getByLabelText("ID document"), "Passport");
      await user.type(sheet.getByLabelText("ID number"), "EP123");
    },
    send: () => user.click(sheet.getByRole("button", { name: "Check in" })),
    /** What a live signal does (ARCH-007 §7). */
    signal: () => act(() => queryClient.invalidateQueries()),
  };
}

const sheetGone = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
/** Also behind the open sheet, which hides the page. */
const details = () => screen.getByRole("region", { name: "Booking", hidden: true });
const refuseOnce = (answer: () => Response) =>
  server.use(http.post(CHECK_IN, answer as never, { once: true }));

describe("Check in", () => {
  it("checks in to a ready room of the booked type (Check in by room type)", async () => {
    const { user, sheet, room, fillId, send, writes } = await open(detailsOf({ version: 4 }));
    expect(sheet.getByText("Ahmed Ali, Any Deluxe Double, Wed 30 Dec to Fri 1 Jan")).toBeVisible();
    expect(room()).toHaveValue("");
    expect(sheet.getByText("Not ready: 105 (needs cleaning)")).toBeVisible();
    await fillId();
    await user.selectOptions(room(), "Room 106");
    await send();

    expect(await screen.findByText("Checked Ahmed Ali in to room 106.")).toHaveRole("status");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent("Ahmed AliIn house"));
    expect(details()).toHaveTextContent("Room 106");
    expect(details()).toHaveTextContent("Passport EP123");
    expect(details()).toHaveFocus();
    expect(screen.queryByRole("button", { name: "Check in" })).not.toBeInTheDocument();
    expect(writes).toEqual([
      {
        route: "POST /inn/bookings/booking-1/check-in",
        key: expect.any(String),
        body: {
          roomId: refOf("106").id,
          idDocumentType: "passport",
          idNumber: "EP123",
          version: 4,
        },
      },
    ]);
  });

  it("has the booked room chosen when it is ready, and the ID the booking has", async () => {
    const { sheet, room, number, send, writes } = await open(
      detailsOf({
        room: refOf("104"),
        guest: { ...WITH_104.guest, idDocumentType: "national_id", idNumber: "NID9" },
      }),
    );
    expect(room()).toHaveDisplayValue("Room 104, the booked room");
    expect(sheet.queryByText(/not ready\./i)).not.toBeInTheDocument();
    expect(number()).toHaveValue("NID9");
    await send();
    expect(await screen.findByText("Checked Ahmed Ali in to room 104.")).toBeVisible();
    expect(writes[0]!.body).toMatchObject({ idDocumentType: "national_id", idNumber: "NID9" });
  });

  it("sends nothing without an ID and a room (Check in without an ID)", async () => {
    const { user, sheet, room, number, send, writes } = await open(detailsOf());
    await send();
    expect(sheet.getByLabelText("ID document")).toHaveAccessibleDescription(
      "Choose the ID document",
    );
    expect(sheet.getByLabelText("ID document")).toHaveFocus();
    expect(number()).toHaveAccessibleDescription("Enter the ID number");
    expect(room()).toHaveAccessibleDescription("Choose a ready room");
    await user.type(number(), "1");
    expect(number()).toBeValid();
    expect(writes).toEqual([]);
  });

  it("shows an ID that the API refuses at its field", async () => {
    const { number, fillId, send } = await open();
    refuseOnce(() =>
      refuseFields(422, "validation", "Some fields are not valid", { idNumber: "Too long" }),
    );
    await fillId();
    await send();
    await waitFor(() => expect(number()).toHaveAccessibleDescription("Too long"));
    expect(number()).toHaveValue("EP123");
    expect(number()).toHaveFocus();
  });

  it("says that a late guest's stay moves, before and after", async () => {
    const { sheet, fillId, send } = await open(
      detailsOf({ room: refOf("104"), checkInDate: "2026-12-28" }),
    );
    expect(
      sheet.getByText(
        "The guest was booked from Mon 28 Dec. The stay will start on Wed 30 Dec instead. The nights of Mon 28 Dec to Tue 29 Dec are not charged.",
      ),
    ).toBeVisible();
    await fillId();
    await send();
    expect(await screen.findByText(/^Checked Ahmed Ali in to room 104\./)).toHaveTextContent(
      "The stay starts on Wed 30 Dec. The nights of Mon 28 Dec to Tue 29 Dec are not charged.",
    );
  });

  it.each([
    ["for a later date", detailsOf({ checkInDate: "2026-12-31" })],
    ["whose stay has passed", detailsOf({ checkInDate: "2026-12-28", checkOutDate: "2026-12-30" })],
    ["that is checked in", detailsOf({ status: "checked_in" })],
    ["that is cancelled", detailsOf({ status: "cancelled" })],
  ])("is not offered for a booking %s", async (_, booking) => {
    const api = createFrontDeskApi({ booking });
    let boards = 0;
    server.use(
      http.get("*/api/v1/inn/board", () => {
        boards += 1;
        return undefined;
      }),
      ...api.handlers,
    );
    renderWithProviders(<Booking id={booking.id} staffId={ME} />);
    await screen.findByRole("region", { name: "Booking" });
    await waitFor(() => expect(boards).toBe(1));
    await act(() => new Promise((done) => setTimeout(done, 50)));
    expect(screen.queryByRole("button", { name: "Check in" })).not.toBeInTheDocument();
  });

  it("says so when the inn's dates can't be read", async () => {
    server.use(
      http.get("*/api/v1/inn/board", () => HttpResponse.json(null, { status: 500 })),
      ...createFrontDeskApi({ booking: WITH_104 }).handlers,
    );
    renderWithProviders(<Booking id="booking-1" staffId={ME} />);
    expect(await screen.findByText(/^Couldn't read the inn's dates/)).toHaveRole("alert");
  });
});

describe("Room is not ready", () => {
  const DIRTY = checkInRoomOf("104", { status: "dirty", booked: true });

  it("says what the booked room waits for, and takes another ready room", async () => {
    const { user, sheet, room, fillId, send, writes } = await open(WITH_104, {
      checkInRooms: [checkInRoomOf("106"), DIRTY],
    });
    expect(sheet.getByText("Room is not ready.").parentElement).toHaveTextContent(
      "Room 104 needs cleaning. Choose another ready room, or wait for this one.",
    );
    expect(sheet.getByText("Not ready: 104 (the booked room, needs cleaning)")).toBeVisible();
    expect(room()).toHaveValue("");
    await fillId();
    await user.selectOptions(room(), "Room 106");
    expect(sheet.queryByText("Room is not ready.")).not.toBeInTheDocument();
    await send();
    expect(await screen.findByText("Checked Ahmed Ali in to room 106.")).toBeVisible();
    expect(writes[0]!.body).toMatchObject({ roomId: refOf("106").id });
  });

  it("chooses the booked room as soon as it is ready, without a reload", async () => {
    const { state, sheet, room, number, fillId, send, signal } = await open(WITH_104, {
      checkInRooms: [DIRTY],
    });
    expect(sheet.getByText(/No other room is ready/)).toBeVisible();
    await fillId();
    await send();
    expect(room()).toHaveAccessibleDescription("No room is ready yet");
    state.checkInRooms = [checkInRoomOf("104", { booked: true })];
    await signal();
    await waitFor(() => expect(room()).toHaveDisplayValue("Room 104, the booked room"));
    expect(room()).toBeValid();
    expect(sheet.queryByText("Room is not ready.")).not.toBeInTheDocument();
    expect(number()).toHaveValue("EP123");
  });

  it("takes the note of a booked room that is out of order from the board", async () => {
    const { sheet } = await open(WITH_104, {
      checkInRooms: [checkInRoomOf("106")],
      board: boardOf({
        rooms: [roomOf("104", { ...refOf("104"), status: "out_of_order", outOfOrderNote: "Leak" })],
      }),
    });
    expect(sheet.getByText("Room is not ready.").parentElement).toHaveTextContent(
      "Room 104 is out of order: Leak.",
    );
  });

  it("says who changed it meanwhile, reads the rooms again and keeps what was typed", async () => {
    const { user, state, sheet, room, number, fillId, send } = await open();
    refuseOnce(() => {
      state.checkInRooms = [checkInRoomOf("106"), DIRTY];
      return refuse(409, "conflict", "Room is not ready", {
        reason: "room_not_ready",
        status: "dirty",
      });
    });
    await fillId();
    await send();
    await waitFor(() =>
      expect(room()).toHaveAccessibleDescription(
        "Room is not ready. Room 104 needs cleaning. Choose another ready room, or wait for this one.",
      ),
    );
    expect(room()).toHaveValue("");
    expect(number()).toHaveValue("EP123");
    await user.selectOptions(room(), "Room 106");
    expect(sheet.queryByText(/not ready\./)).not.toBeInTheDocument();
    await send();
    expect(await screen.findByText("Checked Ahmed Ali in to room 106.")).toBeVisible();
  });
});

describe("A check-in that is refused", () => {
  it.each([
    [
      "room_booked",
      { clash: { guestName: "Sara", checkInDate: "2026-12-31", checkOutDate: "2027-01-02" } },
      "Room 104 is booked for Sara from Thu 31 Dec to Sat 2 Jan. Choose another ready room.",
    ],
    ["not_arrived", {}, "The API's words. The guest can be checked in from Wed 30 Dec."],
    [
      "stay_over",
      {},
      "The stay has passed, so the guest can't be checked in. Close this and use “Cancel or no-show”.",
    ],
  ])("says why it is %s and keeps what was typed", async (reason, more, text) => {
    const { sheet, number, fillId, send } = await open();
    refuseOnce(() => refuse(409, "conflict", "The API's words", { reason, ...more }));
    await fillId();
    await send();
    expect(await sheet.findByText(text)).toBeVisible();
    expect(number()).toHaveValue("EP123");
  });

  it("goes again with the new version once someone else has changed the booking", async () => {
    const { state, sheet, number, fillId, send, writes } = await open();
    await fillId();
    state.booking = { ...WITH_104, checkOutDate: "2027-01-02", version: 1 };
    await send();
    expect(await sheet.findByText(/^Someone else changed this booking meanwhile/)).toHaveRole(
      "alert",
    );
    expect(sheet.getByText(/to Sat 2 Jan$/)).toBeVisible();
    expect(number()).toHaveValue("EP123");
    await send();
    expect(await screen.findByText("Checked Ahmed Ali in to room 104.")).toBeVisible();
    expect(writes.map(({ body }) => (body as { version: number }).version)).toEqual([0, 1]);
    expect(writes[0]!.key).not.toBe(writes[1]!.key);
  });

  it.each([
    ["checked_in", /^Someone else has checked the guest in first/, "In house"],
    ["cancelled", /^Someone else has closed this booking/, "Cancelled"],
  ] as const)("says who was first when it is %s by now", async (status, text, badge) => {
    const { state, fillId, send } = await open();
    await fillId();
    state.booking = { ...WITH_104, status };
    await send();
    expect(await screen.findByText(text)).toHaveRole("alert");
    await sheetGone();
    await waitFor(() => expect(details()).toHaveTextContent(`Ahmed Ali${badge}`));
    expect(screen.queryByRole("button", { name: "Check in" })).not.toBeInTheDocument();
  });

  it("sends only the same request again when no answer came, also after closing", async () => {
    const { user, sheet, number, fillId, send, writes } = await open();
    const lost: (string | null)[] = [];
    server.use(
      http.post(
        CHECK_IN,
        ({ request }) => {
          lost.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await fillId();
    await send();
    expect(await sheet.findByText(/^No answer came.*to room 104 already/)).toHaveRole("alert");
    await user.type(number(), "9");
    expect(number()).toHaveValue("EP123");
    expect(sheet.queryByLabelText("Ready room")).not.toBeInTheDocument();
    await user.click(sheet.getByRole("button", { name: "Cancel" }));
    await sheetGone();

    await user.click(screen.getByRole("button", { name: "Check in" }));
    expect(await screen.findByLabelText("ID number")).toHaveValue("EP123");
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Checked Ahmed Ali in to room 104.")).toBeVisible();
    expect(writes.map(({ key }) => key)).toEqual(lost);
  });
});
