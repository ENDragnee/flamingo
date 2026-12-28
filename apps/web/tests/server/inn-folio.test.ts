import type { BusinessDayView, FolioView, PaymentReviewEntry } from "@waldo/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { serveRound, viewOf, type Cookies } from "./billing-helpers";
import {
  checkedInStay,
  folioOf,
  payFolio,
  reverse,
  roomChargeLine,
  roomType,
  viewFolio,
} from "./inn-folio-helpers";
import { call, dataOf, errorOf, listen, menuItem, openDay, openTab } from "./service-helpers";

/**
 * The folio, its typed payments and corrections (FEATURE-0605, tasks 5.1,
 * 5.2, 5.4 and 5.5; guest-folio spec; EPIC-06/D16 to D18, D23, D24) through
 * the mounted `/api` route against a real database. Gateway charges on a
 * folio are in `inn-folio-charges.test.ts`.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "folio-boss@example.et");
const desk = await signedInStaff("front_desk", "folio-desk@example.et");
const cashier = await signedInStaff("cashier", "folio-cashier@example.et");
const waiter = await signedInStaff("waiter", "folio-waiter@example.et");
const bartender = await signedInStaff("bartender", "folio-bar@example.et");
const kitchen = await signedInStaff("kitchen", "folio-kitchen@example.et");
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

const deluxe = await roomType("Deluxe Double", 350_000);
let guests = 0;
/** A stay of `nights` 3,500 ETB nights from 20 Dec, for a guest named once per test. */
async function stay(nights = 2, name?: string) {
  guests += 1;
  const dates = Array.from(
    { length: nights },
    (_, i) => `2026-12-${String(20 + i).padStart(2, "0")}`,
  );
  return checkedInStay({
    typeId: deluxe.id,
    typeName: deluxe.name,
    rate: deluxe.nightlyRate,
    guest: name ?? `Guest${guests} Surname${guests}`,
    deskId: desk.id,
    nights: dates,
    checkOutDate: "2026-12-28",
  });
}

const cash = (amount: number) => ({ entry: "counter", method: "cash", amount }) as const;
const paymentsOn = (folioId: string) => db.payment.findMany({ where: { folioId } });

describe("Day not open", () => {
  it("a folio payment is refused and front desk is told to ask the cashier", async () => {
    const { folio } = await stay(1);
    const response = await payFolio(folio.id, cash(100_000), desk.cookie);
    expect(response.status).toBe(409);
    expect(await errorOf(response)).toMatchObject({
      message: "The day has not been opened yet. Ask the cashier.",
      details: { reason: "day_not_open" },
    });
    expect(await paymentsOn(folio.id)).toHaveLength(0);
  });
});

// Opened once the test above has run: top-level awaits run before any test.
let day: BusinessDayView;
let beer: Awaited<ReturnType<typeof menuItem>>;

/** A served 900 ETB bar tab's part, to charge to a room. */
async function barPart(name: string) {
  const tab = await openTab(name, waiter.cookie);
  await serveRound(tab.id, [[beer.serveId, 1]], cookies);
  const [part] = (await viewOf(tab.id, waiter.cookie)).parts;
  return part!;
}

async function barCharge(folioId: string, name: string) {
  const part = await barPart(name);
  return roomChargeLine({
    folioId,
    partId: part.id,
    amount: 90_000,
    waiterId: waiter.id,
    businessDayId: day.id,
    description: `${name} · part 1 of 1`,
  });
}

