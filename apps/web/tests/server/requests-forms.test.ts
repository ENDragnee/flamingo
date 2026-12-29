import {
  publicRoomRequestSchema,
  REQUEST_MESSAGES,
  type RealtimeEvent,
  type RealtimeTopic,
} from "@waldo/contracts";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "@/app/api/[[...route]]/route";
import { requests } from "@/server/api/requests";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { createFormTokens } from "@/server/form-token";
import { realtime } from "@/server/realtime";
import { ORIGIN, putFlag, signedInStaff } from "./helpers";
import { book } from "./lounge-booking-helpers";
import { call, dataOf, errorOf } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * The guest's request forms (FEATURE-0802; EPIC-08/D3 to D7, D15;
 * booking-requests spec) through the mounted `/api/public` routes, against
 * a real database, the memory realtime and a fixed clock in the venue's
 * time zone. Run with `TEST_REDIS_URL` to put the address budget and the
 * idempotency store in Redis; the per-phone limit is Postgres's either way.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

/** Sunday 10 January 2027, 21:00 in Addis Ababa (UTC+3): today is the 10th. */
const NOW = new Date("2027-01-10T21:00:00+03:00");
beforeEach(() => {
  vi.spyOn(clock, "now").mockImplementation(() => NOW);
});
afterEach(() => {
  vi.restoreAllMocks();
});

const admin = await signedInStaff("admin", "forms-boss@example.et");
const desk = await signedInStaff("front_desk", "forms-desk@example.et");
const gone = await signedInStaff("front_desk", "forms-gone@example.et");
const waiter = await signedInStaff("waiter", "forms-waiter@example.et");
// A deactivated front desk account is not told (D15).
await db.user.update({ where: { id: gone.id }, data: { banned: true } });

// Two types a guest may ask for, and one whose only room was removed (D4).
const deluxe = await db.roomType.create({
  data: { name: "Deluxe", maxGuests: 3, nightlyRate: 360_000 },
});
const family = await db.roomType.create({
  data: { name: "Family", maxGuests: 4, nightlyRate: 480_000 },
});
const retired = await db.roomType.create({
  data: { name: "Suite", maxGuests: 6, nightlyRate: 900_000 },
});
await db.room.createMany({
  data: [
    { number: "101", floor: 1, roomTypeId: deluxe.id },
    { number: "201", floor: 2, roomTypeId: family.id },
    { number: "301", floor: 3, roomTypeId: retired.id, removedAt: new Date("2026-12-01") },
  ],
});

// The Terrace has one table; the Garden was removed.
const terrace = await addSection("Terrace", admin.cookie);
const t1 = await addTable(terrace.id, "T1", admin.cookie, 6);
const garden = await db.section.create({
  data: { name: "Garden", sortOrder: 9, removedAt: new Date("2026-12-01") },
});

const heard: [RealtimeTopic, RealtimeEvent][] = [];
realtime.memory!.subscribe(["requests"], (topic, event) => heard.push([topic, event]));
beforeEach(() => {
  heard.length = 0;
});

const SITE_PHONE = "+251 11 555 0100";
async function setSite(change: { sitePhone?: string | null; publicRequestsPerPhoneDay?: number }) {
  await db.venueSettings.upsert({ where: { id: 1 }, create: { id: 1, ...change }, update: change });
}
await setSite({ sitePhone: SITE_PHONE });

/** A form token issued `ageMs` before now, as `GET /requests/token` would have given it. */
const tokenAged = (ageMs: number) =>
  createFormTokens({
    secret: process.env.BETTER_AUTH_SECRET!,
    now: () => new Date(NOW.getTime() - ageMs),
  }).issue();
/** A form a person filled in for a minute. */
const FILLED = 60_000;

let addresses = 0;
/** A fresh address, so one test's budget never refuses another's (D5, layer 1). */
const address = () => `10.80.${Math.floor(addresses / 250)}.${(addresses++ % 250) + 1}`;
let phones = 0;
/** A fresh Ethiopian mobile number, normalised. */
const freshPhone = () => `+25191100${String(++phones).padStart(4, "0")}`;

