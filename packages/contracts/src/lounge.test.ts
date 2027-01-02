import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  cancelReservationSchema,
  createReservationSchema,
  NOTIFICATION_KINDS,
  REALTIME_AREAS,
  realtimeEventSchema,
  reservationListQuerySchema,
  reservationPhoneSchema,
  seatReservationSchema,
  signalFor,
  updateLoungeSettingsSchema,
  updateReservationSchema,
} from "./index";

/** The lounge contracts (FEATURE-0501 task 1.4; EPIC-05/D3, D4, D13 to D15). */

const TABLE = "0194f5a0-0000-7000-8000-000000000001";
const SECTION = "0194f5a0-0000-7000-8000-000000000002";
const ID = "0194f5a0-0000-7000-8000-000000000003";

const booking = {
  guestName: "Saba",
  phone: "0911 223 344",
  partySize: 6,
  date: "2027-01-08",
  time: "21:00",
  tableId: TABLE,
};

const fieldsOf = (result: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  result.error?.issues.map((issue) => issue.path.join(".")) ?? [];

describe("booking a reservation", () => {
  it("takes a table or a section, with no length meaning the default", () => {
    expect(createReservationSchema.parse(booking)).toEqual({ ...booking, phone: "0911223344" });
    const section = { ...booking, tableId: undefined, sectionId: SECTION };
    expect(createReservationSchema.safeParse(section).success).toBe(true);
  });

  it("names the field: a blank name, both or neither place, a bad party, time or length", () => {
    const refused = (input: Record<string, unknown>) =>
      fieldsOf(createReservationSchema.safeParse({ ...booking, ...input }));
    expect(refused({ guestName: "  " })).toEqual(["guestName"]);
    expect(refused({ sectionId: SECTION })).toEqual(["tableId"]);
    expect(refused({ tableId: undefined })).toEqual(["tableId"]);
    expect(refused({ partySize: 0 })).toEqual(["partySize"]);
    expect(refused({ partySize: 101 })).toEqual(["partySize"]);
    expect(refused({ time: "24:00" })).toEqual(["time"]);
    expect(refused({ date: "2027-02-30" })).toEqual(["date"]);
    for (const minutes of [15, 735, 100]) expect(refused({ minutes })).toEqual(["minutes"]);
    for (const minutes of [30, 180, 720]) expect(refused({ minutes })).toEqual([]);
  });

  it("takes an Ethiopian mobile or an international number", () => {
    for (const phone of ["0911223344", "+251 911 223 344", "251711223344", "+44 7700 900123"]) {
      expect(reservationPhoneSchema.safeParse(phone).success).toBe(true);
    }
    for (const phone of ["", "0111223344", "12345", "+1234567", "+1234567890123456"]) {
      expect(reservationPhoneSchema.safeParse(phone).success).toBe(false);
    }
  });

  it("changes a booking whole, with its length and version", () => {
    expect(
      updateReservationSchema.safeParse({ ...booking, minutes: 180, version: 2 }).success,
    ).toBe(true);
    expect(fieldsOf(updateReservationSchema.safeParse({ ...booking, version: 2 }))).toEqual([
      "minutes",
    ]);
  });

  it("lets a change leave the phone out, but not send a bad one; a booking needs it", () => {
    const { phone: _, ...withoutPhone } = booking;
    const change = { ...withoutPhone, minutes: 180, version: 2 };
    expect(updateReservationSchema.parse(change)).not.toHaveProperty("phone");
    for (const phone of ["", "12345", null]) {
      expect(fieldsOf(updateReservationSchema.safeParse({ ...change, phone }))).toEqual(["phone"]);
    }
    expect(fieldsOf(createReservationSchema.safeParse(withoutPhone))).toEqual(["phone"]);
  });
});

describe("seating, cancelling and the list", () => {
  it("seats at a table, naming the waiter only when asked", () => {
    expect(seatReservationSchema.safeParse({ tableId: TABLE }).success).toBe(true);
    expect(seatReservationSchema.safeParse({ tableId: TABLE, ownerId: ID }).success).toBe(true);
    expect(seatReservationSchema.safeParse({}).success).toBe(false);
  });

  it("keeps a cancel note optional, and the list on today by default", () => {
    expect(cancelReservationSchema.parse({})).toEqual({});
    expect(reservationListQuerySchema.parse({})).toEqual({ view: "today" });
    expect(reservationListQuerySchema.safeParse({ view: "tomorrow" }).success).toBe(false);
  });

  it("keeps the default length between 30 and 720 minutes in steps of 15", () => {
    const settings = (reservationDefaultMinutes: number) =>
      updateLoungeSettingsSchema.safeParse({ reservationDefaultMinutes, version: 0 }).success;
    expect([120, 30, 720].map(settings)).toEqual([true, true, true]);
    expect([0, 29, 125, 721].map(settings)).toEqual([false, false, false, false]);
  });
});

describe("the lounge's signal, area, notification and audit vocabulary", () => {
  it("sends reservation.changed as { type, id } on the lounge area", () => {
    const event = realtimeEventSchema.parse({ type: "reservation.changed", id: ID });
    expect(REALTIME_AREAS).toContain("lounge");
    expect(signalFor("lounge", event)).toEqual({ type: "reservation.changed", id: ID });
  });

  it("has the reservation_seated notification", () => {
    expect(NOTIFICATION_KINDS).toContain("reservation_seated");
  });

  it("audits what EPIC-05/D14 says", () => {
    expect(AUDIT_ACTIONS).toEqual(
      expect.arrayContaining([
        "reservation.created",
        "reservation.changed",
        "reservation.seated",
        "reservation.cancelled",
        "reservation.no-show",
        "reservation.left",
        "settings.lounge-changed",
      ]),
    );
    expect(AUDIT_ENTITY_TYPES).toContain("reservation");
  });
});