describe("With the day open", () => {
  beforeAll(async () => {
    day = await openDay(cashier.cookie, 0);
    beer = await menuItem(admin.cookie, "Ambo Beer", "bar", 90_000);
  });

  describe("Folio lines (5.1)", () => {
    it("Two nights and a bar bill: 2 × 3,500, 900 and a 4,000 payment leave 3,900 due", async () => {
      const { booking, folio, room, guest } = await stay(2, "Ahmed Ali");
      await barCharge(folio.id, "Ahmed Ali (room)");
      expect((await payFolio(folio.id, cash(400_000), desk.cookie)).status).toBe(201);

      const view = await viewFolio(booking.id, desk.cookie);
      expect(view.balance).toBe(390_000);
      expect(view).toMatchObject({
        id: folio.id,
        status: "open",
        booking: {
          id: booking.id,
          guest: { id: guest.id, fullName: "Ahmed Ali", surname: "Ali" },
          room: { id: room.id, number: room.number },
          checkInDate: "2026-12-20",
          status: "checked_in",
        },
        pendingCharge: null,
      });
      expect(view.lines.map((line) => [line.kind, line.amount])).toEqual([
        ["night", 350_000],
        ["night", 350_000],
        ["room_charge", 90_000],
        ["payment", -400_000],
      ]);
      // The night audit's nights have no poster; the rest name who posted them.
      expect(view.lines[0]).toMatchObject({
        postedBy: null,
        nightDate: "2026-12-20",
        reversed: false,
      });
      expect(view.lines[3]).toMatchObject({ description: "Cash", postedBy: { id: desk.id } });
      // The folio's view carries nothing of the guest's contact (D16).
      expect(JSON.stringify(view)).not.toContain("0911223344");
    });

    it("needs inn.folio.manage, and a booking not checked in has no folio", async () => {
      const { booking } = await stay(1);
      expect((await folioOf(booking.id, waiter.cookie)).status).toBe(403);
      const unknown = await folioOf("018f0000-0000-7000-8000-000000000000", desk.cookie);
      expect(unknown.status).toBe(404);

      const guest = await db.guest.create({
        data: { fullName: "Later Guest", surname: "Guest", phone: "0911000000" },
      });
      const booked = await db.booking.create({
        data: {
          guestId: guest.id,
          roomTypeId: deluxe.id,
          guests: 1,
          checkInDate: new Date("2027-01-10T00:00:00Z"),
          checkOutDate: new Date("2027-01-12T00:00:00Z"),
          createdById: desk.id,
        },
      });
      const none = await folioOf(booked.id, desk.cookie);
      expect(none.status).toBe(404);
      expect((await errorOf(none)).message).toBe(
        "The booking has no folio until the guest checks in",
      );
    });
  });

  describe("Typed folio payments (5.2)", () => {
    it("Deposit on arrival: a 3,500 ETB cash payment shows and the balance drops by it", async () => {
      const { booking, folio } = await stay(1);
      const { heard, stop } = listen(["frontdesk"]);
      const response = await payFolio(folio.id, cash(350_000), desk.cookie);
      stop();
      expect(response.status).toBe(201);
      const view = await dataOf<FolioView>(response);
      expect(view.balance).toBe(0);
      expect(view.lines.at(-1)).toMatchObject({ kind: "payment", amount: -350_000 });
      expect(heard).toContainEqual(["frontdesk", { type: "folio.changed", id: folio.id }]);

      const [payment] = await paymentsOn(folio.id);
      expect(payment).toMatchObject({
        method: "cash",
        entry: "counter",
        amount: 350_000,
        tip: 0,
        billPartId: null,
        takenById: desk.id,
        businessDayId: day.id,
        isOverpayment: false,
      });
      expect((await viewFolio(booking.id, desk.cookie)).balance).toBe(0);
      // Routine payments are not audited (D24).
      expect(await auditEntries("payment.manual", desk.id)).toHaveLength(0);
    });

    it("More than is due: a 5,000 ETB payment on 3,500 due is refused with the amount due", async () => {
      const { folio } = await stay(1);
      const response = await payFolio(folio.id, cash(500_000), desk.cookie);
      expect(response.status).toBe(422);
      expect((await errorOf(response)).details).toEqual({
        balance: 350_000,
        fields: [{ field: "amount", messages: ["The folio has 3,500.00 ETB due"] }],
      });
      expect(await paymentsOn(folio.id)).toHaveLength(0);
    });

    it("a manual payment is audited and listed for review with the folio's label", async () => {
      const { folio, room } = await stay(1, "Yonas Kebede");
      const response = await payFolio(
        folio.id,
        {
          entry: "manual",
          method: "telebirr",
          reference: "TB-1001",
          reason: "The push did not reach the guest",
          amount: 200_000,
        },
        desk.cookie,
      );
      expect(response.status).toBe(201);
      const [payment] = await paymentsOn(folio.id);

      const [entry] = await auditEntries("payment.manual", desk.id);
      expect(entry).toMatchObject({ entityType: "payment", entityId: payment!.id });
      expect(entry!.after).toMatchObject({
        folioId: folio.id,
        amount: 200_000,
        reference: "TB-1001",
      });

      const listed = await call("GET", "/api/v1/payments/review", admin.cookie);
      expect(listed.status).toBe(200);
      const entries = await dataOf<PaymentReviewEntry[]>(listed);
      expect(entries.find((candidate) => candidate.payment.id === payment!.id)).toEqual({
        flag: "manual",
        bill: null,
        folio: {
          id: folio.id,
          bookingId: expect.any(String),
          label: `Room ${room.number} · Yonas Kebede`,
        },
        payment: expect.objectContaining({ entry: "manual", amount: 200_000 }),
      });

      const reviewed = await call("POST", `/api/v1/payments/${payment!.id}/review`, admin.cookie);
      expect(reviewed.status).toBe(200);
      const [review] = await auditEntries("payment.reviewed", admin.id);
      expect(review).toMatchObject({ entityType: "payment", entityId: payment!.id });
      expect(review!.after).toMatchObject({ folioId: folio.id, flag: "manual" });
    });

    it("cash folio payments count in the day close's expected cash", async () => {
      const expected = async () => {
        const response = await call("GET", "/api/v1/day/close", cashier.cookie);
        expect(response.status).toBe(200);
        return (await dataOf<{ expectedCash: number }>(response)).expectedCash;
      };
      const before = await expected();
      const { folio } = await stay(1);
      expect((await payFolio(folio.id, cash(120_000), desk.cookie)).status).toBe(201);
      expect(await expected()).toBe(before + 120_000);
    });

    it("a closed folio takes no payment", async () => {
      const { folio } = await stay(1);
      await db.folio.update({
        where: { id: folio.id },
        data: { status: "closed", closedAt: new Date() },
      });
      const response = await payFolio(folio.id, cash(100_000), desk.cookie);
      expect(response.status).toBe(409);
      expect((await errorOf(response)).details).toEqual({ reason: "folio_closed" });
    });

    it("needs inn.folio.manage", async () => {
      const { folio } = await stay(1);
      expect((await payFolio(folio.id, cash(100_000), cashier.cookie)).status).toBe(403);
      expect((await payFolio(folio.id, cash(100_000), waiter.cookie)).status).toBe(403);
    });
  });

  describe("Idempotency (5.5)", () => {
    it("a replayed payment records one Payment", async () => {
      const { folio } = await stay(1);
      const key = crypto.randomUUID();
      const first = await payFolio(folio.id, cash(100_000), desk.cookie, key);
      const again = await payFolio(folio.id, cash(100_000), desk.cookie, key);
      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(await paymentsOn(folio.id)).toHaveLength(1);
      expect((await dataOf<FolioView>(again)).balance).toBe(250_000);
    });
  });

  describe("Folio corrections (5.4)", () => {
    it("Wrong charge: a reversal with a reason, and the original line stays", async () => {
      const { folio } = await stay(1);
      const charge = await barCharge(folio.id, "Wrong room tab");
      const { heard, stop } = listen(["frontdesk"]);
      const response = await reverse(
        folio.id,
        charge.id,
        { reason: "Posted to the wrong room" },
        desk.cookie,
      );
      stop();
      expect(response.status).toBe(201);
      const view = await dataOf<FolioView>(response);
      expect(view.balance).toBe(350_000);
      const original = view.lines.find((line) => line.id === charge.id);
      expect(original).toMatchObject({ kind: "room_charge", amount: 90_000, reversed: true });
      expect(view.lines.at(-1)).toMatchObject({
        kind: "reversal",
        amount: -90_000,
        reversesId: charge.id,
        reason: "Posted to the wrong room",
        postedBy: { id: desk.id },
      });
      expect(heard).toContainEqual(["frontdesk", { type: "folio.changed", id: folio.id }]);

      const [entry] = await auditEntries("folio.reversed", desk.id);
      expect(entry).toMatchObject({ entityType: "folio", entityId: folio.id });
      expect(entry!.after).toMatchObject({
        lineId: charge.id,
        kind: "room_charge",
        amount: 90_000,
        reason: "Posted to the wrong room",
        movedTo: null,
      });

      const twice = await reverse(folio.id, charge.id, { reason: "Again" }, desk.cookie);
      expect(twice.status).toBe(409);
      expect((await errorOf(twice)).details).toEqual({ reason: "already_reversed" });
    });

    it("Move a charge to the right room: 104 shows it and its reversal, 201 shows it", async () => {
      const wrong = await stay(1);
      const right = await stay(1, "Sara Johnson");
      const charge = await barCharge(wrong.folio.id, "Sara's tab");

      const refused = await reverse(
        wrong.folio.id,
        charge.id,
        { reason: "Wrong room", moveTo: { roomId: right.room.id, surname: "Smith" } },
        desk.cookie,
      );
      expect(refused.status).toBe(422);
      expect((await errorOf(refused)).message).toBe("Some fields are not valid");

      const response = await reverse(
        wrong.folio.id,
        charge.id,
        { reason: "Wrong room", moveTo: { roomId: right.room.id, surname: "JOHNSON" } },
        desk.cookie,
      );
      expect(response.status).toBe(201);
      const from = await dataOf<FolioView>(response);
      expect(from.lines.map((line) => line.kind)).toEqual(["night", "room_charge", "reversal"]);
      expect(from.balance).toBe(350_000);

      const to = await viewFolio(right.booking.id, desk.cookie);
      expect(to.balance).toBe(440_000);
      expect(to.lines.at(-1)).toMatchObject({
        kind: "room_charge",
        amount: 90_000,
        paymentId: charge.paymentId,
        description: `Sara's tab · part 1 of 1 · from room ${wrong.room.number}`,
        postedBy: { id: desk.id },
      });

      const entries = await auditEntries("folio.reversed", desk.id);
      expect(entries.at(-1)!.after).toMatchObject({
        movedTo: { folioId: right.folio.id, room: right.room.number },
      });
    });

    it("a room with no checked-in guest cannot take a moved charge", async () => {
      const { folio } = await stay(1);
      const charge = await barCharge(folio.id, "Empty room tab");
      const empty = await db.room.create({
        data: { number: "999", floor: 9, roomTypeId: deluxe.id },
      });
      const response = await reverse(
        folio.id,
        charge.id,
        { reason: "Wrong room", moveTo: { roomId: empty.id, surname: "Anyone" } },
        desk.cookie,
      );
      expect(response.status).toBe(409);
      expect((await errorOf(response)).details).toEqual({ reason: "room_not_occupied" });
      expect(await db.folioLine.count({ where: { folioId: folio.id } })).toBe(2);
    });

    it("Reverse a payment: refused, because payments are never changed", async () => {
      const { folio } = await stay(1);
      const paid = await dataOf<FolioView>(await payFolio(folio.id, cash(100_000), desk.cookie));
      const line = paid.lines.find((candidate) => candidate.kind === "payment")!;
      const response = await reverse(folio.id, line.id, { reason: "Typed wrong" }, desk.cookie);
      expect(response.status).toBe(409);
      expect((await errorOf(response)).details).toEqual({ reason: "not_reversible" });
    });

    it("Reversal leaves the guest owed money: refused when the nights are paid", async () => {
      const { folio } = await stay(2);
      const paid = await dataOf<FolioView>(await payFolio(folio.id, cash(700_000), desk.cookie));
      expect(paid.balance).toBe(0);
      const night = paid.lines.find((candidate) => candidate.kind === "night")!;
      const response = await reverse(folio.id, night.id, { reason: "Late check-out" }, desk.cookie);
      expect(response.status).toBe(409);
      expect((await errorOf(response)).details).toEqual({ reason: "would_owe_guest", balance: 0 });
      expect(await db.folioLine.count({ where: { folioId: folio.id, kind: "reversal" } })).toBe(0);
    });

    it("a night of an unpaid folio can be reversed, once with a replayed key", async () => {
      const { folio } = await stay(2);
      const night = (await db.folioLine.findFirstOrThrow({ where: { folioId: folio.id } })).id;
      const key = crypto.randomUUID();
      const first = await reverse(folio.id, night, { reason: "Forgiven" }, desk.cookie, key);
      const again = await reverse(folio.id, night, { reason: "Forgiven" }, desk.cookie, key);
      expect(first.status).toBe(201);
      expect(again.status).toBe(201);
      expect(await db.folioLine.count({ where: { folioId: folio.id, kind: "reversal" } })).toBe(1);
      expect((await dataOf<FolioView>(again)).balance).toBe(350_000);
    });
  });
});
