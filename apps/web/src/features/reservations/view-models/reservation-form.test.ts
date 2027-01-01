import { ApiError } from "@waldo/api-client";
import { describe, expect, it } from "vitest";
import { venueClock } from "@/shared/venue-clock";
import { atTable, booking } from "../testing/reservations-api";
import {
  bookedText,
  canChange,
  changeOf,
  draftOf,
  endText,
  LENGTHS,
  newDraft,
  placeGroups,
  readReservation,
  requestDraft,
  reservationRefusalOf,
  saysTheSame,
  warningIn,
  type ReservationDraft,
} from "./reservation-form";

const addis = venueClock("Africa/Addis_Ababa");

/** As in the spec: Saba at V1, 6 guests, Friday 21:00 for 3 hours. */
const draft: ReservationDraft = {
  guestName: " Saba ",
  phone: "0911 234 567",
  partySize: "6",
  date: "2027-01-08",
  time: "21:00",
  minutes: 180,
  place: { kind: "table", id: "0198f000-0000-7000-8000-000000000001", label: "V1, VIP" },
  note: " ",
};
const saba = booking("Saba", { ...atTable("V1"), phone: "+251911700800" });

describe("newDraft", () => {
  it("is today at 19:00, where the venue is", () => {
    // 01:00 on the 31st there.
    const start = newDraft(new Date("2026-12-30T22:00:00.000Z"), addis);
    expect(start).toMatchObject({ date: "2026-12-31", time: "19:00", minutes: null, place: null });
  });

  it("asks for the time once 19:00 has come", () => {
    expect(newDraft(new Date("2026-12-30T16:00:00.000Z"), addis)).toMatchObject({
      date: "2026-12-30",
      time: "",
    });
  });
});

describe("readReservation", () => {
  it("is the booking to send, without an empty note", () => {
    expect(readReservation(draft)).toEqual({
      details: {
        guestName: "Saba",
        phone: "0911234567",
        partySize: 6,
        date: "2027-01-08",
        time: "21:00",
        minutes: 180,
        tableId: draft.place!.id,
      },
    });
  });

  it("names a section for any of its tables, and no length when none is known", () => {
    const { details } = readReservation({
      ...draft,
      minutes: null,
      place: { ...draft.place!, kind: "section" },
    });
    expect(details).toMatchObject({ sectionId: draft.place!.id });
    expect(details).not.toHaveProperty("tableId");
    expect(details).not.toHaveProperty("minutes");
  });

  it("says everything that is missing at once", () => {
    const { problems } = readReservation({
      ...draft,
      guestName: " ",
      phone: "12",
      partySize: "two",
      date: "",
      time: "",
      place: null,
    });
    expect(problems).toEqual({
      guestName: "Enter the guest's name",
      phone: "Enter the guest's phone number, such as 0911 234 567 or +44 7700 900123",
      partySize: "Enter a whole number of guests",
      date: "Choose a date",
      time: "Choose a start time, such as 21:00",
      tableId: "Choose a table or a section",
    });
  });
});

describe("a change", () => {
  it("starts from the saved booking, on the venue's clock", () => {
    expect(draftOf(booking("Rahel", { startsAt: "2026-12-30T21:30:00.000Z" }), addis)).toEqual({
      guestName: "Rahel",
      phone: "",
      partySize: "4",
      date: "2026-12-31",
      time: "00:30",
      minutes: 120,
      place: { kind: "section", id: "section-1", label: "Any table in Lounge" },
      note: "",
    });
    expect(draftOf(saba, addis).place).toEqual({
      kind: "table",
      id: "table-V1",
      label: "V1, Lounge",
    });
  });

  it("sends the whole booking with its version and its length", () => {
    const { minutes: _, ...details } = readReservation(draft).details!;
    expect(changeOf(details, { minutes: 120, version: 3 })).toEqual({
      ...details,
      minutes: 120,
      version: 3,
    });
  });

  it("is only for a booked one whose phone the person sees, since the phone is sent back", () => {
    expect(canChange(saba)).toBe(true);
    expect(canChange({ status: "seated", phone: "+251911700800" })).toBe(false);
    expect(canChange({ status: "booked" })).toBe(false);
  });

  it("knows when nothing is different", () => {
    const id = draft.place!.id;
    const saved = { ...saba, table: { id, label: "V1", seats: 6 } };
    const { details } = readReservation(draftOf(saved, addis));
    expect(saysTheSame(details!, saved, addis)).toBe(true);
    expect(saysTheSame({ ...details!, partySize: 5 }, saved, addis)).toBe(false);
  });
});

