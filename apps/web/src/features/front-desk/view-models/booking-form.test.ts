import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { detailsOf, DOUBLE, refOf, TWIN } from "../testing/front-desk-api";
import {
  allowedDraft,
  changeRefusalOf,
  draftOf,
  freeText,
  isBookingChanged,
  newDraft,
  nightsListText,
  readBooking,
  roomsToChoose,
  stayOf,
  surnameOf,
  withCheckIn,
  withoutBooking,
  type BookingDraft,
  type TypeAvailability,
} from "./booking-form";

const draft = (over: Partial<BookingDraft> = {}): BookingDraft => ({
  ...newDraft({ today: "2026-12-30" }),
  fullName: "Saba Haile",
  phone: "0911 700 800",
  roomTypeId: DOUBLE.id,
  ...over,
});

const type = (free: Record<string, number>, over: Partial<TypeAvailability> = {}) =>
  ({
    roomType: DOUBLE,
    maxGuests: 2,
    nightlyRate: 350_000,
    capacity: 2,
    nights: Object.entries(free).map(([date, count]) => ({ date, free: count })),
    freeRooms: [{ ...refOf("104"), status: "ready" }],
    ...over,
  }) satisfies TypeAvailability;

describe("the booking as typed", () => {
  it("starts with one night from the API's today, over a new year too", () => {
    expect(newDraft({ today: "2026-12-31" })).toMatchObject({
      checkInDate: "2026-12-31",
      checkOutDate: "2027-01-01",
    });
  });

  it("fills in the surname with the last word of the name, until it is changed", () => {
    expect(surnameOf(draft({ fullName: " Saba  Haile Bekele " }))).toBe("Bekele");
    expect(surnameOf(draft({ fullName: "Saba Haile", surname: "" }))).toBe("");
    expect(draftOf(detailsOf()).surname).toBeNull();
    const { guest } = detailsOf();
    expect(draftOf(detailsOf({ guest: { ...guest, surname: "Ahmed" } })).surname).toBe("Ahmed");
  });

  it("moves the check-out only when the check-in passes it", () => {
    const stay = { checkOutDate: "2027-01-02" };
    expect(withCheckIn(stay, "2027-01-01").checkOutDate).toBe("2027-01-02");
    expect(withCheckIn(stay, "2027-01-02").checkOutDate).toBe("2027-01-03");
    expect(withCheckIn(stay, "").checkOutDate).toBe("2027-01-02");
  });

  it("sends a type, or a room without its type", () => {
    expect(readBooking(draft()).details).toEqual({
      fullName: "Saba Haile",
      surname: "Haile",
      phone: "0911700800",
      guests: 1,
      checkInDate: "2026-12-30",
      checkOutDate: "2026-12-31",
      roomTypeId: DOUBLE.id,
    });
    const { details } = readBooking(draft({ room: refOf("104"), note: " Late " }));
    expect(details).toMatchObject({ roomId: refOf("104").id, note: "Late" });
    expect(details).not.toHaveProperty("roomTypeId");
  });

  it("names everything that is wrong at once", () => {
    const { problems } = readBooking(
      draft({
        fullName: " ",
        phone: "12",
        guests: "two",
        checkOutDate: "2026-12-30",
        roomTypeId: null,
      }),
    );
    expect(problems).toEqual({
      fullName: "Enter the guest's name",
      surname: "Enter the guest's surname",
      phone: expect.stringContaining("Enter the guest's phone number"),
      guests: "Enter a whole number of guests",
      checkOutDate: "Choose a check-out date after the check-in date",
      roomTypeId: "Choose a room type",
    });
  });

  it("asks for free rooms only for dates that make a stay", () => {
    const from = "2026-12-30";
    expect(stayOf({ checkInDate: from, checkOutDate: "2027-02-28" })).toEqual({
      from,
      to: "2027-02-28",
    });
    for (const checkOutDate of ["", from, "2027-03-01"]) {
      expect(stayOf({ checkInDate: from, checkOutDate })).toBeNull();
    }
  });

  it("keeps the stay as saved after check-in, whatever was typed before", () => {
    const saved = detailsOf({ status: "checked_in", room: refOf("104") });
    const typed = { ...draftOf(saved), fullName: "Ahmed Aly", guests: "5", room: null };
    expect(allowedDraft(typed, saved)).toEqual({ ...draftOf(saved), fullName: "Ahmed Aly" });
    expect(isBookingChanged(draftOf(saved), saved)).toBe(false);
    expect(isBookingChanged(typed, saved)).toBe(true);
  });
});

describe("the free counts", () => {
  it("counts the rooms free on every night, or names the full nights", () => {
    expect(freeText(type({ "2026-12-12": 2, "2026-12-13": 1 }))).toBe("1 room free");
    expect(freeText(type({ "2026-12-12": 2 }))).toBe("2 rooms free");
    expect(freeText(type({ "2026-12-12": 1, "2026-12-13": 0 }))).toBe(
      "Full on the night of Sun 13 Dec",
    );
    expect(freeText(type({ "2026-12-12": 0 }, { capacity: 0 }))).toBe("No rooms in service");
    expect(nightsListText(["2026-12-13", "2026-12-14", "2026-12-15", "2026-12-17"])).toBe(
      "Sun 13 Dec to Tue 15 Dec, Thu 17 Dec",
    );
  });

  it("offers no room of a full type: bookings for any room need it", () => {
    expect(roomsToChoose(type({ "2026-12-12": 1 }))).toHaveLength(1);
    expect(roomsToChoose(type({ "2026-12-12": 0 }))).toEqual([]);
    expect(roomsToChoose(undefined)).toEqual([]);
  });

  it("gives a booking being changed its own nights back, and only those", () => {
    const booking = detailsOf({ checkInDate: "2026-12-12", checkOutDate: "2026-12-14" });
    const nights = { "2026-12-12": 0, "2026-12-13": 2, "2026-12-14": 0 };
    const [own, other] = withoutBooking([type(nights), type(nights, { roomType: TWIN })], booking);
    expect(own!.nights.map(({ free }) => free)).toEqual([1, 2, 0]);
    expect(other!.nights.map(({ free }) => free)).toEqual([0, 2, 0]);
  });
});

it("says that someone else was first, also when they checked the guest in", () => {
  const conflict = (reason: string) => new ApiError(409, "conflict", "No", { reason });
  for (const error of [new ApiError(409, "record_changed", "No"), conflict("checked_in")]) {
    expect(changeRefusalOf(error).message).toMatch(/^Someone else changed this booking first/);
  }
  expect(changeRefusalOf(conflict("no_room_free")).message).toBe("No");
});
