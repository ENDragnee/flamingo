import { hashPassword } from "@waldo/auth/server";
import { datePassed } from "@waldo/core/requests";
import { createDb, type Db } from "@waldo/db";
import { newId } from "@waldo/shared";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import { seedDemoData } from "../../scripts/demo-data";
import { demoHistory } from "../../scripts/demo-history";
import { seedDemoInn } from "../../scripts/demo-inn";
import { seedDemoLounge } from "../../scripts/demo-lounge";
import { seedDemoPayments } from "../../scripts/demo-payments";
import {
  DEMO_LINKED_GUESTS,
  DEMO_REQUESTS,
  DEMO_SITE_FACTS,
  seedDemoRequests,
} from "../../scripts/demo-requests";
import { seedDemoService } from "../../scripts/demo-service";
import { demoSide, failingChecksOf, secondDatabase } from "./demo-history-helpers";

/**
 * `pnpm db:seed`'s demo requests (FEATURE-0812, task 12.1, EPIC-08/D23): the
 * site facts, four open requests (one whose date has passed), a room and a
 * lounge request confirmed by linking the demo inn's and lounge's bookings,
 * one declined, and the open ones' notices, seeded after the whole demo as
 * `seed-demo.mjs` seeds it.
 */

// 15:00 in Addis Ababa (UTC+3), the venue's default timezone: today is 26 Dec.
const NOW = new Date("2026-12-26T12:00:00.000Z");
const TZ = "Africa/Addis_Ababa";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MINUTE);
const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

const NEW_PHONES = [
  "+251920111001",
  "+251920111002",
  "+251920111003",
  "+251920111004",
  "+251920111005",
];

/** `seed-demo.mjs`'s steps before the requests, the history included. */
async function seedOthers(client: Db) {
  await seedDemoData(client);
  await seedDemoService(client, {
    hashPassword,
    generateId: newId,
    now: NOW,
    beforeDay: demoHistory({ generateId: newId }),
  });
  await seedDemoPayments(client, { generateId: newId, now: NOW });
  await seedDemoLounge(client, { now: NOW });
  await seedDemoInn(client, { now: NOW });
}

/** Every row the requests seed writes or may touch. */
async function snapshot(client: Db = db) {
  return {
    requests: await client.bookingRequest.findMany({ orderBy: { id: "asc" } }),
    notifications: await client.notification.findMany({ orderBy: { id: "asc" } }),
    settings: await client.venueSettings.findMany(),
    bookings: await client.booking.count(),
    reservations: await client.reservation.count(),
    bills: await client.bill.count(),
    audit: await client.auditEntry.count(),
  };
}

const byGuest = (guestName: string) =>
  db.bookingRequest.findFirstOrThrow({
    where: { guestName },
    include: {
      roomType: { select: { name: true } },
      section: { select: { name: true } },
      decidedBy: { select: { email: true } },
    },
  });

afterEach(() => {
  vi.unstubAllEnvs();
});

beforeAll(async () => {
  await seedOthers(db);
}, 120_000);

