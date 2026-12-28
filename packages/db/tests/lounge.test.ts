import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src";

/**
 * The lounge reservation rules the database holds (FEATURE-0501, tasks 1.1
 * and 1.2; EPIC-05/D2, D4, D15): from `init`, the window, party, place and
 * no-overlap rules; from `lounge_reservations`, the seated and ended shapes,
 * the length, the guest name and the default length's range.
 */
const db = createDb({ url: testDatabaseUrl(), poolMax: 2 });
afterAll(() => db.$disconnect());

const user = (role = "front_desk") => {
  const id = newId();
  return db.user.create({ data: { id, name: role, email: `${id}@example.et`, role } });
};
const desk = await user();
const waiter = await user("waiter");
const cashier = await user("cashier");

const section = () => db.section.create({ data: { name: `Lounge ${newId()}`, sortOrder: 0 } });
const lounge = await section();
const table = () =>
  db.diningTable.create({
    data: { label: `V${newId().slice(-8)}`, sectionId: lounge.id, seats: 6, qrCode: newId() },
  });

const day = await db.businessDay.create({
  data: { businessDate: new Date("2026-12-27"), openingFloat: 0, openedById: cashier.id },
});
const bill = (tableId: string) =>
  db.bill.create({ data: { kind: "table", tableId, ownerId: waiter.id, businessDayId: day.id } });

const at = (hhmm: string, date = "2027-01-08") => new Date(`${date}T${hhmm}:00+03:00`);

type Overrides = Partial<{
  guestName: string;
  partySize: number;
  startsAt: Date;
  endsAt: Date;
  sectionId: string | null;
  tableId: string | null;
  status: "booked" | "seated" | "completed" | "cancelled" | "no_show";
  billId: string | null;
  seatedAt: Date | null;
  seatedById: string | null;
  endedAt: Date | null;
}>;

/** A booked reservation on `tableId` from 21:00 to 00:00 unless `overrides` say otherwise. */
const reserve = (tableId: string | null, overrides: Overrides = {}) =>
  db.reservation.create({
    data: {
      guestName: "Saba",
      phone: "+251911223344",
      partySize: 6,
      startsAt: at("21:00"),
      endsAt: at("00:00", "2027-01-09"),
      tableId,
      createdById: desk.id,
      ...overrides,
    },
  });

describe("reservation rules from init", () => {
  it("refuses an end at or before the start, an empty party and no place", async () => {
    const { id } = await table();
    // `reservation_length` (below) refuses it too; Postgres names whichever it checks first.
    await expect(reserve(id, { endsAt: at("21:00") })).rejects.toThrow(
      /reservation_(times|length)/,
    );
    await expect(reserve(id, { partySize: 0 })).rejects.toThrow(/reservation_party/);
    await expect(reserve(null)).rejects.toThrow(/reservation_place/);
    await expect(reserve(null, { sectionId: lounge.id })).resolves.toMatchObject({
      sectionId: lounge.id,
      tableId: null,
    });
  });

  it("refuses two booked reservations on one table with overlapping windows", async () => {
    const { id } = await table();
    await reserve(id);
    await expect(
      reserve(id, { startsAt: at("23:00"), endsAt: at("01:00", "2027-01-09") }),
    ).rejects.toThrow(/reservation_no_overlap/);
    expect(await db.reservation.count({ where: { tableId: id } })).toBe(1);
  });

  it("allows back-to-back windows on one table", async () => {
    const { id } = await table();
    await reserve(id, { startsAt: at("19:00"), endsAt: at("21:00") });
    await expect(reserve(id)).resolves.toMatchObject({ startsAt: at("21:00") });
    expect(await db.reservation.count({ where: { tableId: id } })).toBe(2);
  });

  it("lets a cancelled or no-show reservation free its window", async () => {
    const { id } = await table();
    const ended = new Date();
    await reserve(id, { status: "cancelled", endedAt: ended });
    await reserve(id, { status: "no_show", endedAt: ended });
    await expect(reserve(id)).resolves.toMatchObject({ status: "booked" });
  });

  it("keeps a seated reservation's window against a new booking", async () => {
    const { id } = await table();
    const { id: billId } = await bill(id);
    await reserve(id, {
      status: "seated",
      billId,
      seatedAt: new Date(),
      seatedById: waiter.id,
    });
    await expect(reserve(id, { startsAt: at("22:00") })).rejects.toThrow(/reservation_no_overlap/);
  });
});

