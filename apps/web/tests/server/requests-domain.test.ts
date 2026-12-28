import { REQUEST_MESSAGES } from "@waldo/contracts";
import {
  availabilityOf,
  closedMessage,
  DATE_PASSED,
  datePassed,
  decodeRequestCursor,
  encodeRequestCursor,
  formTokenVerdict,
  isHoneypotFilled,
  nextRequestStatus,
  normalisePhone,
  phoneLimitMessage,
  requestNoticeTitle,
  reservationPrefill,
  roomPrefill,
  roomsTooSmallMessage,
  stayRange,
  toRequestView,
  typeTooSmallMessage,
  type RequestViewRecord,
} from "@waldo/core/requests";
import { describe, expect, it } from "vitest";

/**
 * The requests domain (FEATURE-0801 task 1.4; EPIC-08/D1 to D5, D9, D10,
 * D15): the phone, the transitions, "Date passed", the prefills, the
 * availability hint, the notice title, the cursor codec and the form
 * token's age. Pure, no database.
 */

const TZ = "Africa/Addis_Ababa";
const ID = "0194f5a0-0000-7000-8000-000000000001";
const OTHER = "0194f5a0-0000-7000-8000-000000000002";
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
/** An instant from the venue's wall clock (UTC+3). */
const local = (value: string) => new Date(`${value}:00+03:00`);

describe("the phone (D4)", () => {
  it("is one phone however it is written (Phone written differently)", () => {
    expect(["0911 234 567", "251911234567", "+251 911 234 567"].map(normalisePhone)).toEqual([
      "+251911234567",
      "+251911234567",
      "+251911234567",
    ]);
  });
});

describe("the transitions (D2)", () => {
  it("decides an open request once, and never a decided one", () => {
    expect(nextRequestStatus("open", "confirm")).toBe("confirmed");
    expect(nextRequestStatus("open", "decline")).toBe("declined");
    for (const status of ["confirmed", "declined"] as const) {
      expect(nextRequestStatus(status, "confirm")).toBeNull();
      expect(nextRequestStatus(status, "decline")).toBeNull();
    }
  });
});

describe("Date passed (D3)", () => {
  const room = (checkIn: string) =>
    ({ kind: "room", checkInDate: date(checkIn), startsAt: null }) as const;
  const lounge = (startsAt: Date) => ({ kind: "lounge", checkInDate: null, startsAt }) as const;

  it("has not passed for a room request for today, and has for yesterday", () => {
    // 01:00 on 15 January in Addis Ababa: still 14 January in UTC.
    const now = local("2027-01-15T01:00");
    expect(datePassed(room("2027-01-15"), now, TZ)).toBe(false);
    expect(datePassed(room("2027-01-16"), now, TZ)).toBe(false);
    expect(datePassed(room("2027-01-14"), now, TZ)).toBe(true);
  });

  it("has passed for a lounge request from its start", () => {
    const start = local("2027-01-20T20:00");
    expect(datePassed(lounge(start), new Date(start.getTime() - 1), TZ)).toBe(false);
    expect(datePassed(lounge(start), start, TZ)).toBe(true);
    expect(datePassed(lounge(start), new Date(start.getTime() + 60_000), TZ)).toBe(true);
  });
});

describe("the prefills (D9)", () => {
  it("prefills the booking, the name's last word as the surname", () => {
    expect(
      roomPrefill({
        guestName: "Abebe Kebede Tola",
        phone: "+251911234567",
        partySize: 2,
        checkInDate: date("2027-01-12"),
        checkOutDate: date("2027-01-14"),
        roomTypeId: ID,
        note: "Arriving late",
      }),
    ).toEqual({
      fullName: "Abebe Kebede Tola",
      surname: "Tola",
      phone: "+251911234567",
      guests: 2,
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
      roomTypeId: ID,
      note: "Arriving late",
    });
  });

  it("leaves out the room type and note when there are none", () => {
    const prefill = roomPrefill({
      guestName: "Lulit",
      phone: "+251911234567",
      partySize: 3,
      checkInDate: date("2027-01-12"),
      checkOutDate: date("2027-01-14"),
      roomTypeId: null,
      note: null,
    });
    expect(prefill).toEqual({
      fullName: "Lulit",
      surname: "Lulit",
      phone: "+251911234567",
      guests: 3,
      checkInDate: "2027-01-12",
      checkOutDate: "2027-01-14",
    });
  });

  it("prefills the reservation in local date and time with the default length", () => {
    expect(
      reservationPrefill(
        {
          guestName: "Saba Tesfaye",
          phone: "+251911234568",
          partySize: 6,
          startsAt: local("2027-01-20T20:00"),
          sectionId: ID,
          note: null,
        },
        TZ,
        120,
      ),
    ).toEqual({
      guestName: "Saba Tesfaye",
      phone: "+251911234568",
      partySize: 6,
      date: "2027-01-20",
      time: "20:00",
      minutes: 120,
      sectionId: ID,
    });
  });
});

