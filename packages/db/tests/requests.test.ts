import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src";

/**
 * The request and site rules the database holds (FEATURE-0801, task 1.1;
 * EPIC-08/D21): from `init`, the request's shape and the decline reason;
 * from `public_site`, the site facts, the per-phone limit, the normalised
 * phone, the texts and sizes, each kind's own fields, the decision and the
 * link, the `(status, decidedAt)` index and the new notification kind.
 */
const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

const desk = await db.user.create({
  data: {
    id: newId(),
    name: "Ruth",
    email: `${newId()}@example.et`,
    role: "front_desk",
  },
});
const roomType = await db.roomType.create({
  data: { name: `Deluxe ${newId()}`, maxGuests: 3, nightlyRate: 350_000 },
});
const section = await db.section.create({
  data: { name: `Terrace ${newId()}`, sortOrder: 0 },
});

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);
const decided = { decidedAt: new Date(), decidedById: desk.id };

type Overrides = Partial<{
  guestName: string;
  phone: string;
  partySize: number;
  note: string | null;
  checkInDate: Date | null;
  checkOutDate: Date | null;
  roomTypeId: string | null;
  startsAt: Date | null;
  sectionId: string | null;
  status: "open" | "confirmed" | "declined";
  declineReason: string | null;
  decidedAt: Date | null;
  decidedById: string | null;
  bookingId: string | null;
  reservationId: string | null;
}>;

/** An open room request for 12 to 14 January, 2 guests, unless `overrides` say otherwise. */
const roomRequest = (overrides: Overrides = {}) =>
  db.bookingRequest.create({
    data: {
      kind: "room",
      guestName: "Abebe Kebede",
      phone: "+251911234567",
      partySize: 2,
      checkInDate: date("2027-01-12"),
      checkOutDate: date("2027-01-14"),
      ...overrides,
    },
  });

/** An open lounge request for 20 January at 20:00, 6 guests, unless `overrides` say otherwise. */
const loungeRequest = (overrides: Overrides = {}) =>
  db.bookingRequest.create({
    data: {
      kind: "lounge",
      guestName: "Saba Tesfaye",
      phone: "+251911234568",
      partySize: 6,
      startsAt: new Date("2027-01-20T20:00:00+03:00"),
      ...overrides,
    },
  });

const booking = async () => {
  const guest = await db.guest.create({
    data: {
      fullName: "Abebe Kebede",
      surname: "Kebede",
      phone: "+251911234567",
    },
  });
  return db.booking.create({
    data: {
      guestId: guest.id,
      roomTypeId: roomType.id,
      guests: 2,
      checkInDate: date("2027-01-12"),
      checkOutDate: date("2027-01-14"),
      createdById: desk.id,
    },
  });
};

const reservation = () =>
  db.reservation.create({
    data: {
      guestName: "Saba Tesfaye",
      phone: "+251911234568",
      partySize: 6,
      startsAt: new Date("2027-01-20T20:00:00+03:00"),
      endsAt: new Date("2027-01-20T22:00:00+03:00"),
      sectionId: section.id,
      createdById: desk.id,
    },
  });

describe("request rules from init", () => {
  it("refuses a room request without dates the right way round, and a lounge one without a start", async () => {
    await expect(roomRequest({ checkOutDate: date("2027-01-12") })).rejects.toThrow(
      /booking_request_shape/,
    );
    await expect(loungeRequest({ startsAt: null })).rejects.toThrow(/booking_request_shape/);
  });

  it("refuses a declined request without a reason", async () => {
    await expect(roomRequest({ status: "declined", ...decided })).rejects.toThrow(
      /booking_request_decline_reason/,
    );
  });
});

