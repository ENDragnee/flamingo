import { describe, expect, it } from "vitest";
import { typeOf } from "../testing/rooms-api";
import { isTypeChanged, readRoomType, roomTypeDraft } from "./room-types";

const saved = typeOf();
const draft = roomTypeDraft(saved);

describe("roomTypeDraft", () => {
  it("shows the rate in birr, with its santim only when it has some", () => {
    expect(draft).toEqual({
      name: "Deluxe Double",
      maxGuests: "2",
      nightlyRate: "3500",
      description: "Balcony",
    });
    expect(roomTypeDraft(typeOf({ nightlyRate: 350_050 })).nightlyRate).toBe("3500.50");
  });
});

describe("readRoomType", () => {
  it("reads what was typed, the rate as santim, and leaves out an empty description", () => {
    expect(
      readRoomType({
        name: " Suite ",
        maxGuests: "20",
        nightlyRate: "5,200.5",
        description: "  ",
      }),
    ).toEqual({ details: { name: "Suite", maxGuests: 20, nightlyRate: 520_050 } });
  });

  it("names what is missing", () => {
    const { problems } = readRoomType({
      name: " ",
      maxGuests: "",
      nightlyRate: "",
      description: "",
    });
    expect(Object.keys(problems ?? {})).toEqual(["name", "maxGuests", "nightlyRate"]);
  });

  it.each(["0", "21", "2.5", "-1", "two"])("refuses %s guests", (maxGuests) => {
    expect(readRoomType({ ...draft, maxGuests }).problems).toEqual({
      maxGuests: "Enter how many guests, from 1 to 20",
    });
  });

  it.each([
    ["0", "Enter a rate of at least 1 ETB"],
    ["0.99", "Enter a rate of at least 1 ETB"],
    ["99999999", "Enter a smaller rate"],
    ["-5", "Enter the rate in birr, like 3500 or 3500.50"],
  ])("refuses a rate of %s ETB", (nightlyRate, problem) => {
    expect(readRoomType({ ...draft, nightlyRate }).problems).toEqual({ nightlyRate: problem });
  });

  it("takes a rate of 1 ETB", () => {
    expect(readRoomType({ ...draft, nightlyRate: "1" }).details?.nightlyRate).toBe(100);
  });
});

describe("isTypeChanged", () => {
  it("compares what is meant, not how it is typed", () => {
    expect(isTypeChanged(draft, saved)).toBe(false);
    expect(isTypeChanged({ ...draft, nightlyRate: "3,500.00" }, saved)).toBe(false);
    expect(isTypeChanged({ ...draft, nightlyRate: "3800" }, saved)).toBe(true);
    expect(isTypeChanged({ ...draft, nightlyRate: "" }, saved)).toBe(true);
  });
});