describe("the availability hint (D10)", () => {
  it("shows the verdict, and Date passed over either", () => {
    expect(availabilityOf(false, { verdict: "free", freeCount: 2 })).toEqual({
      verdict: "free",
      freeCount: 2,
      fullNights: [],
    });
    expect(
      availabilityOf(false, { verdict: "not_available", freeCount: 0, fullNights: ["2027-01-13"] }),
    ).toEqual({ verdict: "not_available", freeCount: 0, fullNights: ["2027-01-13"] });
    expect(availabilityOf(true, { verdict: "free", freeCount: 4 })).toEqual(DATE_PASSED);
    expect(DATE_PASSED).toEqual({ verdict: "date_passed", freeCount: null, fullNights: [] });
  });
});

describe("the notice (D15)", () => {
  it("titles a room and a table request (New request reaches front desk)", () => {
    expect(
      requestNoticeTitle(
        {
          kind: "room",
          guestName: "Abebe Kebede",
          partySize: 2,
          checkInDate: date("2027-01-12"),
          checkOutDate: date("2027-01-14"),
        },
        TZ,
      ),
    ).toBe("Room request: Abebe Kebede, 12–14 Jan, 2 guests");
    // 20 January 2029 is a Saturday.
    expect(
      requestNoticeTitle(
        {
          kind: "lounge",
          guestName: "Saba Tesfaye",
          partySize: 6,
          startsAt: local("2029-01-20T20:00"),
        },
        TZ,
      ),
    ).toBe("Table request: Saba Tesfaye, Sat 20 Jan 20:00, 6 guests");
    expect(
      requestNoticeTitle(
        { kind: "lounge", guestName: "Mikias", partySize: 1, startsAt: local("2027-01-21T00:30") },
        TZ,
      ),
    ).toBe("Table request: Mikias, Thu 21 Jan 00:30, 1 guest");
  });

  it("names both months of a stay across them", () => {
    expect(stayRange("2027-01-30", "2027-02-02")).toBe("30 Jan–2 Feb");
    expect(stayRange("2027-12-31", "2028-01-02")).toBe("31 Dec–2 Jan");
  });

  it("names Flamingo's phone in the guest's messages when it is set", () => {
    expect(closedMessage("+251 900 000 000")).toBe(
      "Online requests are closed. Please call Flamingo on +251 900 000 000.",
    );
    expect(closedMessage(null)).toBe(REQUEST_MESSAGES.closedNoPhone);
    expect(phoneLimitMessage(5, "+251 900 000 000")).toBe(
      "You have sent 5 requests in 24 hours. Please call Flamingo on +251 900 000 000 instead.",
    );
    expect(phoneLimitMessage(5, null)).toBe(
      "You have sent 5 requests in 24 hours. Please call Flamingo instead.",
    );
    expect(typeTooSmallMessage("Deluxe", 3)).toBe("A Deluxe room takes at most 3 guests");
    expect(roomsTooSmallMessage(4)).toBe(
      "Our rooms take at most 4 guests. Please call us for a group",
    );
  });
});

