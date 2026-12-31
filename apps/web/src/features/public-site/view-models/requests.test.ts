import { REQUEST_MESSAGES } from "@waldo/contracts";
import { describe, expect, it } from "vitest";
import {
  closedMessage,
  EMPTY_LOUNGE,
  EMPTY_ROOM,
  NOT_SENT,
  problemsLeft,
  readLoungeRequest,
  readRoomRequest,
  requestAnswer,
  STILL_SENDING,
  tokenAnswer,
} from "./requests";

const TYPE = "01900000-0000-7000-8000-000000000001";
const room = {
  ...EMPTY_ROOM,
  guestName: " Abebe Kebede ",
  phone: "0911 234 567",
  checkInDate: "2027-01-12",
  checkOutDate: "2027-01-14",
};
const lounge = {
  ...EMPTY_LOUNGE,
  guestName: "Saba Tesfaye",
  phone: "+44 7700 900123",
  date: "2027-01-20",
  time: "20:00",
};

describe("the room form", () => {
  it("sends what was typed, without what was left open", () => {
    expect(readRoomRequest(room, "").content).toEqual({
      guestName: "Abebe Kebede",
      phone: "+251911234567",
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      guests: 2,
    });
  });

  it("sends the room type, the note and the hidden field when there are any", () => {
    const { content } = readRoomRequest({ ...room, roomTypeId: TYPE, note: " Late " }, "spam");
    expect(content).toMatchObject({ roomTypeId: TYPE, note: "Late", website: "spam" });
  });

  it("names everything that is missing, but not the token", () => {
    expect(readRoomRequest({ ...EMPTY_ROOM, guests: "" }, "").problems).toEqual({
      guestName: REQUEST_MESSAGES.nameMissing,
      phone: REQUEST_MESSAGES.phone,
      checkInDate: REQUEST_MESSAGES.checkInMissing,
      checkOutDate: REQUEST_MESSAGES.checkOutMissing,
      guests: REQUEST_MESSAGES.guestsMissing,
    });
  });

  it.each([
    ["on the day of check-in", "2027-01-12", REQUEST_MESSAGES.checkOutBeforeCheckIn],
    ["before check-in", "2027-01-11", REQUEST_MESSAGES.checkOutBeforeCheckIn],
    ["after 61 nights", "2027-03-14", REQUEST_MESSAGES.stayTooLong],
  ])("flags a check-out %s, whatever else is wrong", (_when, checkOutDate, message) => {
    expect(readRoomRequest({ ...room, checkOutDate }, "").problems).toEqual({
      checkOutDate: message,
    });
    const { problems } = readRoomRequest({ ...room, checkOutDate, guests: "two" }, "");
    expect(problems).toEqual({
      checkOutDate: message,
      guests: REQUEST_MESSAGES.guestsMissing,
    });
  });
});

describe("the table form", () => {
  it("sends what was typed", () => {
    expect(readLoungeRequest({ ...lounge, partySize: " 6 " }, "").content).toEqual({
      guestName: "Saba Tesfaye",
      phone: "+447700900123",
      date: "2027-01-20",
      time: "20:00",
      partySize: 6,
    });
  });

  it("asks a party of 120 to call", () => {
    expect(readLoungeRequest({ ...lounge, partySize: "120" }, "").problems).toEqual({
      partySize: REQUEST_MESSAGES.partyTooLarge,
    });
  });
});

describe("the messages under the fields", () => {
  it("go when their field, or the one they depend on, is typed again", () => {
    const problems = { guestName: "a", guests: "b", roomTypeId: "c", checkOutDate: "d" };
    expect(problemsLeft(problems, ["roomTypeId"])).toEqual({ guestName: "a", checkOutDate: "d" });
    expect(problemsLeft(problems, ["checkInDate"])).toEqual({
      guestName: "a",
      guests: "b",
      roomTypeId: "c",
    });
  });
});

describe("the closed message", () => {
  it("names the phone when there is one", () => {
    expect(closedMessage("+251 900 000 000")).toBe(
      "Online requests are closed. Please call Flamingo on +251 900 000 000.",
    );
    expect(closedMessage(null)).toBe("Online requests are closed. Please call Flamingo.");
  });
});

const refused = (code: string, message: string, details?: object) => ({
  error: { code, message, ...(details && { details }) },
});

describe("the server's answer", () => {
  it("is received only when it says so", () => {
    const { received } = REQUEST_MESSAGES;
    expect(requestAnswer(201, { data: { message: received } })).toEqual({
      step: "received",
      message: received,
    });
    for (const body of [null, {}, "<html>"]) {
      expect(requestAnswer(201, body)).toEqual({
        step: "failed",
        message: NOT_SENT,
        settled: false,
      });
    }
  });

  it("puts each message under its field", () => {
    const fields = [
      { field: "checkInDate", messages: [REQUEST_MESSAGES.checkInPast, "second"] },
      { field: "guests", messages: ["A Deluxe room takes at most 3 guests"] },
    ];
    expect(requestAnswer(422, refused("validation", "x", { fields }))).toEqual({
      step: "refused",
      problems: {
        checkInDate: REQUEST_MESSAGES.checkInPast,
        guests: "A Deluxe room takes at most 3 guests",
      },
    });
  });

  it("is an expired form, not a field, when the token is refused", () => {
    const fields = [{ field: "formToken", messages: [REQUEST_MESSAGES.formToken] }];
    expect(requestAnswer(422, refused("validation", "x", { fields }))).toEqual({ step: "expired" });
  });

  it("never blames a field the form does not have", () => {
    const fields = [{ field: "Idempotency-Key", messages: ["x"] }];
    for (const details of [{ fields }, undefined]) {
      expect(requestAnswer(422, refused("validation", "x", details))).toEqual({
        step: "failed",
        message: NOT_SENT,
        settled: true,
      });
    }
  });

  it("closes the form only for a module that is off", () => {
    const off = refused("forbidden", "Closed.", { reason: "module-off" });
    expect(requestAnswer(403, off)).toEqual({ step: "closed", message: "Closed." });
    expect(requestAnswer(403, null)).toMatchObject({ step: "failed", message: NOT_SENT });
  });

  it("shows the server's words for a limit, and is over only for the phone's", () => {
    const phone = refused("rate_limited", "You have sent 5", { reason: "phone_limit" });
    expect(requestAnswer(429, phone)).toEqual({
      step: "failed",
      message: "You have sent 5",
      settled: true,
    });
    expect(requestAnswer(429, refused("rate_limited", "Too many"))).toEqual({
      step: "failed",
      message: "Too many",
      settled: false,
    });
    expect(requestAnswer(429, null)).toMatchObject({
      message: REQUEST_MESSAGES.tooManyFromAddress,
    });
  });

  it("asks to wait while the first copy is still being handled", () => {
    expect(requestAnswer(409, refused("conflict", "x"))).toEqual({
      step: "failed",
      message: STILL_SENDING,
      settled: false,
    });
  });

  it("gives the token, or why there is none", () => {
    expect(tokenAnswer(200, { data: { token: "1.mac" } })).toBe("1.mac");
    expect(tokenAnswer(200, null)).toMatchObject({ step: "failed" });
    expect(tokenAnswer(403, refused("forbidden", "Closed.", { reason: "module-off" }))).toEqual({
      step: "closed",
      message: "Closed.",
    });
  });
});