const room = (body: Record<string, unknown> = {}) => ({
  guestName: "Abebe Kebede",
  phone: freshPhone(),
  checkInDate: "2027-01-12",
  checkOutDate: "2027-01-14",
  guests: 2,
  formToken: tokenAged(FILLED),
  ...body,
});
const lounge = (body: Record<string, unknown> = {}) => ({
  guestName: "Saba Tesfaye",
  phone: freshPhone(),
  date: "2027-01-11",
  time: "20:00",
  partySize: 6,
  formToken: tokenAged(FILLED),
  ...body,
});

/** A guest's post under `/api/public`, signed out, from `from`. */
const send = (
  form: "room" | "lounge",
  body: unknown,
  options: { from?: string; key?: string } = {},
) =>
  POST(
    new Request(`${ORIGIN}/api/public/requests/${form}`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": options.from ?? address(),
        ...(options.key !== undefined && { "idempotency-key": options.key }),
      },
      body: JSON.stringify(body),
    }),
  );

const RECEIVED = { data: { message: "Request received. We will call you to confirm." } };

/** The requests saved for `phone` (normalised). */
const savedFor = (phone: string) =>
  db.bookingRequest.findMany({ where: { phone }, orderBy: { createdAt: "asc" } });

/** A 422's fields and their first messages, or the status when it is not a refusal of fields. */
async function refusedFields(response: Response): Promise<Record<string, string> | number> {
  if (response.status !== 422) return response.status;
  const error = await errorOf(response);
  const given = (error.details?.fields ?? []) as { field: string; messages: string[] }[];
  return Object.fromEntries(given.map((f) => [f.field, f.messages[0]!]));
}

/** `count` requests from `phone` written straight to the database at these times. */
async function sentEarlier(phone: string, createdAts: Date[]) {
  await db.bookingRequest.createMany({
    data: createdAts.map((createdAt) => ({
      kind: "lounge" as const,
      guestName: "Earlier",
      phone,
      partySize: 2,
      startsAt: new Date("2027-01-20T17:00:00Z"),
      createdAt,
    })),
  });
}
const hoursAgo = (hours: number) => new Date(NOW.getTime() - hours * 3_600_000);

/** The use case itself, wired as the route calls it: for requests sent at once. */
const direct = (body: Record<string, unknown>) =>
  requests.forms!.room(publicRoomRequestSchema.parse(body), { tokenAgeMs: FILLED }, new Headers());

const availability = async () =>
  dataOf<unknown>(
    await call("GET", "/api/v1/inn/availability?from=2027-01-12&to=2027-01-14", desk.cookie),
  );

