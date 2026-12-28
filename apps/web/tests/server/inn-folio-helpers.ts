import type { FolioPayment, FolioView, ReverseFolioLine } from "@waldo/contracts";
import { expect } from "vitest";
import { db } from "@/server/db";
import { call, dataOf } from "./service-helpers";

/**
 * The folio (FEATURE-0605) requests and fixtures. Check-in is another
 * feature's (FEATURE-0604), so a stay is written here as check-in leaves it:
 * a `checked_in` booking in an occupied room, an open folio, and its nights,
 * each posted by the night audit.
 */

let rooms = 0;

/** A room type, named once per file. */
export function roomType(name: string, nightlyRate: number) {
  return db.roomType.create({ data: { name, maxGuests: 2, nightlyRate } });
}

/** A checked-in stay with `nights` posted on its open folio. */
export async function checkedInStay(options: {
  typeId: string;
  typeName: string;
  rate: number;
  guest: string;
  deskId: string;
  nights: string[];
  checkOutDate: string;
}) {
  rooms += 1;
  const number = String(100 + rooms);
  const room = await db.room.create({
    data: { number, floor: 1, roomTypeId: options.typeId, status: "occupied" },
  });
  const guest = await db.guest.create({
    data: {
      fullName: options.guest,
      surname: options.guest.split(" ").at(-1)!,
      phone: "0911223344",
    },
  });
  const booking = await db.booking.create({
    data: {
      guestId: guest.id,
      roomTypeId: options.typeId,
      roomId: room.id,
      guests: 1,
      checkInDate: new Date(`${options.nights[0]}T00:00:00Z`),
      checkOutDate: new Date(`${options.checkOutDate}T00:00:00Z`),
      status: "checked_in",
      checkedInAt: new Date(),
      checkedInById: options.deskId,
      createdById: options.deskId,
    },
  });
  const folio = await db.folio.create({ data: { bookingId: booking.id } });
  for (const night of options.nights) {
    await db.folioLine.create({
      data: {
        folioId: folio.id,
        kind: "night",
        nightDate: new Date(`${night}T00:00:00Z`),
        description: `Night of ${night} · ${options.typeName}`,
        amount: options.rate,
        // Before anything a test posts, on the real or a fixed clock.
        postedAt: new Date(`${night}T00:00:00Z`),
      },
    });
  }
  return { room, guest, booking, folio };
}

/**
 * A bar bill charged to the room, as charge to room (FEATURE-0606) posts it:
 * a `room_charge` payment on the bill's part and its folio line.
 */
export async function roomChargeLine(options: {
  folioId: string;
  partId: string;
  amount: number;
  waiterId: string;
  businessDayId: string;
  description: string;
}) {
  const payment = await db.payment.create({
    data: {
      billPartId: options.partId,
      method: "room",
      entry: "room_charge",
      amount: options.amount,
      takenById: options.waiterId,
      businessDayId: options.businessDayId,
    },
  });
  return db.folioLine.create({
    data: {
      folioId: options.folioId,
      kind: "room_charge",
      paymentId: payment.id,
      amount: options.amount,
      description: options.description,
      postedById: options.waiterId,
      businessDayId: options.businessDayId,
    },
  });
}

/** Ends the stay as check-out leaves it: the booking checked out and the folio closed. */
export async function checkOut(bookingId: string, folioId: string, deskId: string) {
  const now = new Date();
  await db.booking.update({
    where: { id: bookingId },
    data: { status: "checked_out", checkedOutAt: now, checkedOutById: deskId },
  });
  await db.folio.update({ where: { id: folioId }, data: { status: "closed", closedAt: now } });
}

export const folioOf = (bookingId: string, cookie: string) =>
  call("GET", `/api/v1/inn/bookings/${bookingId}/folio`, cookie);

/** The booking's folio, which must be allowed. */
export async function viewFolio(bookingId: string, cookie: string): Promise<FolioView> {
  const response = await folioOf(bookingId, cookie);
  expect(response.status).toBe(200);
  return dataOf<FolioView>(response);
}

export const payFolio = (folioId: string, input: FolioPayment, cookie: string, key?: string) =>
  call("POST", `/api/v1/inn/folios/${folioId}/payments`, cookie, input, key);

export const reverse = (
  folioId: string,
  lineId: string,
  input: ReverseFolioLine,
  cookie: string,
  key?: string,
) => call("POST", `/api/v1/inn/folios/${folioId}/lines/${lineId}/reverse`, cookie, input, key);

export const startFolioCharge = (
  folioId: string,
  input: { method: "telebirr" | "cbe_birr" | "card"; phone?: string; amount: number },
  cookie: string,
  key?: string,
) => call("POST", `/api/v1/inn/folios/${folioId}/charges`, cookie, input, key);