describe("requestDraft", () => {
  const asked = {
    guestName: "Saba",
    phone: "+251911700800",
    partySize: 6,
    date: "2027-01-08",
    time: "21:00",
    minutes: 120,
  };
  const sectionId = "0198f000-0000-7000-8000-00000000000a";

  it("starts from the request, at any table of the section the guest chose", () => {
    const start = requestDraft({ ...asked, sectionId, note: "Birthday" }, "Terrace");
    expect(start.place).toEqual({
      kind: "section",
      id: sectionId,
      label: "Any table in Terrace",
    });
    // What is sent is what was asked for.
    expect(readReservation(start).details).toEqual({ ...asked, sectionId, note: "Birthday" });
  });

  it("leaves the place open when the guest chose none", () => {
    expect(requestDraft(asked, null)).toMatchObject({ place: null, note: "" });
  });
});

describe("the choices", () => {
  it("offers any table of each section, then each table with its seats", () => {
    const groups = placeGroups([
      { id: "s", name: "VIP", tables: [{ id: "t", label: "V1", seats: 6 }] },
    ]);
    expect(groups).toEqual([
      {
        name: "VIP",
        places: [
          { kind: "section", id: "s", label: "Any table in VIP", says: "Any table in VIP" },
          { kind: "table", id: "t", label: "V1, VIP", says: "V1, seats 6" },
        ],
      },
    ]);
  });

  it("offers 30 minutes to 12 hours, by the quarter", () => {
    expect([LENGTHS[0], LENGTHS[1], LENGTHS.at(-1)]).toEqual([30, 45, 720]);
  });

  it.each([
    ["21:00", 180, "Until 00:00 the next day."],
    ["19:00", 120, "Until 21:00."],
    ["23:45", 30, "Until 00:15 the next day."],
    ["", 120, null],
    ["19:00", null, null],
  ])("from %s for %s minutes: %s", (time, minutes, said) => {
    expect(endText(time, minutes)).toBe(said);
  });
});

describe("what came back", () => {
  const conflict = (reason: string) => new ApiError(409, "conflict", "The API's words", { reason });
  const warning = (error: Error) => warningIn(error, reservationRefusalOf(error));

  it("can be confirmed when it is a warning", () => {
    expect(warning(conflict("over_capacity"))).toEqual({
      message: "The API's words",
      confirm: { confirmOverCapacity: true },
    });
    expect(warning(conflict("section_full"))?.confirm).toEqual({ confirmSectionFull: true });
  });

  it("can't when it is an overlap, or anything else", () => {
    expect(warning(conflict("overlap"))).toBeNull();
    expect(warning(conflict("not_booked"))).toBeNull();
    expect(warning(new Error("offline"))).toBeNull();
  });

  it("says where and when", () => {
    expect(bookedText({ ...saba, endsAt: "2026-12-30T21:00:00.000Z" }, addis)).toBe(
      "Booked Saba: V1, Wed 30 Dec, 20:00 to 00:00 the next day.",
    );
    expect(bookedText(booking("Rahel"), addis)).toBe(
      "Booked Rahel: any table in Lounge, Wed 30 Dec, 20:00 to 22:00.",
    );
  });
});
