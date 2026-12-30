import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { createFrontDeskApi, detailsOf, entryOf, ME } from "../testing/front-desk-api";
import { Booking } from "./booking.client";
import { Bookings } from "./bookings.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

function show(inn: Parameters<typeof createFrontDeskApi>[0]) {
  const api = createFrontDeskApi(inn);
  server.use(...api.handlers);
  renderWithProviders(<Bookings staffId={ME} />);
  return { ...api, user: userEvent.setup() };
}

const row = async (guest: string) => (await screen.findByText(guest)).closest("li")!;
const chip = (name: string) => screen.getByRole("button", { name });
const search = () => screen.getByRole("searchbox", { name: "Search these bookings" });

describe("Bookings", () => {
  it("shows the guest, phone, room or type, dates, status and balance", async () => {
    const { user } = show({
      lists: {
        arrivals: [entryOf("Saba Haile", { late: true })],
        in_house: [
          entryOf("Ahmed Ali", {
            status: "checked_in",
            room: { id: "room-104", number: "104" },
            balance: 350_000,
            dueOut: true,
          }),
        ],
      },
    });
    const saba = await row("Saba Haile");
    expect(saba).toHaveTextContent("Saba Haile, 2 guests+251911700800");
    expect(saba).toHaveTextContent("Any Deluxe DoubleWed 30 Dec to Fri 1 Jan");
    expect(saba).toHaveTextContent("BookedLate");
    expect(saba).not.toHaveTextContent("Balance");
    expect(within(saba).getByRole("link")).toHaveAttribute("href", "/bookings/booking-Saba Haile");

    await user.click(chip("In house"));
    const ahmed = await row("Ahmed Ali");
    expect(ahmed).toHaveTextContent("Room 104 Deluxe Double");
    expect(ahmed).toHaveTextContent("In houseDue out");
    expect(ahmed).toHaveTextContent("Balance 3,500.00 ETB");
    expect(screen.queryByText("Saba Haile")).not.toBeInTheDocument();
  });

  it("has the five views, each with its own words when empty", async () => {
    const { user, reads } = show({});
    for (const [name, empty] of [
      ["Arrivals", "No arrivals today."],
      ["In house", "No guests in house."],
      ["Departures", "No departures today."],
      ["Coming up", "No bookings after today."],
      ["Past", "No past bookings."],
    ] as const) {
      await user.click(chip(name));
      expect(await screen.findByText(empty)).toBeVisible();
    }
    expect(reads).toEqual(["arrivals", "in_house", "departures", "upcoming", "past"]);
  });

  it("lets the API search, once the typing stops, and keeps the search in another view", async () => {
    const { user, reads } = show({
      lists: { arrivals: [entryOf("Saba Haile"), entryOf("Ahmed Ali")] },
    });
    await row("Saba Haile");
    await user.type(search(), " ali ");
    await waitFor(() => expect(screen.queryByText("Saba Haile")).not.toBeInTheDocument());
    expect(await row("Ahmed Ali")).toBeVisible();
    await user.click(chip("Past"));
    expect(await screen.findByText("Nothing in Past matches “ali”.")).toBeVisible();
    expect(reads.at(-1)).toBe("past?q=ali");
    // Not one for every letter.
    expect(reads.length).toBeLessThan(5);
  });

  it("loads more of Past by its cursor, and moves to the first new row", async () => {
    const { user, reads } = show({
      pageSize: 2,
      lists: { past: ["A", "B", "C"].map((name) => entryOf(name, { status: "checked_out" })) },
    });
    await user.click(chip("Past"));
    await row("B");
    expect(screen.queryByText("C")).not.toBeInTheDocument();
    await user.click(chip("Load more"));
    const last = await row("C");
    expect(within(last).getByRole("link")).toHaveFocus();
    expect(screen.getByText("A")).toBeVisible();
    expect(reads.at(-1)).toBe("past?cursor=2");
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("keeps the rows when the next page can't be read, and tries again", async () => {
    const { user } = show({ pageSize: 1, lists: { past: [entryOf("A"), entryOf("B")] } });
    await user.click(chip("Past"));
    await row("A");
    server.use(
      http.get("*/api/v1/inn/bookings", () => HttpResponse.json(null, { status: 500 }), {
        once: true,
      }),
    );
    await user.click(chip("Load more"));
    expect(await screen.findByText(/Couldn't load more bookings/)).toHaveRole("alert");
    expect(screen.getByText("A")).toBeVisible();
    await user.click(chip("Load more"));
    expect(await row("B")).toBeVisible();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the list cannot be read", async () => {
    createFrontDeskApi();
    server.use(http.get("*/api/v1/inn/bookings", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<Bookings staffId={ME} />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the bookings");
  });
});

describe("Booking", () => {
  function open(booking: ReturnType<typeof detailsOf>, id = booking.id) {
    server.use(...createFrontDeskApi({ booking }).handlers);
    renderWithProviders(<Booking id={id} staffId={ME} />);
    return screen.findByRole("region", { name: "Booking" });
  }

  it("shows a booking with no room and no ID yet", async () => {
    const booking = await open(detailsOf({ note: "Late flight" }));
    for (const text of [
      "Ahmed AliBooked",
      "Phone+251911700800",
      "Guests2 guests",
      "RoomAny Deluxe Double",
      "DatesWed 30 Dec 2026 to Fri 1 Jan 2027, 2 nights",
      "NoteLate flight",
    ]) {
      expect(booking).toHaveTextContent(text);
    }
    expect(within(booking).queryByText("ID")).not.toBeInTheDocument();
    // Check-in and the rest come later, with no button until then.
    expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
      "Cancel or no-show",
      "Change",
    ]);
  });

  it("shows the ID and the room of a guest in house", async () => {
    const { guest } = detailsOf();
    const booking = await open(
      detailsOf({
        status: "checked_in",
        guest: { ...guest, idDocumentType: "national_id", idNumber: "ET 42" },
        room: { id: "room-104", number: "104" },
      }),
    );
    expect(booking).toHaveTextContent("IDNational ID ET 42");
    expect(booking).toHaveTextContent("Room 104, booked as Deluxe Double");
    expect(booking).toHaveTextContent("In house");
  });

  it.each(["checked_out", "cancelled", "no_show"] as const)(
    "offers no change of one that is %s",
    async (status) => {
      await open(detailsOf({ status }));
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
    },
  );

  it.each(["unknown", "nonsense"])("says that there is no booking at %j", async (id) => {
    server.use(...createFrontDeskApi().handlers);
    renderWithProviders(<Booking id={id} staffId={ME} />);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "There is no booking at this address.",
    );
    expect(screen.getByRole("link", { name: "All bookings" })).toHaveAttribute("href", "/bookings");
  });
});
