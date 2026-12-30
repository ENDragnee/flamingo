import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { BOOKING, roomOf, TWIN } from "../testing/rooms-api";
import { isRoomChanged, readRoom, roomDraft, roomRefusalOf, stayText } from "./rooms";

const saved = roomOf();
const draft = roomDraft(saved);
const conflict = (details: object) => new ApiError(409, "conflict", "The API's words", details);

describe("readRoom", () => {
  it("reads what was typed", () => {
    expect(readRoom({ number: " 106 ", floor: "0", roomTypeId: TWIN.id })).toEqual({
      details: { number: "106", floor: 0, roomTypeId: TWIN.id },
    });
  });

  it("names what is missing", () => {
    expect(readRoom({ number: " ", floor: "", roomTypeId: "" }).problems).toEqual({
      number: "Enter a room number, like 106",
      floor: "Enter a floor from 0 to 99",
      roomTypeId: "Choose a room type",
    });
  });

  it.each(["100", "-1", "1.5", "first"])("refuses floor %s", (floor) => {
    expect(readRoom({ ...draft, floor }).problems).toEqual({
      floor: "Enter a floor from 0 to 99",
    });
  });
});

describe("isRoomChanged", () => {
  it("compares what is meant, not how it is typed", () => {
    expect(isRoomChanged(draft, saved)).toBe(false);
    expect(isRoomChanged({ ...draft, number: " 104", floor: "01" }, saved)).toBe(false);
    expect(isRoomChanged({ ...draft, floor: "2" }, saved)).toBe(true);
  });
});

describe("stayText", () => {
  it("gives the venue's dates as they stand", () => {
    expect(stayText(BOOKING)).toBe("Sat 12 Dec to Mon 14 Dec");
  });
});

describe("roomRefusalOf", () => {
  it("lists the bookings that hold the room", () => {
    const error = conflict({ reason: "room_has_booking", bookings: [BOOKING] });
    expect(roomRefusalOf(error, saved, "save")).toMatchObject({
      message: "Not saved: the type can't change while the room is booked.",
      bookings: [BOOKING],
    });
    expect(roomRefusalOf(error, saved, "remove")).toMatchObject({
      message: "Room 104 can't be removed while it is booked.",
      bookings: [BOOKING],
    });
  });

  it("still says why when the bookings can't be read", () => {
    const error = conflict({ reason: "room_has_booking", bookings: [{ id: 1 }] });
    expect(roomRefusalOf(error, saved, "remove").bookings).toEqual([]);
  });

  it("names the first night the type would be short of rooms", () => {
    const error = conflict({ reason: "type_full", night: "2026-12-12" });
    expect(roomRefusalOf(error, saved, "remove").message).toBe(
      "Room 104 can't be removed, because Twin would not have enough rooms for its bookings. The first night short is Sat 12 Dec.",
    );
  });

  it("puts a number already used at the number", () => {
    const error = conflict({
      reason: "duplicate_number",
      fields: [{ field: "number", messages: ["Another room has this number"] }],
    });
    expect(roomRefusalOf(error, saved, "save")).toMatchObject({
      fields: { number: "Another room has this number" },
      bookings: [],
    });
  });
});