describe("Room request form (task 2.1)", () => {
  it("Request sent: 201 with the message only, saved open with the normalised phone, and the inn's availability unchanged", async () => {
    const before = await availability();
    const response = await send(
      "room",
      room({
        phone: "0911 400 001",
        roomTypeId: deluxe.id,
        guestName: "  Abebe Kebede ",
        note: " Late arrival ",
      }),
    );
    expect(response.status).toBe(201);
    // The answer names no id, reference or availability (D6).
    expect(await response.json()).toEqual(RECEIVED);

    const [saved, ...more] = await savedFor("+251911400001");
    expect(more).toEqual([]);
    expect(saved).toMatchObject({
      kind: "room",
      status: "open",
      guestName: "Abebe Kebede",
      phone: "+251911400001",
      partySize: 2,
      note: "Late arrival",
      checkInDate: new Date("2027-01-12T00:00:00Z"),
      checkOutDate: new Date("2027-01-14T00:00:00Z"),
      roomTypeId: deluxe.id,
      startsAt: null,
      sectionId: null,
      createdAt: NOW,
    });
    expect(await availability()).toEqual(before);
    expect(await db.booking.count()).toBe(0);
  });

  it("No preferred room type: received with no room type", async () => {
    const body = room();
    expect((await send("room", body)).status).toBe(201);
    const [saved] = await savedFor(body.phone);
    expect(saved).toMatchObject({ roomTypeId: null, note: null });
  });

  it("A room request for today is taken; one for yesterday or more than a year ahead is not", async () => {
    const today = room({ checkInDate: "2027-01-10", checkOutDate: "2027-01-11" });
    expect((await send("room", today)).status).toBe(201);

    expect(
      await refusedFields(
        await send("room", room({ checkInDate: "2027-01-09", checkOutDate: "2027-01-11" })),
      ),
    ).toEqual({ checkInDate: REQUEST_MESSAGES.checkInPast });
    // Today + 365 days is the last check-in taken.
    expect(
      (await send("room", room({ checkInDate: "2028-01-10", checkOutDate: "2028-01-11" }))).status,
    ).toBe(201);
    expect(
      await refusedFields(
        await send("room", room({ checkInDate: "2028-01-11", checkOutDate: "2028-01-12" })),
      ),
    ).toEqual({ checkInDate: REQUEST_MESSAGES.checkInTooFar });
  });

  it("Check-out before check-in: the check-out date is flagged", async () => {
    for (const checkOutDate of ["2027-01-12", "2027-01-11"]) {
      expect(await refusedFields(await send("room", room({ checkOutDate })))).toEqual({
        checkOutDate: "Check-out must be after check-in",
      });
    }
  });

  it("Too many guests for the room: a Deluxe takes at most 3; with no type, the largest type's 4", async () => {
    expect(
      await refusedFields(await send("room", room({ roomTypeId: deluxe.id, guests: 4 }))),
    ).toEqual({
      guests: "A Deluxe room takes at most 3 guests",
    });
    expect((await send("room", room({ roomTypeId: deluxe.id, guests: 3 }))).status).toBe(201);
    // The removed Suite's 6 do not count: it has no live room.
    expect(await refusedFields(await send("room", room({ guests: 5 })))).toEqual({
      guests: "Our rooms take at most 4 guests. Please call us for a group",
    });
    expect((await send("room", room({ guests: 4 }))).status).toBe(201);
  });

  it("A room type with no live room, or none at all, is refused on the type", async () => {
    for (const roomTypeId of [retired.id, "00000000-0000-4000-8000-000000000009"]) {
      expect(await refusedFields(await send("room", room({ roomTypeId })))).toEqual({
        roomTypeId: REQUEST_MESSAGES.roomType,
      });
    }
  });

  it("Each wrong field is flagged with its own message", async () => {
    expect(
      await refusedFields(
        await send(
          "room",
          room({ checkInDate: "2027-01-01", checkOutDate: "2027-01-03", roomTypeId: retired.id }),
        ),
      ),
    ).toEqual({ checkInDate: REQUEST_MESSAGES.checkInPast, roomTypeId: REQUEST_MESSAGES.roomType });
  });

  it("Phone number not valid: the phone is flagged with an example", async () => {
    expect(await refusedFields(await send("room", room({ phone: "12345" })))).toEqual({
      phone: "Enter your phone number, such as 0911 234 567 or +44 7700 900123",
    });
  });
});

