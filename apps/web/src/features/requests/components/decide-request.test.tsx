import type { BookingListEntry, BookingRequest } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { act, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
// The route gives the screen this form; the tests use the same one.
import { RequestBookingForm } from "@/features/front-desk/components/request-booking.client";
import { createFrontDeskApi, DOUBLE, entryOf } from "@/features/front-desk/testing/front-desk-api";
import { booking as reservationOf } from "@/features/reservations/testing/reservations-api";
import { refetchLive } from "@/shared/own-pace.client";
import { refuse, refuseFields } from "@/shared/testing/refusals";
import {
  createRequestHandlers,
  decided,
  MAY_ALL,
  roomRequest,
  tableRequest,
} from "../testing/requests-api";
import { Requests } from "./requests.client";

const abebe = (over: Partial<BookingRequest> = {}) =>
  roomRequest("Abebe Kebede", {
    note: "Arriving late",
    room: {
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      nights: 2,
      roomType: DOUBLE,
    },
    ...over,
  });

function show(requests: BookingRequest[], { may = MAY_ALL, staffId = "desk-2" } = {}) {
  const api = createRequestHandlers(requests);
  const inn = createFrontDeskApi();
  server.use(...api.handlers, ...inn.handlers);
  const { queryClient } = renderWithProviders(
    <Requests
      staffId={staffId}
      opensBookings
      may={may}
      BookingForm={RequestBookingForm}
      timeZone="Africa/Addis_Ababa"
    />,
  );
  return {
    ...api,
    inn,
    user: userEvent.setup(),
    /** What the staff frame's one listener does on a signal (ARCH-007 §7). */
    signal: () => act(() => refetchLive(queryClient)),
  };
}
type User = ReturnType<typeof userEvent.setup>;

const card = async (guestName: string) =>
  (await screen.findByRole("heading", { name: guestName, level: 2 })).closest("li")!;
const button = (name: string) => screen.getByRole("button", { name });
const field = (name: string) => screen.getByLabelText(name);
const closed = () => waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

async function openStep(user: User, guestName: string, step: string) {
  await user.click(within(await card(guestName)).getByRole("button", { name: step }));
  return screen.findByRole("dialog", { name: step });
}

describe("the actions", () => {
  it("shows each person only what they may do", async () => {
    show([abebe(), tableRequest("Saba")], {
      may: { book: false, linkBooking: false, linkReservation: true, decline: true },
    });
    const names = async (guest: string) =>
      within(await card(guest))
        .getAllByRole("button")
        .map((one) => one.textContent);
    expect(await names("Abebe Kebede")).toEqual(["Decline"]);
    expect(await names("Saba")).toEqual(["Link a reservation already made", "Decline"]);
  });

  it("has none for someone who only reads", async () => {
    show([abebe()], {
      may: { book: false, linkBooking: false, linkReservation: false, decline: false },
    });
    expect(within(await card("Abebe Kebede")).queryByRole("button")).not.toBeInTheDocument();
  });
});

describe("Make booking", () => {
  async function open(user: User) {
    await openStep(user, "Abebe Kebede", "Make booking");
    await screen.findByRole("radio", { name: /Deluxe Double.*free/ });
  }

  it("Confirm a room request: saves the pre-filled booking through the request", async () => {
    const { user, sent, inn } = show([abebe()]);
    await open(user);
    expect(field("Guest name")).toHaveValue("Abebe Kebede");
    expect(field("Surname")).toHaveValue("Kebede");
    expect(field("Phone")).toHaveValue("+251911234567");
    expect(field("Check-in")).toHaveValue("2027-01-12");
    expect(field("Check-out")).toHaveValue("2027-01-14");
    expect(field("Note (optional)")).toHaveValue("Arriving late");
    expect(screen.getByRole("radio", { name: /Deluxe Double/ })).toBeChecked();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    await user.click(button("Save booking"));

    await closed();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Abebe Kebede's request is confirmed: Abebe Kebede, 12–14 Jan.",
    );
    expect(screen.getByRole("link", { name: "Open the booking" })).toHaveAttribute(
      "href",
      "/bookings/booking-new",
    );
    expect(sent).toEqual([
      {
        what: "booking request-Abebe Kebede",
        key: expect.any(String),
        body: {
          version: 0,
          booking: {
            fullName: "Abebe Kebede",
            surname: "Kebede",
            phone: "+251911234567",
            guests: 2,
            checkInDate: "2027-01-12",
            checkOutDate: "2027-01-14",
            roomTypeId: DOUBLE.id,
            note: "Arriving late",
          },
        },
      },
    ]);
    // Not through the inn's own route, which would leave the request open.
    expect(inn.writes).toEqual([]);

    await user.click(button("Confirmed"));
    expect(
      within(await card("Abebe Kebede")).getByRole("link", { name: "Abebe Kebede, 12–14 Jan" }),
    ).toHaveAttribute("href", "/bookings/booking-new");
  });

  it("Booking refused: shows the inn's words, keeps the form and the request open", async () => {
    const { user, handlers } = show([abebe()]);
    await open(user);
    const message = "Every Deluxe Double is booked on 13 Jan";
    server.use(
      http.post("*/api/v1/requests/:id/booking", () =>
        refuse(409, "conflict", message, { reason: "no_room_free", nights: ["2027-01-13"] }),
      ),
    );
    await user.click(button("Save booking"));
    expect(await screen.findByText(message)).toHaveRole("alert");
    expect(field("Guest name")).toHaveValue("Abebe Kebede");

    server.use(
      http.post("*/api/v1/requests/:id/booking", () =>
        refuseFields(422, "validation", "Some fields are not valid", {
          checkInDate: "Check-in cannot be in the past",
        }),
      ),
    );
    await waitFor(() => expect(button("Save booking")).toHaveAttribute("aria-disabled", "false"));
    await user.click(button("Save booking"));
    await waitFor(() =>
      expect(field("Check-in")).toHaveAccessibleDescription("Check-in cannot be in the past"),
    );

    // Without the full night it goes through.
    server.use(...handlers);
    await waitFor(() => expect(button("Save booking")).toHaveAttribute("aria-disabled", "false"));
    await user.click(button("Save booking"));
    await closed();
  });

  it("takes the new version when the request was changed, and keeps what was typed", async () => {
    const { user, server: api, sent } = show([abebe()]);
    await open(user);
    await user.clear(field("Guests"));
    await user.type(field("Guests"), "1");
    api.requests = [abebe({ version: 4 })];
    await user.click(button("Save booking"));
    expect(await screen.findByText(/was changed meanwhile, so nothing was saved/)).toHaveRole(
      "alert",
    );
    await waitFor(() => expect(button("Save booking")).toHaveAttribute("aria-disabled", "false"));
    await user.click(button("Save booking"));
    await closed();
    expect(sent.at(-1)!.body).toMatchObject({ version: 4, booking: { guests: 1 } });
  });

  it("sends only the very same request again when no answer came", async () => {
    const { user, sent } = show([abebe()]);
    await open(user);
    const keys: (string | null)[] = [];
    server.use(
      http.post(
        "*/api/v1/requests/:id/booking",
        ({ request }) => {
          keys.push(request.headers.get("idempotency-key"));
          return HttpResponse.error();
        },
        { once: true },
      ),
    );
    await user.click(button("Save booking"));
    await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("alert")).toHaveTextContent("it is not booked twice");
    await user.type(field("Guest name"), "x");
    expect(field("Guest name")).toHaveValue("Abebe Kebede");
    await user.click(button("Try again"));
    await closed();
    expect(sent.map(({ key }) => key)).toEqual(keys);
  });

  it("Request decided elsewhere: the open form says so, keeps what was typed and can't be sent", async () => {
    const { user, server: api, signal, sent } = show([abebe()]);
    await open(user);
    await user.clear(field("Note (optional)"));
    await user.type(field("Note (optional)"), "Wants a quiet room");
    api.requests = [abebe({ ...decided("declined"), declineReason: "Fully booked" })];
    await signal();
    expect(await screen.findByText(/^This request was decided meanwhile\./)).toHaveTextContent(
      "Declined by Hana Girma, Sun 10 Jan 12:00. Nothing you entered here was saved.",
    );
    expect(field("Note (optional)")).toHaveValue("Wants a quiet room");
    expect(screen.queryByRole("button", { name: "Save booking" })).not.toBeInTheDocument();
    await user.click(button("Close"));
    await closed();
    expect(sent).toEqual([]);
  });
});

