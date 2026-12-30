import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import {
  isSwitchedOff,
  readRoomCharge,
  roomChargedText,
  roomChargeRefusalOf,
  roomsChanged,
  SWITCHED_OFF,
} from "./room-charge";

const ROOMS = [{ roomId: "room-104", number: "104" }];
const typed = { roomId: "room-104", surname: "Ali", tip: "" };

const forbidden = (details?: object) => new ApiError(403, "forbidden", "Not yours", details);
const limited = (details?: object) => new ApiError(429, "rate_limited", "Too many", details);
const notOccupied = new ApiError(409, "conflict", "No guest is checked in to that room", {
  reason: "room_not_occupied",
});

describe("readRoomCharge", () => {
  it("sends the room, the surname without the spaces around it, and the tip in santim", () => {
    expect(readRoomCharge({ ...typed, surname: " Ali ", tip: "100.50" }, ROOMS)).toEqual({
      room: ROOMS[0],
      body: { roomId: "room-104", surname: "Ali", tip: 10_050 },
    });
  });

  it("leaves out a tip that is empty or nothing", () => {
    for (const tip of ["", "0"]) {
      expect(readRoomCharge({ ...typed, tip }, ROOMS)).toMatchObject({
        body: { roomId: "room-104", surname: "Ali" },
      });
      expect(readRoomCharge({ ...typed, tip }, ROOMS)).not.toHaveProperty("body.tip");
    }
  });

  it("names everything that is missing", () => {
    expect(readRoomCharge({ roomId: "", surname: " ", tip: "ten" }, ROOMS)).toEqual({
      problems: {
        roomId: "Choose a room",
        surname: "Enter the guest's surname",
        tip: "Enter an amount in birr, like 100 or 100.50",
      },
    });
  });

  it("asks for a room again when the one picked has left the list", () => {
    expect(readRoomCharge(typed, [])).toEqual({ problems: { roomId: "Choose a room" } });
  });
});

describe("roomChargedText", () => {
  const sent = { partId: "part-1", amountDue: 90_000, roomNumber: "104" };

  it('names the room, with the tip in the amount (spec "Tip on a room charge")', () => {
    const body = { roomId: "room-104", surname: "Ali" };
    expect(roomChargedText({ ...sent, body })).toBe("900.00 ETB charged to room 104.");
    expect(roomChargedText({ ...sent, body: { ...body, tip: 10_000 } })).toBe(
      "1,000.00 ETB charged to room 104, with a 100.00 ETB tip.",
    );
  });
});

describe("roomChargeRefusalOf", () => {
  it('says how long a room is refused (spec "Too many wrong surnames")', () => {
    const at = (details?: object) => roomChargeRefusalOf(limited(details)).fields["roomId"];
    const says = (wait: string) => `Too many wrong surnames. This room can't be charged ${wait}.`;
    expect(at({ retryAfter: 900 })).toBe(says("for 15 minutes"));
    expect(at({ retryAfter: 61 })).toBe(says("for 2 minutes"));
    expect(at({ retryAfter: 5 })).toBe(says("for 1 minute"));
    expect(at()).toBe(says("for now"));
  });

  it("says at the room that nobody is checked in to it", () => {
    expect(roomChargeRefusalOf(notOccupied).fields["roomId"]).toMatch(/^No guest is checked in/);
  });

  it("tells a switched-off inn from somebody else's bill", () => {
    expect(isSwitchedOff(forbidden())).toBe(true);
    expect(roomChargeRefusalOf(forbidden()).message).toBe(SWITCHED_OFF);
    expect(isSwitchedOff(forbidden({ reason: "not_owner" }))).toBe(false);
    expect(roomChargeRefusalOf(forbidden({ reason: "not_owner" })).message).toBe("Not yours");
  });
});

describe("roomsChanged", () => {
  it("is so once the room picked has no guest or is gone, not for a wrong surname", () => {
    expect(roomsChanged(notOccupied)).toBe(true);
    expect(roomsChanged(new ApiError(404, "not_found", "No such room"))).toBe(true);
    expect(roomsChanged(new ApiError(422, "validation", "Some fields are not valid"))).toBe(false);
  });
});