describe("reservation rules from lounge_reservations", () => {
  it("refuses a seated or completed reservation without its table, bill, time or seater", async () => {
    const { id: tableId } = await table();
    const { id: billId } = await bill(tableId);
    const seated = { status: "seated" as const, billId, seatedAt: new Date(), seatedById: desk.id };
    for (const missing of ["billId", "seatedAt", "seatedById"] as const) {
      await expect(reserve(tableId, { ...seated, [missing]: null })).rejects.toThrow(
        /reservation_seated_shape/,
      );
    }
    await expect(reserve(null, { ...seated, sectionId: lounge.id, endedAt: null })).rejects.toThrow(
      /reservation_seated_shape/,
    );
    await expect(
      reserve(tableId, { ...seated, status: "completed", billId: null, endedAt: new Date() }),
    ).rejects.toThrow(/reservation_seated_shape/);

    // A seated section booking holds both its section and its table.
    await expect(reserve(tableId, { ...seated, sectionId: lounge.id })).resolves.toMatchObject({
      status: "seated",
    });
  });

  it("sets endedAt exactly when the reservation has ended", async () => {
    const { id } = await table();
    const ended = new Date();
    await expect(reserve(id, { endedAt: ended })).rejects.toThrow(/reservation_ended_at/);
    for (const status of ["cancelled", "no_show"] as const) {
      await expect(reserve(id, { status })).rejects.toThrow(/reservation_ended_at/);
    }
    const { id: billId } = await bill(id);
    const seated = { billId, seatedAt: ended, seatedById: waiter.id };
    await expect(reserve(id, { ...seated, status: "seated", endedAt: ended })).rejects.toThrow(
      /reservation_ended_at/,
    );
    await expect(reserve(id, { ...seated, status: "completed" })).rejects.toThrow(
      /reservation_ended_at/,
    );
    await expect(
      reserve(id, { ...seated, status: "completed", endedAt: ended }),
    ).resolves.toMatchObject({ status: "completed" });
  });

  it("refuses a window shorter than 30 minutes or longer than 12 hours", async () => {
    const { id } = await table();
    await expect(reserve(id, { endsAt: at("21:29") })).rejects.toThrow(/reservation_length/);
    await expect(
      reserve(id, { endsAt: at("09:01", "2027-01-09"), startsAt: at("21:00") }),
    ).rejects.toThrow(/reservation_length/);
    await expect(reserve(id, { endsAt: at("21:30") })).resolves.toMatchObject({
      endsAt: at("21:30"),
    });
    const other = await table();
    await expect(reserve(other.id, { endsAt: at("09:00", "2027-01-09") })).resolves.toMatchObject({
      endsAt: at("09:00", "2027-01-09"),
    });
  });

  it("refuses a blank guest name", async () => {
    const { id } = await table();
    for (const guestName of ["", "   "]) {
      await expect(reserve(id, { guestName })).rejects.toThrow(/reservation_guest_name/);
    }
    await expect(reserve(id, { guestName: " Saba " })).resolves.toMatchObject({
      guestName: " Saba ",
    });
  });

  it("keeps the default length between 30 and 720 minutes", async () => {
    const settings = (reservationDefaultMinutes: number) =>
      db.venueSettings.upsert({
        where: { id: 1 },
        create: { id: 1, reservationDefaultMinutes },
        update: { reservationDefaultMinutes },
      });
    for (const minutes of [0, 29, 721]) {
      await expect(settings(minutes)).rejects.toThrow(/venue_settings_reservation_minutes/);
    }
    for (const minutes of [30, 180, 720]) {
      await expect(settings(minutes)).resolves.toMatchObject({
        reservationDefaultMinutes: minutes,
      });
    }
  });

  it("refuses removing the user who seated a reservation", async () => {
    const seater = await user("waiter");
    const { id: tableId } = await table();
    const { id: billId } = await bill(tableId);
    await reserve(tableId, {
      status: "seated",
      billId,
      seatedAt: new Date(),
      seatedById: seater.id,
    });
    await expect(db.user.delete({ where: { id: seater.id } })).rejects.toThrow();
  });

  it("has the reservation_seated notification kind and the live-by-start index", async () => {
    await expect(
      db.notification.create({
        data: {
          recipientId: waiter.id,
          kind: "reservation_seated",
          title: "V1: Saba, party of 6, is seated",
        },
      }),
    ).resolves.toMatchObject({ kind: "reservation_seated" });
    const indexes = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'reservation_live_by_start'`;
    expect(indexes[0]?.indexdef).toMatch(/WHERE \(status = ANY/);
  });
});