describe("Lounge request form (task 2.1)", () => {
  it("Date in the past: the date is flagged; more than 90 days ahead too", async () => {
    expect(await refusedFields(await send("lounge", lounge({ date: "2027-01-09" })))).toEqual({
      date: REQUEST_MESSAGES.datePast,
    });
    // Today + 90 days is the last date taken.
    expect((await send("lounge", lounge({ date: "2027-04-10" }))).status).toBe(201);
    expect(await refusedFields(await send("lounge", lounge({ date: "2027-04-11" })))).toEqual({
      date: REQUEST_MESSAGES.dateTooFar,
    });
  });

  it("Time already passed: at 21:00, today at 20:00 is flagged; 21:30 is taken", async () => {
    expect(
      await refusedFields(await send("lounge", lounge({ date: "2027-01-10", time: "20:00" }))),
    ).toEqual({
      time: "Choose a time later than now",
    });
    expect(
      await refusedFields(await send("lounge", lounge({ date: "2027-01-10", time: "21:00" }))),
    ).toEqual({
      time: "Choose a time later than now",
    });
    const later = lounge({ date: "2027-01-10", time: "21:30" });
    expect((await send("lounge", later)).status).toBe(201);
    const [saved] = await savedFor(later.phone);
    expect(saved!.startsAt).toEqual(new Date("2027-01-10T18:30:00Z"));
  });

  it("Party too large: 120 guests are asked to call", async () => {
    expect(await refusedFields(await send("lounge", lounge({ partySize: 120 })))).toEqual({
      partySize: "For more than 100 guests, please call us",
    });
  });

  it("A removed or unknown area is refused on the area", async () => {
    for (const sectionId of [garden.id, "00000000-0000-4000-8000-000000000009"]) {
      expect(await refusedFields(await send("lounge", lounge({ sectionId })))).toEqual({
        sectionId: REQUEST_MESSAGES.section,
      });
    }
  });

  it("Lounge request holds no table: a waiter then books the last Terrace table for that time", async () => {
    const body = lounge({ sectionId: terrace.id });
    expect((await send("lounge", body)).status).toBe(201);
    const [saved] = await savedFor(body.phone);
    expect(saved).toMatchObject({
      kind: "lounge",
      partySize: 6,
      startsAt: new Date("2027-01-11T17:00:00Z"),
      sectionId: terrace.id,
      checkInDate: null,
      roomTypeId: null,
    });

    const booking = await book(
      { tableId: t1.id, partySize: 6, date: "2027-01-11", time: "20:00", minutes: 120 },
      waiter.cookie,
    );
    expect(booking.status).toBe(201);
  });
});

describe("The per-phone limit (task 2.2)", () => {
  it("Sixth request, Phone written differently: five from 0911 234 567 written five ways, then +251911234567 is refused", async () => {
    const ways = ["0911 234 567", "251911234567", "+251 911 234 567", "0911-234-567", "0911234567"];
    for (const phone of ways) expect((await send("lounge", lounge({ phone }))).status).toBe(201);
    heard.length = 0;

    const sixth = await send("room", room({ phone: "+251911234567" }));
    expect(sixth.status).toBe(429);
    const error = await errorOf(sixth);
    expect(error).toEqual({
      code: "rate_limited",
      message: `You have sent 5 requests in 24 hours. Please call Flamingo on ${SITE_PHONE} instead.`,
      details: { reason: "phone_limit", retryAfter: 86_400 },
    });
    // The five were all sent now, so the oldest is 24 hours old a day from now.
    expect(sixth.headers.get("retry-after")).toBe("86400");
    expect(await savedFor("+251911234567")).toHaveLength(5);
    expect(heard).toEqual([]);
  });

  it("counts the 24 hours before now, of any kind and status; retryAfter runs to the oldest one's 24 hours", async () => {
    const phone = freshPhone();
    // Exactly 24 hours ago is outside the window.
    await sentEarlier(phone, [hoursAgo(24), hoursAgo(30), hoursAgo(23), hoursAgo(2), hoursAgo(1)]);
    await db.bookingRequest.updateMany({
      where: { phone, createdAt: hoursAgo(2) },
      data: {
        status: "declined",
        decidedById: desk.id,
        decidedAt: hoursAgo(1),
        declineReason: "Full",
      },
    });
    expect((await send("room", room({ phone }))).status).toBe(201);
    expect((await send("lounge", lounge({ phone }))).status).toBe(201);

    const refused = await send("room", room({ phone }));
    expect(refused.status).toBe(429);
    expect((await errorOf(refused)).details).toEqual({ reason: "phone_limit", retryAfter: 3_600 });
    expect(refused.headers.get("retry-after")).toBe("3600");
  });

  it("names no phone while the site has none, and follows the venue's limit", async () => {
    await setSite({ sitePhone: null, publicRequestsPerPhoneDay: 2 });
    try {
      const phone = freshPhone();
      await sentEarlier(phone, [hoursAgo(3), hoursAgo(1)]);
      const refused = await send("room", room({ phone }));
      expect(refused.status).toBe(429);
      expect((await errorOf(refused)).message).toBe(
        "You have sent 2 requests in 24 hours. Please call Flamingo instead.",
      );
    } finally {
      await setSite({ sitePhone: SITE_PHONE, publicRequestsPerPhoneDay: 5 });
    }
  });

  it("two sixth requests sent at once save none, and two fifth ones save one", async () => {
    const full = freshPhone();
    await sentEarlier(full, [1, 2, 3, 4, 5].map(hoursAgo));
    const both = await Promise.all([direct(room({ phone: full })), direct(room({ phone: full }))]);
    expect(both.map((result) => result.ok)).toEqual([false, false]);
    expect(await savedFor(full)).toHaveLength(5);

    const four = freshPhone();
    await sentEarlier(four, [1, 2, 3, 4].map(hoursAgo));
    const race = await Promise.all([direct(room({ phone: four })), direct(room({ phone: four }))]);
    expect(race.map((result) => result.ok).sort()).toEqual([false, true]);
    const refused = race.find((result) => !result.ok);
    expect(refused?.ok === false && refused.error.code).toBe("rate_limited");
    expect(await savedFor(four)).toHaveLength(5);
  });
});