describe("the cursor (D9)", () => {
  const key = { at: new Date("2027-01-12T09:00:00.000Z"), id: ID };

  it("reads back what its view gave", () => {
    for (const view of ["open", "confirmed", "declined"] as const) {
      expect(decodeRequestCursor(view, encodeRequestCursor(view, key))).toEqual(key);
    }
  });

  it("refuses a cursor of the other view, a broken one and one of the wrong shape", () => {
    expect(decodeRequestCursor("confirmed", encodeRequestCursor("open", key))).toBeNull();
    expect(decodeRequestCursor("open", encodeRequestCursor("declined", key))).toBeNull();
    const shaped = (value: unknown) =>
      Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
    for (const cursor of [
      "not a cursor",
      "e30",
      shaped({ v: "open", at: "yesterday", id: ID }),
      shaped({ v: "open", at: key.at.toISOString(), id: "1" }),
      shaped([1, 2]),
    ]) {
      expect(decodeRequestCursor("open", cursor)).toBeNull();
    }
  });
});

describe("the form token's age (D5)", () => {
  it("is too fast under 3 seconds and too old over 2 hours", () => {
    expect(formTokenVerdict(2_900)).toBe("too_fast");
    expect(formTokenVerdict(3_000)).toBe("fresh");
    expect(formTokenVerdict(2 * 60 * 60_000)).toBe("fresh");
    expect(formTokenVerdict(2 * 60 * 60_000 + 1_000)).toBe("expired");
    expect(formTokenVerdict(null)).toBe("expired");
    expect(formTokenVerdict(-1_000)).toBe("expired");
  });

  it("treats a filled hidden field as a bot's", () => {
    expect(isHoneypotFilled(undefined)).toBe(false);
    expect(isHoneypotFilled("  ")).toBe(false);
    expect(isHoneypotFilled("https://spam.example")).toBe(true);
  });
});

describe("the request view (D9)", () => {
  const record: RequestViewRecord = {
    id: ID,
    kind: "room",
    status: "confirmed",
    guestName: "Hiwot Lemma",
    phone: "+251920111005",
    partySize: 2,
    note: null,
    checkInDate: date("2027-01-12"),
    checkOutDate: date("2027-01-14"),
    startsAt: null,
    declineReason: null,
    decidedAt: new Date("2027-01-10T08:00:00.000Z"),
    createdAt: new Date("2027-01-09T08:00:00.000Z"),
    version: 1,
    roomType: { id: OTHER, name: "Deluxe" },
    section: null,
    decidedBy: { id: OTHER, name: "Ruth Assefa" },
    booking: {
      id: OTHER,
      status: "booked",
      checkInDate: date("2027-01-12"),
      checkOutDate: date("2027-01-14"),
      guest: { fullName: "Hiwot Lemma" },
    },
    reservation: null,
  };

  it("shows a decided room request with who decided and its booking", () => {
    expect(
      toRequestView(record, {
        now: new Date("2027-01-11T08:00:00Z"),
        timeZone: TZ,
        availability: { verdict: "free", freeCount: 1, fullNights: [] },
      }),
    ).toEqual({
      id: ID,
      kind: "room",
      status: "confirmed",
      guestName: "Hiwot Lemma",
      phone: "+251920111005",
      partySize: 2,
      note: null,
      room: {
        checkInDate: "2027-01-12",
        checkOutDate: "2027-01-14",
        nights: 2,
        roomType: { id: OTHER, name: "Deluxe" },
      },
      lounge: null,
      createdAt: "2027-01-09T08:00:00.000Z",
      datePassed: false,
      // Only an open request has the hint.
      availability: null,
      decidedBy: { id: OTHER, name: "Ruth Assefa" },
      decidedAt: "2027-01-10T08:00:00.000Z",
      declineReason: null,
      booking: { id: OTHER, status: "booked", label: "Hiwot Lemma, 12–14 Jan" },
      reservation: null,
      version: 1,
    });
  });

  it("shows a lounge request in local date and time", () => {
    const view = toRequestView(
      {
        ...record,
        kind: "lounge",
        status: "open",
        checkInDate: null,
        checkOutDate: null,
        startsAt: local("2027-01-20T20:00"),
        roomType: null,
        section: null,
        decidedAt: null,
        decidedBy: null,
        booking: null,
      },
      { now: local("2027-01-20T21:00"), timeZone: TZ },
    );
    expect(view).toMatchObject({
      room: null,
      lounge: {
        date: "2027-01-20",
        time: "20:00",
        startsAt: "2027-01-20T17:00:00.000Z",
        section: null,
      },
      datePassed: true,
      availability: null,
    });
  });
});