describe("Link a booking already made", () => {
  const LINK = "Link a booking already made";
  const byHand = (over: Partial<BookingListEntry> = {}) =>
    entryOf("Abebe K", { id: "booking-by-hand", phone: "0911234567", ...over });

  it("Link a booking made by hand: finds it by the phone and makes no second one", async () => {
    const { user, inn, sent } = show([abebe()]);
    // The test's inn matches names only.
    server.use(
      http.get("*/api/v1/inn/bookings", ({ request }) => {
        const { searchParams } = new URL(request.url);
        inn.reads.push(searchParams.toString());
        const bookings = searchParams.get("view") === "upcoming" ? [byHand()] : [];
        return HttpResponse.json({ data: { view: "upcoming", bookings, nextCursor: null } });
      }),
    );
    await openStep(user, "Abebe Kebede", LINK);
    expect(field("Search by name, phone or room number")).toHaveValue("0911234567");
    const found = await screen.findByRole("radio", { name: /Abebe K.*Same phone/ });
    expect([...inn.reads].sort()).toEqual([
      "view=arrivals&q=0911234567",
      "view=in_house&q=0911234567",
      "view=upcoming&q=0911234567",
    ]);

    await user.click(button("Link booking"));
    expect(screen.getByRole("group", { name: "Which booking?" })).toHaveAccessibleDescription(
      "Choose a booking",
    );
    expect(found).toHaveFocus();
    await user.click(found);
    await user.click(button("Link booking"));
    await closed();
    expect(sent.map(({ body }) => body)).toEqual([{ version: 0, bookingId: "booking-by-hand" }]);
    expect(inn.writes).toEqual([]);
    expect(screen.getByRole("link", { name: "Open the booking" })).toHaveAttribute(
      "href",
      "/bookings/booking-by-hand",
    );
  });

  it("searches for something else, and says when there is nothing", async () => {
    const { user, inn } = show([abebe()]);
    inn.state.lists = { arrivals: [byHand({ guestName: "Saba Haile" })] };
    await openStep(user, "Abebe Kebede", LINK);
    expect(await screen.findByText(/^No booking that is still open matches/)).toBeVisible();
    expect(screen.queryByRole("button", { name: "Link booking" })).not.toBeInTheDocument();
    await user.clear(field("Search by name, phone or room number"));
    expect(await screen.findByText(/^Type a name/)).toBeVisible();
    await user.type(field("Search by name, phone or room number"), "saba");
    expect(await screen.findByRole("radio", { name: /Saba Haile/ })).toBeVisible();
  });

  it("Booking already linked: names the other request, and lets another be chosen", async () => {
    const other = roomRequest("Liya Haile", { ...decided("confirmed") });
    const { user, inn, handlers, signal } = show([abebe(), other]);
    inn.state.lists = { arrivals: [byHand()] };
    await openStep(user, "Abebe Kebede", LINK);
    await user.clear(field("Search by name, phone or room number"));
    await user.type(field("Search by name, phone or room number"), "abebe");
    server.use(
      http.post("*/api/v1/requests/:id/booking", () =>
        refuse(409, "conflict", "It is already linked to another request", {
          reason: "already_linked",
          requestId: other.id,
        }),
      ),
    );
    await user.click(await screen.findByRole("radio", { name: /Abebe K/ }));
    await user.click(button("Link booking"));
    expect(
      await screen.findByText(
        "That booking is already linked to another request: Liya Haile, Tue 12 Jan to Thu 14 Jan, 2 nights. Choose another one.",
      ),
    ).toBeVisible();
    // It can be tried with another one, and the message goes.
    await waitFor(() => expect(button("Link booking")).toHaveAttribute("aria-disabled", "false"));
    server.use(...handlers);
    inn.state.lists = { arrivals: [byHand(), byHand({ id: "second", guestName: "Abebe Two" })] };
    await signal();
    await user.click(await screen.findByRole("radio", { name: /Abebe Two/ }));
    expect(screen.queryByText(/already linked/)).not.toBeInTheDocument();
    await user.click(button("Link booking"));
    await closed();
  });
});