describe("The form token and the hidden field (task 2.3)", () => {
  const notices = () => db.notification.count({ where: { kind: "booking_request" } });

  it("Hidden field filled, Form sent too fast: the usual answer, and no row, signal or notice", async () => {
    const before = await notices();
    const bots = [
      ["room", room({ website: "https://spam.example" })],
      ["lounge", lounge({ website: " x " })],
      ["room", room({ formToken: tokenAged(2_900) })],
      ["lounge", lounge({ formToken: tokenAged(0) })],
    ] as const;
    for (const [form, body] of bots) {
      const response = await send(form, body);
      expect(response.status).toBe(201);
      expect(await response.json()).toEqual(RECEIVED);
      expect(await savedFor(body.phone)).toEqual([]);
    }
    expect(await notices()).toBe(before);
    expect(heard).toEqual([]);

    // A blank hidden field and a token of 3 seconds are a person's.
    const person = room({ website: "  ", formToken: tokenAged(3_000) });
    expect((await send("room", person)).status).toBe(201);
    expect(await savedFor(person.phone)).toHaveLength(1);
  });

  it("Old form: older than 2 hours, or forged, it is not sent and the guest is asked to reload", async () => {
    expect((await send("lounge", lounge({ formToken: tokenAged(2 * 3_600_000) }))).status).toBe(
      201,
    );
    const forged = `${NOW.getTime() - FILLED}.${"A".repeat(43)}`;
    const old = [
      lounge({ formToken: tokenAged(2 * 3_600_000 + 1_000) }),
      lounge({ formToken: forged }),
      // A token from the future was not issued by this clock.
      lounge({ formToken: tokenAged(-FILLED) }),
    ];
    for (const body of old) {
      expect(await refusedFields(await send("lounge", body))).toEqual({
        formToken: "This form has expired. Reload the page and send it again.",
      });
      expect(await savedFor(body.phone)).toEqual([]);
    }
  });

  it("a dropped request does not count towards the phone limit", async () => {
    const phone = freshPhone();
    await sentEarlier(phone, [1, 2, 3, 4].map(hoursAgo));
    for (let n = 0; n < 3; n += 1) {
      expect((await send("room", room({ phone, website: "bot" }))).status).toBe(201);
      expect((await send("room", room({ phone, formToken: tokenAged(100) }))).status).toBe(201);
    }
    expect((await send("room", room({ phone }))).status).toBe(201);
    expect(await savedFor(phone)).toHaveLength(5);
  });
});