describe("request rules from public_site", () => {
  it("stores only a normalised phone (a phone with spaces is refused)", async () => {
    for (const phone of ["0911 234 567", "+251 911 234 567", "0911234567", "+1234567", "+"]) {
      await expect(roomRequest({ phone })).rejects.toThrow(/booking_request_phone/);
    }
    await expect(roomRequest({ phone: "+447700900123" })).resolves.toMatchObject({
      phone: "+447700900123",
    });
  });

  it("refuses a blank or untrimmed name, a long name and a long note", async () => {
    for (const guestName of ["", "  ", " Abebe", "x".repeat(101)]) {
      await expect(roomRequest({ guestName })).rejects.toThrow(/booking_request_guest_name/);
    }
    await expect(roomRequest({ guestName: "x".repeat(100) })).resolves.toBeDefined();
    await expect(roomRequest({ note: "x".repeat(501) })).rejects.toThrow(/booking_request_note/);
    await expect(roomRequest({ note: "x".repeat(500) })).resolves.toBeDefined();
  });

  it("holds the party to 1 to 20 for a room and 1 to 100 for the lounge", async () => {
    await expect(roomRequest({ partySize: 0 })).rejects.toThrow(/booking_request_party/);
    await expect(roomRequest({ partySize: 21 })).rejects.toThrow(/booking_request_party/);
    await expect(roomRequest({ partySize: 20 })).resolves.toBeDefined();
    await expect(loungeRequest({ partySize: 101 })).rejects.toThrow(/booking_request_party/);
    await expect(loungeRequest({ partySize: 100 })).resolves.toBeDefined();
  });

  it("refuses a room request of more than 60 nights", async () => {
    await expect(
      roomRequest({
        checkInDate: date("2027-01-01"),
        checkOutDate: date("2027-03-03"),
      }),
    ).rejects.toThrow(/booking_request_length/);
    await expect(
      roomRequest({
        checkInDate: date("2027-01-01"),
        checkOutDate: date("2027-03-02"),
      }),
    ).resolves.toBeDefined();
  });

  it("keeps each kind to its own fields (a lounge request with a room type is refused)", async () => {
    await expect(loungeRequest({ roomTypeId: roomType.id })).rejects.toThrow(
      /booking_request_kind_fields/,
    );
    await expect(loungeRequest({ checkInDate: date("2027-01-20") })).rejects.toThrow(
      /booking_request_kind_fields/,
    );
    await expect(roomRequest({ sectionId: section.id })).rejects.toThrow(
      /booking_request_kind_fields/,
    );
    await expect(roomRequest({ startsAt: new Date() })).rejects.toThrow(
      /booking_request_kind_fields/,
    );
    await expect(loungeRequest({ sectionId: section.id })).resolves.toMatchObject({
      sectionId: section.id,
    });
    await expect(roomRequest({ roomTypeId: roomType.id })).resolves.toMatchObject({
      roomTypeId: roomType.id,
    });
  });

  it("says when a request was decided, and only a decided one (an open request with decidedAt is refused)", async () => {
    await expect(roomRequest({ decidedAt: new Date() })).rejects.toThrow(/booking_request_decided/);
    await expect(
      roomRequest({ status: "declined", declineReason: "No room free" }),
    ).rejects.toThrow(/booking_request_decided/);
    await expect(roomRequest({ declineReason: "No room free" })).rejects.toThrow(
      /booking_request_decided/,
    );
    await expect(roomRequest({ bookingId: (await booking()).id })).rejects.toThrow(
      /booking_request_decided/,
    );
    await expect(
      roomRequest({
        status: "declined",
        declineReason: "No room free",
        ...decided,
      }),
    ).resolves.toMatchObject({ status: "declined" });
  });

  it("links a confirmed request to one record of its own kind (a confirmed room request with a reservation is refused)", async () => {
    const theReservation = await reservation();
    await expect(
      roomRequest({
        status: "confirmed",
        reservationId: theReservation.id,
        ...decided,
      }),
    ).rejects.toThrow(/booking_request_link/);
    await expect(roomRequest({ status: "confirmed", ...decided })).rejects.toThrow(
      /booking_request_link/,
    );
    const theBooking = await booking();
    await expect(
      loungeRequest({
        status: "confirmed",
        bookingId: theBooking.id,
        ...decided,
      }),
    ).rejects.toThrow(/booking_request_link/);
    await expect(
      roomRequest({
        status: "confirmed",
        bookingId: theBooking.id,
        reservationId: theReservation.id,
        ...decided,
      }),
    ).rejects.toThrow(/booking_request_link/);

    await expect(
      roomRequest({
        status: "confirmed",
        bookingId: theBooking.id,
        ...decided,
      }),
    ).resolves.toMatchObject({ bookingId: theBooking.id });
    await expect(
      loungeRequest({
        status: "confirmed",
        reservationId: theReservation.id,
        ...decided,
      }),
    ).resolves.toMatchObject({ reservationId: theReservation.id });
  });

  it("refuses a declined request with a booking", async () => {
    await expect(
      roomRequest({
        status: "declined",
        declineReason: "No room free",
        bookingId: (await booking()).id,
        ...decided,
      }),
    ).rejects.toThrow(/booking_request_link/);
  });

  it("links one booking to one request at most", async () => {
    const theBooking = await booking();
    await roomRequest({
      status: "confirmed",
      bookingId: theBooking.id,
      ...decided,
    });
    await expect(
      roomRequest({
        status: "confirmed",
        bookingId: theBooking.id,
        ...decided,
      }),
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("indexes the decided lists by (status, decidedAt)", async () => {
    const rows = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE tablename = 'BookingRequest'`;
    expect(rows.map((row) => row.indexdef)).toEqual(
      expect.arrayContaining([expect.stringMatching(/\(status, "decidedAt"\)/)]),
    );
  });

  it("has the booking_request notification kind", async () => {
    await expect(
      db.notification.create({
        data: {
          recipientId: desk.id,
          kind: "booking_request",
          title: "Room request: Abebe",
        },
      }),
    ).resolves.toMatchObject({ kind: "booking_request" });
  });
});

const settings = await db.venueSettings.upsert({
  where: { id: 1 },
  create: {},
  update: {},
});

describe("site rules from public_site", () => {
  const update = (data: Record<string, unknown>) =>
    db.venueSettings.update({ where: { id: settings.id }, data });

  it("holds the site facts to their lengths and the map link to https://", async () => {
    for (const data of [
      { siteHeadline: "x".repeat(121) },
      { siteAddress: "x".repeat(301) },
      { siteHours: "x".repeat(301) },
      { sitePhone: "x".repeat(41) },
      { siteMapUrl: `https://${"x".repeat(493)}` },
      { siteMapUrl: "http://maps.example.com/flamingo" },
      { siteMapUrl: "javascript:alert(1)" },
    ]) {
      await expect(update(data)).rejects.toThrow(/venue_settings_site_texts/);
    }
    await expect(
      update({
        siteHeadline: "x".repeat(120),
        siteAddress: "x".repeat(300),
        siteHours: "Bar and lounge 10:00–01:00 · Kitchen 07:00–22:00",
        sitePhone: "+251 900 000 000",
        siteMapUrl: `https://${"x".repeat(492)}`,
      }),
    ).resolves.toMatchObject({ sitePhone: "+251 900 000 000" });
    await update({
      siteHeadline: null,
      siteAddress: null,
      siteHours: null,
      sitePhone: null,
      siteMapUrl: null,
    });
  });

  it("holds the per-phone limit to 1 to 50", async () => {
    for (const publicRequestsPerPhoneDay of [0, 51, -1]) {
      await expect(update({ publicRequestsPerPhoneDay })).rejects.toThrow(
        /venue_settings_requests_per_phone/,
      );
    }
    await expect(update({ publicRequestsPerPhoneDay: 50 })).resolves.toBeDefined();
    await update({ publicRequestsPerPhoneDay: 5 });
  });
});
