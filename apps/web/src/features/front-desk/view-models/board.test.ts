import { describe, expect, it } from "vitest";
import { occupiedBy, roomOf } from "../testing/front-desk-api";
import { bookingInRoom, FILTERS, shortTexts } from "./board";

describe("FILTERS", () => {
  const arrival = { bookingId: "b1", guestName: "Saba", late: false };
  const rooms = [
    roomOf("101"),
    roomOf("102", { arrival }),
    roomOf("103", occupiedBy("Ahmed")),
    roomOf("104", occupiedBy("Liya", { dueOut: true })),
    roomOf("105", { status: "dirty", arrival }),
    roomOf("106", { status: "cleaning" }),
    roomOf("107", { status: "out_of_order" }),
  ];
  it.each([
    ["all", ["101", "102", "103", "104", "105", "106", "107"]],
    ["in_house", ["103", "104"]],
    ["arrivals", ["102", "105"]],
    ["due_out", ["104"]],
    ["needs_cleaning", ["105", "106"]],
    ["out_of_order", ["107"]],
    ["vacant_ready", ["101", "102"]],
  ])("%s holds its rooms", (filter, numbers) => {
    const { holds } = FILTERS.find(({ value }) => value === filter)!;
    expect(rooms.filter(holds).map(({ number }) => number)).toEqual(numbers);
  });
});

describe("bookingInRoom", () => {
  it("is the guest's in the room before the one arriving", () => {
    const arrival = { bookingId: "arriving", guestName: "Saba", late: false };
    expect(bookingInRoom(roomOf("104", { ...occupiedBy("Ahmed"), arrival }))).toBe("booking-Ahmed");
    expect(bookingInRoom(roomOf("104", { arrival }))).toBe("arriving");
    expect(bookingInRoom(roomOf("104"))).toBeNull();
  });
});

describe("shortTexts", () => {
  it("joins nights in a row that are short by the same number", () => {
    expect(
      shortTexts([
        { date: "2026-12-30", over: 1 },
        { date: "2026-12-31", over: 2 },
        { date: "2027-01-01", over: 2 },
        { date: "2027-01-05", over: 2 },
      ]),
    ).toEqual([
      "1 room short on the night of Wed 30 Dec",
      "2 rooms short on the nights of Thu 31 Dec to Fri 1 Jan",
      "2 rooms short on the night of Tue 5 Jan",
    ]);
  });
});
