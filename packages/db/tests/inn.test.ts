import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb } from "../src";

/**
 * The inn rules the database holds (FEATURE-0601, tasks 1.1 and 1.2;
 * EPIC-06/D2, D12, D18, D25): from `init`, the room number, rate, note,
 * dates and no-overlap rules, the folio line's shape, one night per folio
 * and the append-only lines; from `inn_stays`, the stay and ending shapes,
 * guests and length, the closed folio, the poster, the payment line's
 * uniqueness, the blank texts, the status log, the times and the new
 * notification kind.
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

const day = await db.businessDay.create({
  data: { businessDate: new Date("2026-12-27"), openingFloat: 0, openedById: cashier.id },
});

const roomType = (overrides: Partial<{ name: string; nightlyRate: number }> = {}) =>
  db.roomType.create({
    data: { name: `Deluxe ${newId()}`, maxGuests: 2, nightlyRate: 350_000, ...overrides },
  });
const deluxe = await roomType();

const room = (overrides: Partial<{ number: string; roomTypeId: string }> = {}) =>
  db.room.create({
    data: { number: newId().slice(-8), floor: 1, roomTypeId: deluxe.id, ...overrides },
  });

const guest = (overrides: Partial<{ fullName: string; surname: string }> = {}) =>
  db.guest.create({
    data: { fullName: "Yonas Kebede", surname: "Kebede", phone: "+251911223344", ...overrides },
  });

const date = (value: string) => new Date(`${value}T00:00:00.000Z`);

type BookingOverrides = Partial<{
  roomId: string | null;
  guests: number;
  checkInDate: Date;
  checkOutDate: Date;
  status: "booked" | "checked_in" | "checked_out" | "cancelled" | "no_show";
  checkedInAt: Date | null;
  checkedInById: string | null;
  checkedOutAt: Date | null;
  checkedOutById: string | null;
  endedAt: Date | null;
}>;

/** A booked 12 to 14 December stay of `roomId` unless `overrides` say otherwise. */
const book = async (roomId: string | null, overrides: BookingOverrides = {}) =>
  db.booking.create({
    data: {
      guestId: (await guest()).id,
      roomTypeId: deluxe.id,
      roomId,
      guests: 2,
      checkInDate: date("2026-12-12"),
      checkOutDate: date("2026-12-14"),
      createdById: desk.id,
      ...overrides,
    },
  });

const checkedIn = {
  status: "checked_in",
  checkedInAt: new Date(),
  checkedInById: desk.id,
} as const;

/** An open folio on a checked-in stay in a new room. */
const openFolio = async () => {
  const { id } = await room();
  const booking = await book(id, checkedIn);
  return db.folio.create({ data: { bookingId: booking.id } });
};

const night = (folioId: string, nightDate: string, postedById: string | null = desk.id) =>
  db.folioLine.create({
    data: {
      folioId,
      kind: "night",
      description: "Night of 12 Dec · Deluxe",
      amount: 350_000,
      nightDate: date(nightDate),
      postedById,
    },
  });

/** A bill part with a room charge payment on it. */
const roomChargePayment = async () => {
  const bill = await db.bill.create({
    data: { kind: "tab", tabName: "Ahmed", ownerId: waiter.id, businessDayId: day.id },
  });
  const part = await db.billPart.create({
    data: { billId: bill.id, index: 1, mode: "whole", amountDue: 50_000 },
  });
  return db.payment.create({
    data: {
      billPartId: part.id,
      method: "room",
      entry: "room_charge",
      amount: 50_000,
      takenById: waiter.id,
      businessDayId: day.id,
    },
  });
};

const roomCharge = (folioId: string, paymentId: string) =>
  db.folioLine.create({
    data: {
      folioId,
      kind: "room_charge",
      description: "Ahmed · part 1 of 1",
      amount: 50_000,
      paymentId,
      postedById: waiter.id,
    },
  });

