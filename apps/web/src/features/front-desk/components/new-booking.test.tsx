import { server } from "@waldo/testing/msw";
import { makeTestQueryClient, renderWithProviders } from "@waldo/testing/render";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import {
  boardOf,
  createFrontDeskApi,
  detailsOf,
  DOUBLE,
  freeOf,
  ME,
  refOf,
  TWIN,
} from "../testing/front-desk-api";
import { Booking } from "./booking.client";
import { NewBooking } from "./new-booking.client";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
beforeEach(() => push.mockClear());

const BOOKINGS = "*/api/v1/inn/bookings";
const CHECK_IN = "*/api/v1/inn/bookings/:id/check-in";

async function open(inn: Parameters<typeof createFrontDeskApi>[0] = {}) {
  const api = createFrontDeskApi(inn);
  server.use(...api.handlers);
  const queryClient = makeTestQueryClient();
  // The word left for the booking's page outlives this screen, as in the app.
  queryClient.setDefaultOptions({ queries: { retry: false, gcTime: 60_000 } });
  const view = renderWithProviders(<NewBooking staffId={ME} />, { queryClient });
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "New booking" }));
  await screen.findByRole("radio", { name: /Deluxe Double.*free|Deluxe Double.*Full/ });
  return { ...api, ...view, user };
}

type User = ReturnType<typeof userEvent.setup>;
const field = (name: string) => screen.getByLabelText(name);
const button = (name: string) => screen.getByRole("button", { name });
const double = () => screen.getByRole("radio", { name: /Deluxe Double/ });
const setDate = (name: string, value: string) =>
  fireEvent.change(field(name), { target: { value } });

async function fillGuest(user: User) {
  await user.type(field("Guest name"), "Saba Haile");
  await user.type(field("Phone"), "0911 700 800");
  await user.click(double());
}

async function fillWalkIn(user: User) {
  await fillGuest(user);
  await user.click(screen.getByRole("checkbox", { name: "Check the guest in now" }));
  await user.selectOptions(field("ID document"), "Passport");
  await user.type(field("ID number"), "EP123");
  await user.selectOptions(field("Ready room"), "Room 104");
}

