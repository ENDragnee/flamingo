import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  AUDIT_REDACTED_KEYS,
  bookingSchema,
  bookingWithContactSchema,
  changeRoomStatusSchema,
  checkInSchema,
  createBookingSchema,
  createRoomTypeSchema,
  folioPaymentSchema,
  moveRoomSchema,
  NOTIFICATION_KINDS,
  nightsBetween,
  realtimeEventSchema,
  reverseFolioLineSchema,
  roomChargeSchema,
  signalFor,
  startFolioChargeSchema,
  updateBookingSchema,
  updateInnSettingsSchema,
} from "./index";

/** The inn contracts (FEATURE-0601 task 1.4; EPIC-06/D8 to D25). */

const ID = "0194f5a0-0000-7000-8000-000000000001";
const ROOM_TYPE = "0194f5a0-0000-7000-8000-000000000002";

const fieldsOf = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join(".")) ?? [];

const booking = {
  fullName: "Yonas Kebede",
  surname: "Kebede",
  phone: "0911 223 344",
  guests: 2,
  checkInDate: "2026-12-12",
  checkOutDate: "2026-12-14",
  roomTypeId: ROOM_TYPE,
};

describe("the booking view", () => {
  const withContact = {
    id: ID,
    guest: {
      id: ID,
      fullName: "Yonas Kebede",
      surname: "Kebede",
      phone: "+251911223344",
      idDocumentType: "passport",
      idNumber: "EP1234567",
    },
    guests: 2,
    checkInDate: "2026-12-12",
    checkOutDate: "2026-12-14",
    nights: 2,
    roomType: { id: ROOM_TYPE, name: "Deluxe Double" },
    room: { id: ID, number: "104" },
    status: "checked_in",
    note: null,
    folioId: ID,
    createdBy: { id: ID, name: "Ruth Assefa" },
    createdAt: "2026-12-01T09:00:00.000Z",
    checkedInAt: "2026-12-12T12:00:00.000Z",
    checkedOutAt: null,
    endedAt: null,
    version: 1,
  } as const;

  it("without contact has no phone or ID, even when the row had them", () => {
    const view = bookingSchema.parse(withContact);
    expect(view.guest).toEqual({ id: ID, fullName: "Yonas Kebede", surname: "Kebede" });
    expect(JSON.stringify(view)).not.toMatch(/phone|idNumber|idDocumentType|EP1234567|2519/);
  });

  it("with contact keeps them, for inn.booking.manage", () => {
    expect(bookingWithContactSchema.parse(withContact).guest).toMatchObject({
      phone: "+251911223344",
      idNumber: "EP1234567",
    });
  });
});

describe("creating a booking", () => {
  it("takes a type or a room, and cleans the phone", () => {
    expect(createBookingSchema.parse(booking)).toEqual({ ...booking, phone: "0911223344" });
    const room = { ...booking, roomTypeId: undefined, roomId: ID };
    expect(createBookingSchema.safeParse(room).success).toBe(true);
    expect(fieldsOf(createBookingSchema.safeParse({ ...booking, roomId: ID }))).toEqual(["roomId"]);
    expect(fieldsOf(createBookingSchema.safeParse({ ...booking, roomTypeId: undefined }))).toEqual([
      "roomTypeId",
    ]);
  });

  it("names the date when the dates are the wrong way round or over 60 nights", () => {
    expect(
      fieldsOf(createBookingSchema.safeParse({ ...booking, checkOutDate: "2026-12-12" })),
    ).toEqual(["checkOutDate"]);
    expect(
      fieldsOf(createBookingSchema.safeParse({ ...booking, checkOutDate: "2027-02-10" })),
    ).toEqual([]);
    expect(
      fieldsOf(createBookingSchema.safeParse({ ...booking, checkOutDate: "2027-02-11" })),
    ).toEqual(["checkOutDate"]);
    expect(nightsBetween("2026-12-12", "2026-12-14")).toBe(2);
  });

  it("names the guests, the name, the surname and the phone", () => {
    const bad = { ...booking, guests: 0, fullName: " ", surname: "", phone: "12" };
    expect(fieldsOf(createBookingSchema.safeParse(bad)).toSorted()).toEqual([
      "fullName",
      "guests",
      "phone",
      "surname",
    ]);
    expect(fieldsOf(createBookingSchema.safeParse({ ...booking, guests: 21 }))).toEqual(["guests"]);
  });

  it("changes the ID only with its type", () => {
    const change = { ...booking, version: 0 };
    expect(updateBookingSchema.safeParse(change).success).toBe(true);
    expect(fieldsOf(updateBookingSchema.safeParse({ ...change, idNumber: "123" }))).toEqual([
      "idDocumentType",
    ]);
    expect(
      updateBookingSchema.safeParse({ ...change, idNumber: "123", idDocumentType: "national_id" })
        .success,
    ).toBe(true);
  });
});

