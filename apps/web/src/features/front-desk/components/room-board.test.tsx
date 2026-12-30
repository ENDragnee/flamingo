import type { RoomBoard as Board } from "@waldo/api-client";
import { server } from "@waldo/testing/msw";
import { renderWithProviders } from "@waldo/testing/render";
import { cleanup, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import {
  boardOf,
  bookingOf,
  createFrontDeskApi,
  ME,
  occupiedBy,
  roomOf,
} from "../testing/front-desk-api";
import { RoomBoard } from "./room-board.client";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

async function show(board: Partial<Board>, { opensBookings = true } = {}) {
  const api = createFrontDeskApi({ board: boardOf(board) });
  server.use(...api.handlers);
  const { queryClient } = renderWithProviders(
    <RoomBoard staffId={ME} opensBookings={opensBookings} />,
  );
  await screen.findByRole("heading", { name: "Arrivals" });
  return { ...api, queryClient, user: userEvent.setup() };
}

const list = (name: string) => within(screen.getByRole("list", { name }));
const tile = (number: string) => list("Rooms").getByText(number).closest("li")!;
const row = (name: string, guest: string) => list(name).getByText(guest).closest("li")!;

describe("RoomBoard", () => {
  it("marks the rooms due out and the arrivals today (Morning view)", async () => {
    await show({
      rooms: [
        roomOf("101", occupiedBy("Ahmed Ali", { checkOutDate: "2026-12-30", dueOut: true })),
        roomOf("102", {
          status: "dirty",
          arrival: { bookingId: "b2", guestName: "Saba Haile", late: false },
        }),
        roomOf("103", { arrival: { bookingId: "b3", guestName: "Yonas Bekele", late: true } }),
        roomOf("104", occupiedBy("Liya Bekele")),
      ],
      arrivals: [
        bookingOf("Saba Haile", { room: { id: "room-102", number: "102" } }),
        bookingOf("Nardos Alemu"),
        bookingOf("Yonas Bekele", { late: true, checkInDate: "2026-12-29" }),
        bookingOf("Rahel Abebe", { notClosed: true, checkOutDate: "2026-12-30" }),
      ],
      departures: [
        bookingOf("Ahmed Ali", {
          status: "checked_in",
          room: { id: "room-101", number: "101" },
          dueOut: true,
        }),
      ],
    });
    expect(tile("101")).toHaveTextContent("Deluxe DoubleAhmed AliUntil Wed 30 DecOccupiedDue out");
    expect(tile("102")).toHaveTextContent("Arriving: Saba HaileNeeds cleaningArrives today");
    expect(tile("103")).toHaveTextContent("Arriving: Yonas BekeleReadyLate");
    expect(tile("104")).not.toHaveTextContent("Due out");

    expect(row("Arrivals", "Saba Haile")).toHaveTextContent("Room 102");
    expect(row("Arrivals", "Nardos Alemu")).toHaveTextContent(
      "Any Deluxe DoubleWed 30 Dec to Fri 1 Jan",
    );
    expect(row("Arrivals", "Yonas Bekele")).toHaveTextContent("Late");
    expect(row("Arrivals", "Rahel Abebe")).toHaveTextContent("Not closed");
    expect(row("Departures", "Ahmed Ali")).toHaveTextContent("Due out");
  });

  it("marks a guest still in after the check-out time (Overdue departure)", async () => {
    await show({ rooms: [roomOf("101", occupiedBy("Ahmed", { dueOut: true, overdue: true }))] });
    expect(tile("101")).toHaveTextContent("Overdue");
    expect(tile("101")).not.toHaveTextContent("Due out");
  });

  it("shows the venue's date and the times the API answers (Default times)", async () => {
    await show({ today: "2026-12-12", checkInTime: "13:30" });
    expect(screen.getByText("Sat 12 Dec").parentElement).toHaveTextContent(
      "Check-in from 13:30, check-out by 11:00.",
    );
  });

  it("shows a vacant room, what is wrong with one, and a legend", async () => {
    await show({
      rooms: [
        roomOf("101"),
        roomOf("102", { status: "out_of_order", outOfOrderNote: "Broken shower" }),
      ],
    });
    expect(tile("101")).toHaveTextContent("VacantReady");
    expect(tile("102")).toHaveTextContent("Broken showerOut of order");
    expect(within(tile("101")).queryByRole("link")).not.toBeInTheDocument();
    expect(list("Room colours").getAllByRole("listitem")).toHaveLength(5);
  });

  it("shows a balance only when the API sends one, nothing owed included", async () => {
    await show({
      rooms: [
        roomOf("101", occupiedBy("Ahmed", { balance: 350_000 })),
        roomOf("102", occupiedBy("Liya", { balance: 0 })),
        roomOf("103", occupiedBy("Saba")),
      ],
    });
    expect(tile("101")).toHaveTextContent("Balance 3,500.00 ETB");
    expect(tile("102")).toHaveTextContent("Balance 0.00 ETB");
    expect(tile("103")).not.toHaveTextContent("Balance");
  });

  it("opens the booking a tile or a row is about", async () => {
    await show({
      rooms: [
        roomOf("101", {
          ...occupiedBy("Ahmed"),
          arrival: { bookingId: "next", guestName: "Saba", late: false },
        }),
      ],
      arrivals: [bookingOf("Saba", { id: "next" })],
    });
    expect(within(tile("101")).getByRole("link")).toHaveAttribute(
      "href",
      "/bookings/booking-Ahmed",
    );
    expect(within(row("Arrivals", "Saba")).getByRole("link")).toHaveAttribute(
      "href",
      "/bookings/next",
    );
  });

  it("has no links for someone without the Bookings screen", async () => {
    await show(
      { rooms: [roomOf("101", occupiedBy("Ahmed"))], arrivals: [bookingOf("Saba")] },
      { opensBookings: false },
    );
    expect(tile("101")).toHaveTextContent("Ahmed");
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("has the API's counts on its chips, which choose the tiles", async () => {
    const { user } = await show({
      counts: {
        inHouse: 1,
        arrivals: 3,
        dueOut: 0,
        needsCleaning: 0,
        outOfOrder: 0,
        vacantReady: 1,
      },
      rooms: [roomOf("101", occupiedBy("Ahmed")), roomOf("102")],
      arrivals: [bookingOf("Saba")],
    });
    const chip = (name: string) => screen.getByRole("button", { name });
    expect(chip("All rooms 2")).toHaveAttribute("aria-pressed", "true");
    await user.click(chip("In house 1"));
    expect(list("Rooms").getAllByRole("listitem")).toHaveLength(1);
    expect(tile("101")).toBeVisible();

    await user.click(chip("Arrivals 3"));
    expect(screen.getByText("No rooms to show here.")).toBeVisible();
    expect(
      screen.getByText("Arrivals with no room yet are only in the Arrivals list."),
    ).toBeVisible();
  });

  it("warns of the nights a type is overbooked, and only then", async () => {
    const { state, queryClient } = await show({});
    expect(screen.queryByRole("region", { name: "Overbooked" })).not.toBeInTheDocument();
    state.board = boardOf({
      overbooked: [
        {
          roomType: { id: "type-double", name: "Deluxe Double" },
          nights: [{ date: "2027-01-01", over: 1 }],
        },
      ],
    });
    // What the staff frame's listener does on a signal (ARCH-007 §7).
    await queryClient.invalidateQueries();
    expect(await screen.findByRole("region", { name: "Overbooked" })).toHaveTextContent(
      "Deluxe Double: 1 room short on the night of Fri 1 Jan",
    );
  });

  it("says so when the board cannot be read", async () => {
    createFrontDeskApi();
    server.use(http.get("*/api/v1/inn/board", () => HttpResponse.json(null, { status: 500 })));
    renderWithProviders(<RoomBoard staffId={ME} opensBookings />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Couldn't load the room board");
  });

  it("offers a new booking only to someone who has the Bookings screen", async () => {
    await show({});
    expect(screen.getByRole("button", { name: "New booking" })).toBeVisible();
    cleanup();
    await show({}, { opensBookings: false });
    expect(screen.queryByRole("button", { name: "New booking" })).not.toBeInTheDocument();
  });
});