describe("seedDemoRequests", () => {
  it("refuses to run in production and writes nothing", async () => {
    const before = await snapshot();
    vi.stubEnv("NODE_ENV", "production");
    await expect(seedDemoRequests(db, { now: NOW })).rejects.toThrow(/not seeded in production/);
    expect(await snapshot()).toEqual(before);
  });

  it("adds the facts, seven requests and four notices, and a second run changes nothing", async () => {
    const before = await snapshot();
    expect(await seedDemoRequests(db, { now: NOW })).toEqual({
      siteFacts: 4,
      requests: 7,
      notifications: 4,
    });
    const after = await snapshot();
    // No booking, reservation, bill or audit entry (D23).
    expect(after).toMatchObject({
      bookings: before.bookings,
      reservations: before.reservations,
      bills: before.bills,
      audit: before.audit,
    });

    expect(await seedDemoRequests(db, { now: NOW })).toEqual({
      siteFacts: 0,
      requests: 0,
      notifications: 0,
    });
    // Later, on another local day, the requests match on kind, name and phone.
    expect(await seedDemoRequests(db, { now: new Date(NOW.getTime() + 2 * DAY) })).toEqual({
      siteFacts: 0,
      requests: 0,
      notifications: 0,
    });
    expect(await snapshot()).toEqual(after);
  });

  it("holds every CHECK of D21", async () => {
    const checks = await db.$queryRaw<{ name: string }[]>`
      SELECT k.conname AS name FROM pg_constraint k JOIN pg_class c ON c.oid = k.conrelid
      WHERE k.contype = 'c' AND c.relname IN ('BookingRequest', 'VenueSettings')`;
    expect(checks.map((check) => check.name)).toEqual(
      expect.arrayContaining([
        "booking_request_shape",
        "booking_request_decline_reason",
        "booking_request_phone",
        "booking_request_guest_name",
        "booking_request_note",
        "booking_request_party",
        "booking_request_length",
        "booking_request_kind_fields",
        "booking_request_decided",
        "booking_request_link",
        "venue_settings_site_texts",
        "venue_settings_requests_per_phone",
      ]),
    );
    expect(await failingChecksOf(["BookingRequest", "VenueSettings", "Notification"])).toEqual([]);
  });

  it("sets the site facts, with no map link", async () => {
    expect(await db.venueSettings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({
      ...DEMO_SITE_FACTS,
      siteMapUrl: null,
    });
  });

  it("adds the four open requests relative to today, one whose date has passed", async () => {
    const open = await db.bookingRequest.findMany({ where: { status: "open" } });
    expect(open.map((request) => request.guestName).sort()).toEqual([
      "Abebe Kebede",
      "Lulit Haile",
      "Mikias Alemu",
      "Saba Tesfaye",
    ]);
    const shared = {
      status: "open",
      decidedAt: null,
      decidedById: null,
      declineReason: null,
      bookingId: null,
      reservationId: null,
      version: 0,
    };
    expect(await byGuest("Abebe Kebede")).toMatchObject({
      ...shared,
      kind: "room",
      phone: "+251920111001",
      partySize: 2,
      roomType: { name: "Deluxe" },
      checkInDate: date("2027-01-02"),
      checkOutDate: date("2027-01-04"),
      startsAt: null,
      sectionId: null,
      note: "Arriving late, around 22:00",
      createdAt: ago(120),
    });
    expect(await byGuest("Lulit Haile")).toMatchObject({
      ...shared,
      kind: "room",
      phone: "+251920111002",
      partySize: 3,
      roomTypeId: null,
      checkInDate: date("2026-12-27"),
      checkOutDate: date("2026-12-29"),
      note: null,
      createdAt: ago(40),
    });
    expect(await byGuest("Saba Tesfaye")).toMatchObject({
      ...shared,
      kind: "lounge",
      phone: "+251920111003",
      partySize: 6,
      section: { name: "Terrace" },
      // 20:00 in Addis Ababa.
      startsAt: new Date("2026-12-29T17:00:00.000Z"),
      checkInDate: null,
      roomTypeId: null,
      note: "Anniversary",
      createdAt: ago(24 * 60),
    });
    const mikias = await byGuest("Mikias Alemu");
    expect(mikias).toMatchObject({
      ...shared,
      kind: "lounge",
      phone: "+251920111004",
      partySize: 4,
      sectionId: null,
      startsAt: new Date("2026-12-25T16:00:00.000Z"),
      createdAt: ago(3 * 24 * 60),
    });
    expect(open.filter((request) => datePassed(request, NOW, TZ)).map((r) => r.guestName)).toEqual([
      "Mikias Alemu",
    ]);
  });

  it("writes one booking_request notice per open request, to Ruth Assefa only", async () => {
    const notices = await db.notification.findMany({
      where: { kind: "booking_request" },
      include: { recipient: { select: { email: true } } },
      orderBy: { createdAt: "asc" },
    });
    const open = await db.bookingRequest.findMany({ where: { status: "open" } });
    const idOf = (name: string) => open.find((request) => request.guestName === name)!.id;
    expect(
      notices.map(({ title, href, entityType, entityId, createdAt, dismissedAt, recipient }) => ({
        title,
        href,
        entityType,
        entityId,
        createdAt,
        dismissedAt,
        recipient: recipient.email,
      })),
    ).toEqual(
      [
        ["Mikias Alemu", "Table request: Mikias Alemu, Fri 25 Dec 19:00, 4 guests", 3 * 24 * 60],
        ["Saba Tesfaye", "Table request: Saba Tesfaye, Tue 29 Dec 20:00, 6 guests", 24 * 60],
        ["Abebe Kebede", "Room request: Abebe Kebede, 2–4 Jan, 2 guests", 120],
        ["Lulit Haile", "Room request: Lulit Haile, 27–29 Dec, 3 guests", 40],
      ].map(([name, title, sent]) => ({
        title,
        href: `/requests/${idOf(name as string)}`,
        entityType: "booking-request",
        entityId: idOf(name as string),
        createdAt: ago(sent as number),
        dismissedAt: null,
        recipient: "ruth@demo.flamingo.test",
      })),
    );
  });

  it("links the inn's Hiwot Lemma booking and the lounge's Nardos Yilma reservation", async () => {
    const booking = await db.booking.findFirstOrThrow({
      where: { guest: { fullName: DEMO_LINKED_GUESTS.room } },
      include: { guest: true },
    });
    const room = await byGuest(DEMO_LINKED_GUESTS.room);
    expect(room).toMatchObject({
      kind: "room",
      status: "confirmed",
      bookingId: booking.id,
      reservationId: null,
      phone: booking.guest.phone,
      partySize: booking.guests,
      checkInDate: booking.checkInDate,
      checkOutDate: booking.checkOutDate,
      roomTypeId: booking.roomTypeId,
      startsAt: null,
      declineReason: null,
      decidedBy: { email: "ruth@demo.flamingo.test" },
      version: 1,
    });
    // Booked by phone two days ago; the website request linked to it then.
    expect(booking.createdAt).toEqual(ago(2 * 24 * 60));
    expect(room.createdAt.getTime()).toBeGreaterThan(booking.createdAt.getTime());
    expect(room.decidedAt!.getTime()).toBeGreaterThan(room.createdAt.getTime());
    expect(NOW.getTime() - room.decidedAt!.getTime()).toBeGreaterThan(DAY + 12 * 60 * MINUTE);

    const reservation = await db.reservation.findFirstOrThrow({
      where: { guestName: DEMO_LINKED_GUESTS.lounge },
      include: { table: { select: { sectionId: true } } },
    });
    const lounge = await byGuest(DEMO_LINKED_GUESTS.lounge);
    expect(lounge).toMatchObject({
      kind: "lounge",
      status: "confirmed",
      reservationId: reservation.id,
      bookingId: null,
      phone: reservation.phone,
      partySize: reservation.partySize,
      startsAt: reservation.startsAt,
      sectionId: reservation.table!.sectionId,
      checkInDate: null,
      decidedBy: { email: "ruth@demo.flamingo.test" },
      version: 1,
    });
    expect(lounge.createdAt.getTime()).toBeGreaterThan(reservation.createdAt.getTime());
    expect(lounge.decidedAt!.getTime()).toBeLessThan(NOW.getTime());
  });

  it("declines Tewodros Bekele's Suite request with its reason, yesterday", async () => {
    expect(await byGuest("Tewodros Bekele")).toMatchObject({
      kind: "room",
      status: "declined",
      phone: "+251920111005",
      partySize: 2,
      roomType: { name: "Suite" },
      checkInDate: date("2026-12-29"),
      checkOutDate: date("2026-12-31"),
      declineReason: "No Suite free on those dates",
      decidedBy: { email: "ruth@demo.flamingo.test" },
      decidedAt: ago(24 * 60),
      bookingId: null,
      reservationId: null,
      version: 1,
    });
    expect(
      await db.notification.count({ where: { kind: "booking_request", dismissedAt: null } }),
    ).toBe(4);
  });

  it("gives the new guests phones that no other demo seed uses", async () => {
    expect(DEMO_REQUESTS.map((request) => request.phone)).toEqual(NEW_PHONES);
    // Every column called phone, in every table but the requests'.
    const columns = await db.$queryRaw<{ table: string; column: string }[]>`
      SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
      WHERE table_schema = current_schema() AND column_name ILIKE '%phone%'
        AND table_name <> 'BookingRequest' AND data_type = 'text'`;
    expect(columns.map((column) => column.table)).toEqual(
      expect.arrayContaining(["Guest", "Reservation"]),
    );
    const uses = async (table: string, column: string, phones: string[]) => {
      const [row] = await db.$queryRawUnsafe<{ count: bigint }[]>(
        `SELECT count(*) AS count FROM "${table}" WHERE regexp_replace("${column}", '[^+0-9]', '', 'g') = ANY($1)`,
        phones,
      );
      return row!.count;
    };
    // The query finds a phone the inn seed does use.
    expect(await uses("Guest", "phone", ["+251917550600"])).toBe(1n);
    for (const { table, column } of columns) {
      expect(await uses(table, column, NEW_PHONES), `${table}.${column}`).toBe(0n);
    }
    // The linked requests carry their own guest's phone, as front desk searches by it (D22).
    const linked = await db.bookingRequest.findMany({
      where: { status: "confirmed" },
      include: {
        booking: { select: { guest: { select: { phone: true } } } },
        reservation: { select: { phone: true } },
      },
    });
    expect(linked).toHaveLength(2);
    for (const request of linked) {
      expect(NEW_PHONES).not.toContain(request.phone);
      expect(request.phone).toBe(request.booking?.guest.phone ?? request.reservation?.phone);
    }
  });

  it("leaves the other seeds' rows as they are without it, keeps a set fact, and skips a missing link", async () => {
    const second = await secondDatabase((url) => createDb({ url, poolMax: 1 }));
    try {
      const plain = second.client;
      await seedOthers(plain);
      const side = await demoSide(db);
      expect({
        ...side,
        notifications: side.notifications.filter((notice) => notice.kind !== "booking_request"),
      }).toEqual(await demoSide(plain));

      // A fact admin set stays; the inn's Hiwot Lemma booking is gone.
      await plain.venueSettings.upsert({
        where: { id: 1 },
        create: { id: 1, sitePhone: "+251 911 000 111" },
        update: { sitePhone: "+251 911 000 111" },
      });
      const hiwot = await plain.booking.findFirstOrThrow({
        where: { guest: { fullName: DEMO_LINKED_GUESTS.room } },
        select: { id: true, guestId: true },
      });
      await plain.booking.delete({ where: { id: hiwot.id } });
      await plain.guest.delete({ where: { id: hiwot.guestId } });

      expect(await seedDemoRequests(plain, { now: NOW })).toEqual({
        siteFacts: 3,
        requests: 6,
        notifications: 4,
      });
      expect(await plain.venueSettings.findUniqueOrThrow({ where: { id: 1 } })).toMatchObject({
        ...DEMO_SITE_FACTS,
        sitePhone: "+251 911 000 111",
      });
      expect(
        await plain.bookingRequest.count({ where: { guestName: DEMO_LINKED_GUESTS.room } }),
      ).toBe(0);
      expect(
        await plain.bookingRequest.count({
          where: { guestName: DEMO_LINKED_GUESTS.lounge, status: "confirmed" },
        }),
      ).toBe(1);
    } finally {
      await second.drop();
    }
  }, 180_000);
});