describe("New booking", () => {
  it("books a room type for two nights with no room yet (Book by room type)", async () => {
    const { user, writes } = await open();
    expect(field("Check-in")).toHaveValue("2026-12-30");
    expect(field("Check-out")).toHaveValue("2026-12-31");
    expect(screen.getByText(/Check-in from 14:00, check-out by 11:00/)).toBeVisible();
    await fillGuest(user);
    expect(field("Surname")).toHaveValue("Haile");
    setDate("Check-in", "2027-01-12");
    expect(field("Check-out")).toHaveValue("2027-01-13");
    setDate("Check-out", "2027-01-14");
    expect(screen.getByText(/^2 nights\./)).toBeVisible();
    // It starts later, so nobody can be checked in.
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await user.clear(field("Guests"));
    await user.type(field("Guests"), "2");
    await user.type(field("Note (optional)"), "Late flight");
    await user.click(button("Save booking"));

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Booked Saba Haile: Any Deluxe Double, Tue 12 Jan to Thu 14 Jan.",
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the booking" })).toHaveAttribute(
      "href",
      "/bookings/booking-new",
    );
    expect(writes).toEqual([
      {
        route: "POST /inn/bookings",
        key: expect.any(String),
        body: {
          fullName: "Saba Haile",
          surname: "Haile",
          phone: "0911700800",
          guests: 2,
          checkInDate: "2027-01-12",
          checkOutDate: "2027-01-14",
          roomTypeId: DOUBLE.id,
          note: "Late flight",
        },
      },
    ]);
  });

  it("shows each type's rate, guests and free rooms, and the nights it is full", async () => {
    await open({
      types: [
        freeOf(),
        freeOf({ roomType: TWIN, maxGuests: 1, nightlyRate: 200_000, full: ["2026-12-31"] }),
      ],
    });
    expect(double().closest("label")).toHaveTextContent(
      "Deluxe Double 3,500.00 ETB a night, up to 2 guests 2 rooms free",
    );
    const twin = screen.getByRole("radio", { name: /Twin/ }).closest("label")!;
    expect(twin).toHaveTextContent("up to 1 guest 2 rooms free");
    setDate("Check-out", "2027-01-01");
    await waitFor(() => expect(twin).toHaveTextContent("Full on the night of Thu 31 Dec"));
  });

  it("books one room, and keeps the surname that staff typed", async () => {
    const { user, writes } = await open();
    await user.type(field("Surname"), "Bekele");
    await fillGuest(user);
    await user.selectOptions(field("Room"), "Room 105, Needs cleaning");
    await user.click(button("Save booking"));
    await screen.findByText(/^Booked Saba Haile: Room 105/);
    expect(writes[0]!.body).toMatchObject({ surname: "Bekele", roomId: refOf("105").id });
    expect(writes[0]!.body).not.toHaveProperty("roomTypeId");
  });

  it.each([
    ["no_room_free", "Every Deluxe Double is booked on 13 Dec"],
    ["room_booked", "Room 104 is booked for Ahmed Ali from 13 Dec to 15 Dec"],
    ["room_out_of_order", "Room 104 is out of order: Plumbing"],
  ])("shows the refusal %s in the form and keeps what was typed", async (reason, message) => {
    const { user } = await open();
    server.use(http.post(BOOKINGS, () => refuse(409, "conflict", message, { reason })));
    await fillGuest(user);
    await user.click(button("Save booking"));
    expect(await screen.findByText(message)).toHaveRole("alert");
    expect(field("Guest name")).toHaveValue("Saba Haile");
    expect(double()).toBeChecked();
    // It can be corrected, and the message goes with what it was about.
    await user.type(field("Note (optional)"), "x");
    expect(screen.queryByText(message)).not.toBeInTheDocument();
  });

  it("says what is wrong beside its field, and goes there", async () => {
    const { user, writes } = await open();
    await user.click(button("Save booking"));
    expect(field("Guest name")).toHaveAccessibleDescription("Enter the guest's name");
    expect(field("Guest name")).toHaveFocus();
    expect(screen.getByText("Choose a room type")).toBeVisible();
    expect(writes).toEqual([]);

    server.use(
      http.post(BOOKINGS, () =>
        refuseFields(422, "validation", "Some fields are not valid", {
          guests: "A Deluxe Double takes at most 2 guests",
        }),
      ),
    );
    await fillGuest(user);
    await user.click(button("Save booking"));
    await waitFor(() =>
      expect(field("Guests")).toHaveAccessibleDescription("A Deluxe Double takes at most 2 guests"),
    );
    expect(field("Guests")).toHaveFocus();
  });

  it("keeps a chosen room that other dates take away, and says so", async () => {
    const { user, state } = await open();
    await user.click(double());
    await user.selectOptions(field("Room"), "Room 104, Ready");
    state.types = [freeOf({ freeRooms: [] })];
    setDate("Check-out", "2027-01-02");
    await screen.findByRole("option", { name: "Room 104, not free on these dates" });
    expect(field("Room")).toHaveValue(refOf("104").id);
  });

  it("books once when the first answer is lost: only the same request goes again", async () => {
    const { user, writes } = await open();
    const keys: (string | null)[] = [];
    let answers = 0;
    server.use(
      http.post(BOOKINGS, ({ request }) => {
        keys.push(request.headers.get("idempotency-key"));
        answers += 1;
        if (answers === 1) return HttpResponse.error();
        // The first copy is still being handled: no answer either.
        if (answers === 2) return refuse(409, "conflict", "Still being handled");
        return undefined;
      }),
    );
    await fillGuest(user);
    await user.click(button("Save booking"));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() => expect(keys).toHaveLength(2));
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("alert")).toHaveTextContent("it may be booked already");
    await user.type(field("Guest name"), "x");
    expect(field("Guest name")).toHaveValue("Saba Haile");
    await user.click(button("Try again"));
    await screen.findByText(/^Booked Saba Haile/);
    expect(new Set(keys).size).toBe(1);
    expect(writes).toHaveLength(1);
  });

  it("says so when the inn's dates can't be read", async () => {
    createFrontDeskApi();
    server.use(http.get("*/api/v1/inn/board", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<NewBooking staffId={ME} />);
    await userEvent.click(button("New booking"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't read the inn's dates");
  });
});

describe("Book and check in", () => {
  it("books, then checks the guest in to a ready room", async () => {
    const { user, writes } = await open();
    await fillWalkIn(user);
    expect(screen.getByText("Not ready: 105 (needs cleaning)")).toBeVisible();
    await user.click(button("Book and check in"));
    expect(await screen.findByText("Checked Saba Haile in to room 104.")).toBeVisible();
    expect(writes.map(({ route }) => route)).toEqual([
      "POST /inn/bookings",
      "POST /inn/bookings/booking-new/check-in",
    ]);
    expect(writes[1]!.body).toEqual({
      roomId: refOf("104").id,
      idDocumentType: "passport",
      idNumber: "EP123",
      version: 0,
    });
    expect(writes[1]!.key).not.toBe(writes[0]!.key);
    expect(push).not.toHaveBeenCalled();
  });

  it("may start on the night in progress, by the API's dates", async () => {
    const { user } = await open({ board: boardOf({ currentNight: "2026-12-29" }) });
    expect(screen.getByText(/The night of Tue 29 Dec lasts until 11:00/)).toBeVisible();
    expect(field("Check-in")).toHaveAttribute("min", "2026-12-29");
    setDate("Check-in", "2026-12-29");
    setDate("Check-out", "2026-12-30");
    await user.click(screen.getByRole("checkbox", { name: "Check the guest in now" }));
    expect(button("Book and check in")).toBeVisible();
  });

  it("sends nothing without the ID and a ready room", async () => {
    const { user, writes } = await open();
    await fillGuest(user);
    await user.selectOptions(field("Room"), "Room 105, Needs cleaning");
    await user.click(screen.getByRole("checkbox", { name: "Check the guest in now" }));
    await user.click(button("Book and check in"));
    expect(field("ID document")).toHaveAccessibleDescription("Choose the ID document");
    expect(field("ID number")).toHaveAccessibleDescription("Enter the ID number");
    expect(field("Ready room")).toHaveAccessibleDescription(/^No room is ready/);
    expect(writes).toEqual([]);
  });

  it("keeps the booking when check-in is refused, and opens it with the reason", async () => {
    const { user, writes, queryClient, unmount } = await open();
    server.use(
      http.post(CHECK_IN, () =>
        refuse(409, "conflict", "Room is not ready", { reason: "room_not_ready" }),
      ),
    );
    await fillWalkIn(user);
    await user.click(button("Book and check in"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/bookings/booking-new"));
    expect(writes.map(({ route }) => route)).toEqual(["POST /inn/bookings"]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    unmount();

    renderWithProviders(<Booking id="booking-new" staffId={ME} />, { queryClient });
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Saba Haile is booked, but not checked in. Room is not ready",
    );
  });

  it("only checks in again when the check-in got no answer", async () => {
    const { user, writes } = await open();
    const keys: (string | null)[] = [];
    server.use(
      http.post(
        CHECK_IN,
        ({ request }) => {
          keys.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await fillWalkIn(user);
    await user.click(button("Book and check in"));
    expect(await screen.findByText(/no answer came about the check-in/)).toHaveRole("alert");
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    await screen.findByText("Checked Saba Haile in to room 104.");
    expect(writes.map(({ route }) => route)).toEqual([
      "POST /inn/bookings",
      "POST /inn/bookings/booking-new/check-in",
    ]);
    expect(writes[1]!.key).toBe(keys[0]);
  });
});

describe("Change", () => {
  async function change(booking: ReturnType<typeof detailsOf>, types = [freeOf()]) {
    const api = createFrontDeskApi({ booking, types });
    server.use(...api.handlers);
    renderWithProviders(<Booking id={booking.id} staffId={ME} />);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Change" }));
    await screen.findByRole("dialog");
    return { ...api, user };
  }

  it("sends the whole booking with its version, and its own nights count as free", async () => {
    const { user, writes } = await change(detailsOf({ version: 3, note: "Late flight" }), [
      freeOf({ full: ["2026-12-30"] }),
    ]);
    // Full, but for the room this booking has.
    await waitFor(() => expect(double().closest("label")).toHaveTextContent("1 room free"));
    setDate("Check-out", "2027-01-02");
    await user.click(button("Save changes"));
    expect(await screen.findByText("The change is saved.")).toBeVisible();
    expect(writes).toEqual([
      {
        route: "PATCH /inn/bookings/booking-1",
        key: null,
        body: {
          fullName: "Ahmed Ali",
          surname: "Ali",
          phone: "+251911700800",
          guests: 2,
          checkInDate: "2026-12-30",
          checkOutDate: "2027-01-02",
          roomTypeId: DOUBLE.id,
          note: "Late flight",
          version: 3,
        },
      },
    ]);
    expect(screen.getByRole("region", { name: "Booking" })).toHaveTextContent("Sat 2 Jan 2027");
  });

  it("keeps the booking's own room to choose, though it is not free", async () => {
    await change(detailsOf({ room: refOf("201") }));
    await screen.findByRole("option", { name: "Room 201, this booking's room" });
    expect(field("Room")).toHaveValue(refOf("201").id);
  });

  it("shows the full night and keeps the typed dates (Move to dates that are full)", async () => {
    const { user } = await change(detailsOf());
    const message = "Every Deluxe Double is booked on 1 Jan";
    server.use(
      http.patch("*/api/v1/inn/bookings/:id", () =>
        refuse(409, "conflict", message, { reason: "no_room_free", nights: ["2027-01-01"] }),
      ),
    );
    setDate("Check-out", "2027-01-02");
    await user.click(button("Save changes"));
    expect(await screen.findByText(message)).toHaveRole("alert");
    expect(field("Check-out")).toHaveValue("2027-01-02");
  });

  it("changes only the guest and the ID once checked in", async () => {
    const { guest } = detailsOf();
    const { user, writes } = await change(
      detailsOf({
        status: "checked_in",
        guest: { ...guest, idDocumentType: "passport", idNumber: "EP1" },
        room: refOf("104"),
      }),
    );
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Room 104, Wed 30 Dec to Fri 1 Jan, 2 guests.");
    for (const name of ["Check-in", "Check-out", "Guests", "Room", "Note (optional)"]) {
      expect(within(dialog).queryByLabelText(name)).not.toBeInTheDocument();
    }
    await user.clear(field("ID number"));
    await user.type(field("ID number"), "EP2");
    await user.click(button("Save changes"));
    await screen.findByText("The change is saved.");
    expect(writes[0]!.body).toMatchObject({
      roomId: refOf("104").id,
      guests: 2,
      checkInDate: "2026-12-30",
      checkOutDate: "2027-01-01",
      idDocumentType: "passport",
      idNumber: "EP2",
      version: 0,
    });
  });

  it("says that someone else was first, and shows what is saved now", async () => {
    const { user, state } = await change(detailsOf());
    await user.clear(field("Guest name"));
    await user.type(field("Guest name"), "Ahmed Aly");
    const { guest } = detailsOf();
    state.booking = detailsOf({ guest: { ...guest, fullName: "Ahmed Alemu" }, version: 1 });
    await user.click(button("Save changes"));
    expect(await screen.findByText(/^Someone else changed this booking first/)).toHaveRole("alert");
    expect(field("Guest name")).toHaveValue("Ahmed Alemu");
  });
});