describe("inn rules from init", () => {
  it("keeps room numbers unique among live rooms, and frees a removed room's number", async () => {
    const first = await room({ number: "104" });
    await expect(room({ number: "104" })).rejects.toThrow(/room_number_live|Unique constraint/);
    await db.room.update({ where: { id: first.id }, data: { removedAt: new Date() } });
    await expect(room({ number: "104" })).resolves.toMatchObject({ number: "104" });
  });

  it("refuses a rate of 0, an out-of-order room without a note, and dates the wrong way round", async () => {
    await expect(roomType({ nightlyRate: 0 })).rejects.toThrow(/room_type_rate/);
    const { id } = await room();
    await expect(
      db.room.update({ where: { id }, data: { status: "out_of_order" } }),
    ).rejects.toThrow(/room_ooo_note/);
    await expect(
      book(id, { checkInDate: date("2026-12-14"), checkOutDate: date("2026-12-14") }),
    ).rejects.toThrow(/booking_dates/);
  });

  it("refuses two live bookings of one room on one night", async () => {
    const { id } = await room();
    await book(id);
    await expect(
      book(id, { checkInDate: date("2026-12-13"), checkOutDate: date("2026-12-15") }),
    ).rejects.toThrow(/booking_room_no_overlap/);
    await expect(book(id, checkedIn)).rejects.toThrow(/booking_room_no_overlap/);
    expect(await db.booking.count({ where: { roomId: id } })).toBe(1);
  });

  it("lets back-to-back stays share the changeover day", async () => {
    const { id } = await room();
    await book(id);
    await expect(
      book(id, { checkInDate: date("2026-12-14"), checkOutDate: date("2026-12-16") }),
    ).resolves.toMatchObject({ roomId: id });
    await expect(
      book(id, { checkInDate: date("2026-12-10"), checkOutDate: date("2026-12-12") }),
    ).resolves.toMatchObject({ roomId: id });
  });

  it("does not hold a cancelled or no-show booking's nights", async () => {
    const { id } = await room();
    const ended = new Date();
    await book(id, { status: "cancelled", endedAt: ended });
    await book(id, { status: "no_show", endedAt: ended });
    await expect(book(id)).resolves.toMatchObject({ status: "booked" });
    // Nor a booking with no room: by-type bookings are counted, not constrained.
    await book(null);
    await book(null);
  });

  it("posts a night once per folio", async () => {
    const folio = await openFolio();
    await night(folio.id, "2026-12-12");
    await expect(night(folio.id, "2026-12-12")).rejects.toThrow(/Unique constraint/);
    const { count } = await db.folioLine.createMany({
      data: [
        {
          folioId: folio.id,
          kind: "night",
          description: "Night",
          amount: 1,
          nightDate: date("2026-12-12"),
          postedById: null,
        },
        {
          folioId: folio.id,
          kind: "night",
          description: "Night",
          amount: 1,
          nightDate: date("2026-12-13"),
          postedById: null,
        },
      ],
      skipDuplicates: true,
    });
    expect(count).toBe(1);
  });

  it("refuses a folio line of the wrong shape", async () => {
    const folio = await openFolio();
    const line = (data: Record<string, unknown>) =>
      db.folioLine.create({
        data: { folioId: folio.id, description: "Line", postedById: desk.id, ...data } as never,
      });
    await expect(line({ kind: "night", amount: 100 })).rejects.toThrow(/folio_line_shape/);
    await expect(line({ kind: "room_charge", amount: 100 })).rejects.toThrow(/folio_line_shape/);
    await expect(line({ kind: "payment", amount: -100 })).rejects.toThrow(/folio_line_shape/);
    const posted = await night(folio.id, "2026-12-12");
    await expect(
      line({ kind: "reversal", amount: -350_000, reversesId: posted.id }),
    ).rejects.toThrow(/folio_line_shape/);
    await expect(
      line({ kind: "reversal", amount: -350_000, reversesId: posted.id, reason: "Late check-out" }),
    ).resolves.toMatchObject({ kind: "reversal" });
  });

  it("never updates or deletes a folio line or a room status log row", async () => {
    const folio = await openFolio();
    const posted = await night(folio.id, "2026-12-12");
    await expect(
      db.folioLine.update({ where: { id: posted.id }, data: { amount: 1 } }),
    ).rejects.toThrow("FolioLine is append-only");
    await expect(db.folioLine.delete({ where: { id: posted.id } })).rejects.toThrow(
      "FolioLine is append-only",
    );
    const { id: roomId } = await room();
    const log = await db.roomStatusLog.create({
      data: { roomId, from: "ready", to: "dirty", actorId: desk.id },
    });
    await expect(
      db.roomStatusLog.update({ where: { id: log.id }, data: { note: "x" } }),
    ).rejects.toThrow("RoomStatusLog is append-only");
    await expect(db.roomStatusLog.delete({ where: { id: log.id } })).rejects.toThrow(
      "RoomStatusLog is append-only",
    );
  });
});