describe("Link a reservation already made", () => {
  it("offers the lounge's live reservations and links the chosen one", async () => {
    const { user, sent } = show([tableRequest("Saba Tesfaye")]);
    const lists = {
      today: [reservationOf("Ended", { status: "completed" })],
      upcoming: [
        reservationOf("Someone else", { phone: "+251911999999" }),
        reservationOf("Saba T", { id: "by-hand", phone: "0911234567" }),
      ],
    };
    server.use(
      http.get("*/api/v1/reservations", ({ request }) => {
        const view = new URL(request.url).searchParams.get("view") as keyof typeof lists;
        const counts = { today: 1, upcoming: 2, past: 0 };
        return HttpResponse.json({ data: { view, reservations: lists[view], counts } });
      }),
    );
    await openStep(user, "Saba Tesfaye", "Link a reservation already made");
    const options = await screen.findAllByRole("radio");
    expect(options).toHaveLength(2);
    expect(options[0]).toHaveAccessibleName(/^Saba T.*Same phone$/);
    await user.click(options[0]!);
    await user.click(button("Link reservation"));
    await closed();
    expect(sent.map(({ what, body }) => [what, body])).toEqual([
      ["reservation request-Saba Tesfaye", { version: 0, reservationId: "by-hand" }],
    ]);
    expect(screen.getByRole("status")).toHaveTextContent(/^Saba Tesfaye's request is confirmed/);
    // Only a booking has a page of its own.
    expect(screen.queryByRole("link", { name: "Open the booking" })).not.toBeInTheDocument();
  });

  it("says so when the lists can't be read, and asks again", async () => {
    const { user } = show([tableRequest("Saba Tesfaye")]);
    server.use(http.get("*/api/v1/reservations", () => refuse(403, "forbidden", "Not allowed")));
    await openStep(user, "Saba Tesfaye", "Link a reservation already made");
    expect(await screen.findByText(/^You can't do this now/)).toHaveRole("alert");
    expect(button("Try again")).toBeVisible();
  });
});

describe("Decline", () => {
  it("Decline without reason: is refused under the field until there is one", async () => {
    const { user, sent } = show([abebe()]);
    await openStep(user, "Abebe Kebede", "Decline");
    await user.click(button("Decline request"));
    expect(screen.getByRole("group", { name: "Why?" })).toHaveAccessibleDescription(
      "Enter a reason for declining",
    );
    await user.click(screen.getByRole("radio", { name: "Other" }));
    await user.type(field("Reason"), "  ");
    await user.click(button("Decline request"));
    expect(field("Reason")).toHaveAccessibleDescription("Enter a reason for declining");
    expect(field("Reason")).toHaveFocus();
    expect(sent).toEqual([]);

    await user.type(field("Reason"), "No Suite free on those dates");
    await user.click(button("Decline request"));
    await closed();
    expect(sent.map(({ body }) => body)).toEqual([
      { version: 0, reason: "No Suite free on those dates" },
    ]);
    expect(screen.getByRole("status")).toHaveTextContent("Abebe Kebede's request is declined.");
    expect(screen.getByRole("status").parentElement).toHaveFocus();
    await waitFor(() =>
      expect(screen.queryByRole("heading", { name: "Abebe Kebede" })).not.toBeInTheDocument(),
    );
    await user.click(button("Declined"));
    expect(await card("Abebe Kebede")).toHaveTextContent("Reason: No Suite free on those dates");
  });

  it("says who was first when the answer is that it is decided", async () => {
    const { user, server: api } = show([abebe()]);
    await openStep(user, "Abebe Kebede", "Decline");
    await user.click(await screen.findByRole("radio", { name: "The date has passed" }));
    // Before any signal came.
    api.requests = [
      abebe({
        ...decided("confirmed"),
        booking: { id: "booking-1", status: "booked", label: "Abebe Kebede, 12–14 Jan" },
      }),
    ];
    await user.click(button("Decline request"));
    expect(await screen.findByText(/^This request was decided meanwhile\./)).toHaveTextContent(
      "Confirmed by Hana Girma, Sun 10 Jan 12:00. It became the booking Abebe Kebede, 12–14 Jan. Nothing you entered here was saved.",
    );
    expect(screen.queryByRole("button", { name: "Decline request" })).not.toBeInTheDocument();
  });

  it("says that it went through after all when no answer came", async () => {
    const { user, server: api } = show([abebe()], { staffId: "desk-1" });
    await openStep(user, "Abebe Kebede", "Decline");
    server.use(
      http.post("*/api/v1/requests/:id/decline", () => {
        api.requests = [abebe({ ...decided("declined"), declineReason: "The date has passed" })];
        return HttpResponse.error();
      }),
    );
    await user.click(await screen.findByRole("radio", { name: "The date has passed" }));
    await user.click(button("Decline request"));
    expect(await screen.findByText(/^You have decided this request already\./)).toBeVisible();
  });
});