describe("The public routes (task 2.4)", () => {
  it("GET /requests/token gives a token the forms take", async () => {
    const response = await GET(
      new Request(`${ORIGIN}/api/public/requests/token`, {
        headers: { "x-forwarded-for": address() },
      }),
    );
    expect(response.status).toBe(200);
    const { token } = await dataOf<{ token: string }>(response);
    expect(requests.guest!.tokenAge(token)).toBe(0);
  });

  it("Too many from one connection: the eleventh request in an hour, room and lounge together, is refused", async () => {
    const from = address();
    for (let n = 0; n < 10; n += 1) {
      const response = await send(n % 2 ? "room" : "lounge", n % 2 ? room() : lounge(), { from });
      expect(response.status).toBe(201);
    }
    const eleventh = await send("room", room(), { from });
    expect(eleventh.status).toBe(429);
    expect(await errorOf(eleventh)).toEqual({
      code: "rate_limited",
      message: "Too many requests from this connection. Please try again later or call Flamingo.",
    });
    expect(Number(eleventh.headers.get("retry-after"))).toBeGreaterThan(0);
    // Another connection still gets through.
    expect((await send("room", room())).status).toBe(201);
  });

  it("a replayed Idempotency-Key saves one request", async () => {
    const body = room();
    const from = address();
    const first = await send("room", body, { from, key: "room-form-1" });
    const again = await send("room", body, { from, key: "room-form-1" });
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.headers.get("idempotent-replayed")).toBe("true");
    expect(await again.json()).toEqual(RECEIVED);
    expect(await savedFor(body.phone)).toHaveLength(1);
  });

  it("Requests switched off: a request sent anyway is refused with the closed message and the site phone", async () => {
    expect((await putFlag("requests", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      for (const [form, body] of [
        ["room", room()],
        ["lounge", lounge()],
      ] as const) {
        const response = await send(form, body);
        expect(response.status).toBe(403);
        expect(await errorOf(response)).toEqual({
          code: "forbidden",
          message: `Online requests are closed. Please call Flamingo on ${SITE_PHONE}.`,
          details: { reason: "module-off" },
        });
        expect(await savedFor(body.phone)).toEqual([]);
      }
    } finally {
      expect(
        (await putFlag("requests", { defaultValue: true, version: 0 }, admin.cookie)).status,
      ).toBe(200);
    }
  });

  it("Inn switched off on the site: no room request, and the lounge request still taken", async () => {
    expect((await putFlag("inn", { defaultValue: false }, admin.cookie)).status).toBe(200);
    try {
      const refused = await send("room", room());
      expect(refused.status).toBe(403);
      expect((await errorOf(refused)).details).toEqual({ reason: "module-off" });
      expect((await send("lounge", lounge())).status).toBe(201);
    } finally {
      expect((await putFlag("inn", { defaultValue: true, version: 0 }, admin.cookie)).status).toBe(
        200,
      );
    }
  });
});

describe("The signal and the notice (task 2.5)", () => {
  it("New request reaches front desk: admin and front desk told, with the title and the link; a deactivated account and a waiter not", async () => {
    const body = room();
    expect((await send("room", body)).status).toBe(201);
    const [saved] = await savedFor(body.phone);

    const sent = await db.notification.findMany({ where: { entityId: saved!.id } });
    const recipients = sent.map((notice) => notice.recipientId);
    expect(recipients).toEqual(expect.arrayContaining([admin.id, desk.id]));
    expect(recipients).not.toContain(gone.id);
    expect(recipients).not.toContain(waiter.id);
    for (const notice of sent) {
      expect(notice).toMatchObject({
        kind: "booking_request",
        title: "Room request: Abebe Kebede, 12–14 Jan, 2 guests",
        href: `/requests/${saved!.id}`,
        entityType: "booking-request",
      });
    }
    expect(heard).toContainEqual(["requests", { type: "request.changed", id: saved!.id }]);
  });

  it("a table request's notice names its local start", async () => {
    const body = lounge();
    expect((await send("lounge", body)).status).toBe(201);
    const [saved] = await savedFor(body.phone);
    const notice = await db.notification.findFirst({
      where: { entityId: saved!.id, recipientId: desk.id },
    });
    expect(notice?.title).toBe("Table request: Saba Tesfaye, Mon 11 Jan 20:00, 6 guests");
    expect(heard).toEqual([["requests", { type: "request.changed", id: saved!.id }]]);
  });

  it("a received request writes no audit entry (D16)", async () => {
    expect((await send("room", room())).status).toBe(201);
    await audit.flush();
    expect(await db.auditEntry.count({ where: { entityType: "booking-request" } })).toBe(0);
  });
});