describe("inn rules from inn_stays", () => {
  it("needs a stay's room and who checked it in, and who checked it out", async () => {
    await expect(book(null, checkedIn)).rejects.toThrow(/booking_stay_shape/);
    const { id } = await room();
    await expect(book(id, { status: "checked_in", checkedInAt: new Date() })).rejects.toThrow(
      /booking_stay_shape/,
    );
    await expect(book(id, { ...checkedIn, status: "checked_out" })).rejects.toThrow(
      /booking_stay_shape/,
    );
    await expect(book(id, { checkedInAt: new Date(), checkedInById: desk.id })).rejects.toThrow(
      /booking_stay_shape/,
    );
    const stay = await book(id, checkedIn);
    await expect(
      db.booking.update({
        where: { id: stay.id },
        data: { status: "checked_out", checkedOutAt: new Date(), checkedOutById: desk.id },
      }),
    ).resolves.toMatchObject({ status: "checked_out", checkedInById: desk.id });
  });

  it("sets endedAt exactly when a booking is cancelled or a no-show", async () => {
    const { id } = await room();
    await expect(book(id, { status: "cancelled" })).rejects.toThrow(/booking_ended_at/);
    await expect(book(id, { endedAt: new Date() })).rejects.toThrow(/booking_ended_at/);
    const booking = await book(id);
    await expect(
      db.booking.update({
        where: { id: booking.id },
        data: { status: "no_show", endedAt: new Date() },
      }),
    ).resolves.toMatchObject({ status: "no_show" });
  });

  it("keeps guests to 1 to 20 and a stay to 60 nights", async () => {
    await expect(book(null, { guests: 0 })).rejects.toThrow(/booking_guests/);
    await expect(book(null, { guests: 21 })).rejects.toThrow(/booking_guests/);
    await expect(book(null, { guests: 20 })).resolves.toMatchObject({ guests: 20 });
    const from = date("2027-01-01");
    await expect(
      book(null, { checkInDate: from, checkOutDate: date("2027-03-03") }),
    ).rejects.toThrow(/booking_length/);
    await expect(
      book(null, { checkInDate: from, checkOutDate: date("2027-03-02") }),
    ).resolves.toMatchObject({ status: "booked" });
  });

  it("sets closedAt exactly when a folio is closed", async () => {
    const folio = await openFolio();
    await expect(
      db.folio.update({ where: { id: folio.id }, data: { status: "closed" } }),
    ).rejects.toThrow(/folio_closed_at/);
    await expect(
      db.folio.update({ where: { id: folio.id }, data: { closedAt: new Date() } }),
    ).rejects.toThrow(/folio_closed_at/);
    await expect(
      db.folio.update({
        where: { id: folio.id },
        data: { status: "closed", closedAt: new Date() },
      }),
    ).resolves.toMatchObject({ status: "closed" });
  });

  it("lets only a night have no poster", async () => {
    const folio = await openFolio();
    await expect(night(folio.id, "2026-12-12", null)).resolves.toMatchObject({ postedById: null });
    const payment = await roomChargePayment();
    await expect(
      db.folioLine.create({
        data: {
          folioId: folio.id,
          kind: "room_charge",
          description: "T2",
          amount: 50_000,
          paymentId: payment.id,
        },
      }),
    ).rejects.toThrow(/folio_line_poster/);
  });

  it("puts one payment's room charge on two folios, never twice on one", async () => {
    const payment = await roomChargePayment();
    const wrong = await openFolio();
    const right = await openFolio();
    await roomCharge(wrong.id, payment.id);
    await expect(roomCharge(wrong.id, payment.id)).rejects.toThrow(/Unique constraint/);
    await expect(roomCharge(right.id, payment.id)).resolves.toMatchObject({ folioId: right.id });
    expect(
      await db.payment.findUnique({ where: { id: payment.id }, select: { folioLines: true } }),
    ).toMatchObject({ folioLines: [{ folioId: wrong.id }, { folioId: right.id }] });
  });

  it("puts a payment line's payment on one folio only", async () => {
    const folio = await openFolio();
    const other = await openFolio();
    const payment = await db.payment.create({
      data: {
        folioId: folio.id,
        method: "cash",
        entry: "counter",
        amount: 100_000,
        takenById: desk.id,
        businessDayId: day.id,
      },
    });
    const line = (folioId: string) =>
      db.folioLine.create({
        data: {
          folioId,
          kind: "payment",
          description: "Cash",
          amount: -100_000,
          paymentId: payment.id,
          postedById: desk.id,
        },
      });
    await line(folio.id);
    await expect(line(other.id)).rejects.toThrow(/folio_line_payment_once|Unique constraint/);
  });

  it("refuses blank names, half an ID, a blank type name, a bad room number and a blank line", async () => {
    await expect(guest({ fullName: "  " })).rejects.toThrow(/guest_names/);
    await expect(guest({ surname: "" })).rejects.toThrow(/guest_names/);
    const base = { fullName: "Sara Johnson", surname: "Johnson", phone: "+447700900123" };
    await expect(
      db.guest.create({ data: { ...base, idDocumentType: "passport" } }),
    ).rejects.toThrow(/guest_id_document/);
    await expect(
      db.guest.create({ data: { ...base, idDocumentType: "passport", idNumber: " " } }),
    ).rejects.toThrow(/guest_id_document/);
    await expect(
      db.guest.create({ data: { ...base, idDocumentType: "passport", idNumber: "P123" } }),
    ).resolves.toMatchObject({ idNumber: "P123" });
    await expect(roomType({ name: " " })).rejects.toThrow(/room_type_name/);
    await expect(room({ number: " 105" })).rejects.toThrow(/room_number_shape/);
    await expect(room({ number: "12345678901" })).rejects.toThrow(/room_number_shape/);
    await expect(room({ number: "" })).rejects.toThrow(/room_number_shape/);
    const folio = await openFolio();
    await expect(
      db.folioLine.create({
        data: {
          folioId: folio.id,
          kind: "night",
          description: " ",
          amount: 1,
          nightDate: date("2026-12-12"),
          postedById: desk.id,
        },
      }),
    ).rejects.toThrow(/folio_line_description/);
  });

  it("logs only a status change that changes something", async () => {
    const { id } = await room();
    await expect(
      db.roomStatusLog.create({
        data: { roomId: id, from: "dirty", to: "dirty", actorId: desk.id },
      }),
    ).rejects.toThrow(/room_status_log_change/);
  });

  it("keeps the check-in and check-out times HH:MM, defaulting to 14:00 and 11:00", async () => {
    const settings = await db.venueSettings.upsert({
      where: { id: 1 },
      create: { id: 1 },
      update: {},
    });
    expect(settings).toMatchObject({ checkInTime: "14:00", checkOutTime: "11:00" });
    for (const bad of ["24:00", "9:00", "11:60", "noon"]) {
      await expect(
        db.venueSettings.update({ where: { id: 1 }, data: { checkOutTime: bad } }),
      ).rejects.toThrow(/venue_settings_inn_times/);
    }
    await expect(
      db.venueSettings.update({ where: { id: 1 }, data: { checkOutTime: "12:00" } }),
    ).resolves.toMatchObject({ checkOutTime: "12:00" });
    await db.venueSettings.update({ where: { id: 1 }, data: { checkOutTime: "11:00" } });
  });

  it("has the room-ready notification kind and the list indexes", async () => {
    await expect(
      db.notification.create({
        data: { recipientId: desk.id, kind: "room_ready_for_arrival", title: "Room 104 is ready" },
      }),
    ).resolves.toMatchObject({ kind: "room_ready_for_arrival" });
    const indexes = await db.$queryRaw<{ indexname: string }[]>`
      SELECT indexname FROM pg_indexes WHERE tablename IN ('Booking', 'FolioLine')`;
    expect(indexes.map(({ indexname }) => indexname)).toEqual(
      expect.arrayContaining([
        "booking_live_by_dates",
        "Booking_roomId_checkInDate_idx",
        "folio_line_payment_once",
        "FolioLine_folioId_paymentId_key",
      ]),
    );
  });
});