describe("stays", () => {
  it("refuses a check-in without an ID number", () => {
    const checkIn = { roomId: ID, idDocumentType: "passport", idNumber: "  ", version: 0 };
    expect(fieldsOf(checkInSchema.safeParse(checkIn))).toEqual(["idNumber"]);
  });

  it("keeps the rate on a move unless told otherwise", () => {
    expect(moveRoomSchema.parse({ roomId: ID, version: 2 })).toEqual({
      roomId: ID,
      rate: "keep",
      version: 2,
    });
  });
});

describe("the folio", () => {
  it("takes typed payments with an amount and no tip", () => {
    expect(folioPaymentSchema.parse({ entry: "counter", method: "cash", amount: 240_000 })).toEqual(
      { entry: "counter", method: "cash", amount: 240_000 },
    );
    expect(
      fieldsOf(folioPaymentSchema.safeParse({ entry: "counter", method: "cash", amount: 0 })),
    ).toEqual(["amount"]);
    expect(
      fieldsOf(
        folioPaymentSchema.safeParse({
          entry: "manual",
          method: "telebirr",
          reference: "TX1",
          amount: 100,
        }),
      ),
    ).toEqual(["reason"]);
  });

  it("asks for the phone for mobile money only", () => {
    expect(startFolioChargeSchema.safeParse({ method: "card", amount: 100 }).success).toBe(true);
    expect(fieldsOf(startFolioChargeSchema.safeParse({ method: "telebirr", amount: 100 }))).toEqual(
      ["phone"],
    );
  });

  it("needs a reason to reverse a line", () => {
    expect(fieldsOf(reverseFolioLineSchema.safeParse({ reason: "" }))).toEqual(["reason"]);
    const moved = { reason: "Wrong room", moveTo: { roomId: ID, surname: "Ali" } };
    expect(reverseFolioLineSchema.parse(moved)).toEqual(moved);
  });

  it("charges a room with the surname, trimmed", () => {
    expect(roomChargeSchema.parse({ roomId: ID, surname: "  ali " })).toEqual({
      roomId: ID,
      surname: "ali",
    });
  });
});

describe("rooms and settings", () => {
  it("refuses a rate below 1 ETB, naming it", () => {
    const type = { name: "Deluxe Double", maxGuests: 2, nightlyRate: 0 };
    expect(fieldsOf(createRoomTypeSchema.safeParse(type))).toEqual(["nightlyRate"]);
  });

  it("needs a note to mark a room out of order", () => {
    expect(fieldsOf(changeRoomStatusSchema.safeParse({ to: "out_of_order", version: 0 }))).toEqual([
      "note",
    ]);
    expect(changeRoomStatusSchema.safeParse({ to: "occupied", version: 0 }).success).toBe(false);
  });

  it("takes HH:MM times", () => {
    const times = { checkInTime: "14:00", checkOutTime: "11:00", version: 0 };
    expect(updateInnSettingsSchema.safeParse(times).success).toBe(true);
    expect(
      fieldsOf(updateInnSettingsSchema.safeParse({ ...times, checkOutTime: "24:00" })),
    ).toEqual(["checkOutTime"]);
  });
});

describe("the vocabulary", () => {
  it("has the inn's signals, notification and audit words", () => {
    for (const type of ["room.changed", "booking.changed", "folio.changed"] as const) {
      expect(realtimeEventSchema.parse({ type, id: ID })).toEqual({ type, id: ID });
      expect(signalFor("frontdesk", { type, id: ID })).toEqual({ type, id: ID });
    }
    expect(NOTIFICATION_KINDS).toContain("room_ready_for_arrival");
    expect(AUDIT_ENTITY_TYPES).toEqual(
      expect.arrayContaining(["room-type", "room", "booking", "folio"]),
    );
    expect(AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        "room-type.created",
        "room-type.changed",
        "room.created",
        "room.changed",
        "room.removed",
        "booking.created",
        "booking.changed",
        "booking.cancelled",
        "booking.no-show",
        "booking.checked-in",
        "booking.checked-out",
        "booking.departure-changed",
        "booking.moved",
        "folio.posted",
        "folio.reversed",
        "settings.inn-changed",
      ]),
    );
    expect(AUDIT_REDACTED_KEYS).toContain("idNumber");
  });
});
