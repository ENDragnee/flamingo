import { describe, expect, it } from "vitest";
import {
  AUDIT_ACTION_GROUPS,
  AUDIT_ACTIONS,
  AUDIT_ENTITY_TYPES,
  confirmLoungeRequestSchema,
  confirmRoomRequestSchema,
  declineRequestSchema,
  NOTIFICATION_KINDS,
  normalisePhone,
  publicLoungeRequestSchema,
  publicMenuSchema,
  publicRoomRequestSchema,
  publicRoomTypeSchema,
  publicSectionSchema,
  publicTableSchema,
  REALTIME_AREAS,
  realtimeEventSchema,
  REQUEST_MESSAGES,
  requestListQuerySchema,
  requestReceivedSchema,
  signalFor,
  siteSettingsPublicSchema,
  updateSiteSettingsSchema,
} from "./index";

/** The requests and site contracts (FEATURE-0801 task 1.3; EPIC-08/D4, D14 to D17, D20). */

const ID = "0194f5a0-0000-7000-8000-000000000001";

/** Each issue as `field: message`. */
const issuesOf = (result: {
  success: boolean;
  error?: { issues: { path: PropertyKey[]; message: string }[] };
}) => result.error?.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`) ?? [];

const room = {
  guestName: "Abebe Kebede",
  phone: "0911 234 567",
  checkInDate: "2027-01-12",
  checkOutDate: "2027-01-14",
  guests: 2,
  formToken: "1735000000000.abc",
};
const lounge = {
  guestName: "Saba Tesfaye",
  phone: "+251 911 234 567",
  date: "2027-01-20",
  time: "20:00",
  partySize: 6,
  formToken: "1735000000000.abc",
};

describe("the phone (D4)", () => {
  it("normalises one phone written three ways (Phone written differently)", () => {
    const phones = ["0911 234 567", "251911234567", "+251 911 234 567", "0911-234-567"];
    expect(phones.map(normalisePhone)).toEqual(phones.map(() => "+251911234567"));
    expect(normalisePhone("+44 7700 900123")).toBe("+447700900123");
    expect(normalisePhone("0711 234 567")).toBe("+251711234567");
  });

  it("refuses what is neither an Ethiopian mobile nor an international number", () => {
    for (const phone of ["0811 234 567", "911234567", "12345", "+1234567", "+1234567890123456"]) {
      expect(normalisePhone(phone)).toBeNull();
    }
  });

  it("stores the normalised phone from the form", () => {
    expect(publicRoomRequestSchema.parse(room).phone).toBe("+251911234567");
    expect(publicLoungeRequestSchema.parse(lounge).phone).toBe("+251911234567");
    expect(issuesOf(publicRoomRequestSchema.safeParse({ ...room, phone: "12345" }))).toEqual([
      `phone: ${REQUEST_MESSAGES.phone}`,
    ]);
  });
});

describe("the room form (D4)", () => {
  it("takes a request with no room type (No preference) and trims the name and note", () => {
    const parsed = publicRoomRequestSchema.parse({
      ...room,
      guestName: "  Abebe  ",
      note: " Late ",
    });
    expect(parsed).toMatchObject({ guestName: "Abebe", note: "Late" });
    expect(parsed.roomTypeId).toBeUndefined();
  });

  it("gives the guest's messages on each field", () => {
    const bad = {
      guestName: "  ",
      phone: "12",
      checkInDate: "2027-02-30",
      checkOutDate: "",
      guests: 0,
      roomTypeId: "deluxe",
      note: "x".repeat(501),
    };
    expect(issuesOf(publicRoomRequestSchema.safeParse(bad))).toEqual([
      "guestName: Enter your name",
      `phone: ${REQUEST_MESSAGES.phone}`,
      "checkInDate: Choose your check-in date",
      "checkOutDate: Choose your check-out date",
      "guests: Enter the number of guests",
      "roomTypeId: Choose a room type from the list",
      "note: Keep the note under 500 characters",
      `formToken: ${REQUEST_MESSAGES.formToken}`,
    ]);
    expect(
      issuesOf(
        publicRoomRequestSchema.safeParse({
          ...room,
          guestName: "x".repeat(101),
        }),
      ),
    ).toEqual(["guestName: Your name can be at most 100 characters"]);
    expect(issuesOf(publicRoomRequestSchema.safeParse({ ...room, guests: 2.5 }))).toEqual([
      "guests: Enter the number of guests",
    ]);
  });

  it("refuses a check-out before the check-in, and more than 60 nights (Check-out before check-in)", () => {
    expect(
      issuesOf(
        publicRoomRequestSchema.safeParse({
          ...room,
          checkOutDate: "2027-01-11",
        }),
      ),
    ).toEqual(["checkOutDate: Check-out must be after check-in"]);
    expect(
      issuesOf(
        publicRoomRequestSchema.safeParse({
          ...room,
          checkOutDate: "2027-01-12",
        }),
      ),
    ).toEqual(["checkOutDate: Check-out must be after check-in"]);
    expect(
      issuesOf(
        publicRoomRequestSchema.safeParse({
          ...room,
          checkOutDate: "2027-03-14",
        }),
      ),
    ).toEqual(["checkOutDate: For more than 60 nights, please call us"]);
    expect(publicRoomRequestSchema.safeParse({ ...room, checkOutDate: "2027-03-13" }).success).toBe(
      true,
    );
  });

  it("refuses a missing or empty form token with the expired message", () => {
    const { formToken: _, ...noToken } = room;
    for (const body of [noToken, { ...room, formToken: "" }]) {
      expect(issuesOf(publicRoomRequestSchema.safeParse(body))).toEqual([
        `formToken: ${REQUEST_MESSAGES.formToken}`,
      ]);
    }
  });
});

describe("the lounge form (D4)", () => {
  it("takes a request with no section (Any area)", () => {
    const parsed = publicLoungeRequestSchema.parse(lounge);
    expect(parsed).toMatchObject({ partySize: 6, time: "20:00" });
    expect(parsed.sectionId).toBeUndefined();
  });

  it("gives the guest's messages on each field", () => {
    const bad = {
      ...lounge,
      date: "soon",
      time: "8pm",
      partySize: 0,
      sectionId: "terrace",
    };
    expect(issuesOf(publicLoungeRequestSchema.safeParse(bad))).toEqual([
      "date: Choose a date",
      "time: Choose a time, such as 20:00",
      "partySize: Enter the number of guests",
      "sectionId: Choose an area from the list",
    ]);
    expect(issuesOf(publicLoungeRequestSchema.safeParse({ ...lounge, partySize: 101 }))).toEqual([
      "partySize: For more than 100 guests, please call us",
    ]);
  });
});

describe("the received answer (D6)", () => {
  it("carries the message and nothing about the stored request", () => {
    const received = { message: REQUEST_MESSAGES.received };
    expect(requestReceivedSchema.parse(received)).toEqual(received);
    expect(requestReceivedSchema.safeParse({ ...received, id: ID }).success).toBe(false);
  });
});

describe("the queue and the decisions (D9, D11 to D13)", () => {
  it("defaults the view to open and refuses an unknown view or kind on its field", () => {
    expect(requestListQuerySchema.parse({})).toEqual({ view: "open" });
    expect(issuesOf(requestListQuerySchema.safeParse({ view: "bogus" }))).toEqual([
      "view: Choose open, confirmed or declined",
    ]);
    expect(
      issuesOf(requestListQuerySchema.safeParse({ kind: "suite" })).map((i) => i.split(":")[0]),
    ).toEqual(["kind"]);
  });

  it("confirms by saving or by linking, exactly one", () => {
    expect(confirmRoomRequestSchema.parse({ version: 0, bookingId: ID })).toEqual({
      version: 0,
      bookingId: ID,
    });
    expect(issuesOf(confirmRoomRequestSchema.safeParse({ version: 0 }))).toEqual([
      `booking: ${REQUEST_MESSAGES.confirmWhat}`,
    ]);
    expect(
      issuesOf(
        confirmLoungeRequestSchema.safeParse({
          version: 0,
          reservationId: "x",
        }),
      ),
    ).toEqual([`reservationId: ${REQUEST_MESSAGES.noSuchReservation}`]);
    const reservation = {
      guestName: "Saba",
      phone: "0911234567",
      partySize: 6,
      date: "2027-01-20",
      time: "20:00",
      sectionId: ID,
    };
    expect(
      issuesOf(
        confirmLoungeRequestSchema.safeParse({
          version: 0,
          reservation,
          reservationId: ID,
        }),
      ),
    ).toEqual([`reservation: ${REQUEST_MESSAGES.confirmWhat}`]);
  });

  it("needs a reason of 1 to 200 characters to decline (Decline without reason)", () => {
    expect(issuesOf(declineRequestSchema.safeParse({ version: 0, reason: "   " }))).toEqual([
      "reason: Enter a reason for declining",
    ]);
    expect(
      issuesOf(declineRequestSchema.safeParse({ version: 0, reason: "x".repeat(201) })),
    ).toEqual(["reason: Keep the reason under 200 characters"]);
    expect(declineRequestSchema.parse({ version: 1, reason: " No room free " })).toEqual({
      version: 1,
      reason: "No room free",
    });
  });
});

describe("the public reads (D20)", () => {
  const item = {
    id: ID,
    name: "Kitfo",
    description: null,
    tags: [],
    soldOut: true,
    serves: [{ name: "Regular", price: 45000 }],
  };
  const reads = [
    [publicMenuSchema, { categories: [{ id: ID, name: "Mains", items: [item], children: [] }] }],
    [publicTableSchema, { label: "V1" }],
    [
      publicRoomTypeSchema,
      {
        id: ID,
        name: "Deluxe",
        maxGuests: 3,
        nightlyRate: 240000,
        description: null,
      },
    ],
    [publicSectionSchema, { id: ID, name: "Terrace" }],
    [
      siteSettingsPublicSchema,
      {
        headline: null,
        address: null,
        hours: null,
        phone: "+251 900 000 000",
        mapUrl: null,
      },
    ],
  ] as const;

  it("parses each answer as it is", () => {
    for (const [schema, answer] of reads) expect(schema.parse(answer)).toEqual(answer);
  });

  it("refuses an extra key in each, at any depth", () => {
    for (const [schema, answer] of reads) {
      expect(schema.safeParse({ ...answer, waiterId: ID }).success).toBe(false);
    }
    const withStation = {
      categories: [
        {
          id: ID,
          name: "Mains",
          items: [{ ...item, station: "kitchen" }],
          children: [],
        },
      ],
    };
    expect(publicMenuSchema.safeParse(withStation).success).toBe(false);
    const withServeId = {
      categories: [
        {
          id: ID,
          name: "Mains",
          items: [{ ...item, serves: [{ id: ID, name: "R", price: 1 }] }],
          children: [],
        },
      ],
    };
    expect(publicMenuSchema.safeParse(withServeId).success).toBe(false);
  });
});

describe("the site settings (D17)", () => {
  it("refuses long facts, a map link that is not https:// and a limit outside 1 to 50", () => {
    const bad = {
      headline: "x".repeat(121),
      mapUrl: "http://maps.example.com",
      requestsPerPhoneDay: 51,
      version: 0,
    };
    expect(issuesOf(updateSiteSettingsSchema.safeParse(bad))).toEqual([
      "headline: Keep the headline under 120 characters",
      "mapUrl: Enter a link that starts with https://",
      "requestsPerPhoneDay: Choose from 1 to 50 requests a day",
    ]);
    expect(
      updateSiteSettingsSchema.parse({
        hours: " 10:00–01:00 ",
        mapUrl: "",
        version: 0,
      }),
    ).toEqual({ hours: "10:00–01:00", mapUrl: "", version: 0 });
  });
});

describe("the vocabulary (D15, D16)", () => {
  it("adds the requests area, request.changed and the booking_request kind", () => {
    expect(REALTIME_AREAS).toContain("requests");
    const event = { type: "request.changed", id: ID } as const;
    expect(realtimeEventSchema.parse(event)).toEqual(event);
    expect(signalFor("requests", event)).toEqual(event);
    expect(NOTIFICATION_KINDS).toContain("booking_request");
  });

  it("adds the audit actions, each in exactly one group", () => {
    for (const action of [
      "booking-request.confirmed",
      "booking-request.declined",
      "venue.table-qr-replaced",
      "settings.site-changed",
    ] as const) {
      expect(AUDIT_ACTIONS).toContain(action);
    }
    expect(AUDIT_ENTITY_TYPES).toContain("booking-request");
    expect(AUDIT_ACTION_GROUPS.requests).toEqual([
      "booking-request.confirmed",
      "booking-request.declined",
    ]);
    expect(AUDIT_ACTION_GROUPS.menu).toEqual(
      expect.arrayContaining(["venue.table-qr-replaced", "settings.site-changed"]),
    );
    const grouped = Object.values(AUDIT_ACTION_GROUPS).flat();
    expect([...grouped].sort()).toEqual([...AUDIT_ACTIONS].sort());
    expect(new Set(grouped).size).toBe(grouped.length);
  });
});
