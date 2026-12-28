import type { RoomStatus, StayView } from "@waldo/contracts";
import { expect } from "vitest";
import { db } from "@/server/db";
import { call, dataOf } from "./service-helpers";

/**
 * Inn stays (FEATURE-0604) test factories. Room types, rooms and bookings are
 * written straight to the database: their use cases are other lanes'
 * (FEATURE-0602, FEATURE-0603). The venue is in Africa/Addis_Ababa (UTC+3),
 * with the default 11:00 check-out time.
 */

/** The instant of a local date and time at the venue (UTC+3). */
export const at = (date: string, time: string) => new Date(`${date}T${time}:00+03:00`);

let rooms = 0;

export async function addRoomType(name: string, nightlyRate: number) {
  return db.roomType.create({ data: { name, maxGuests: 3, nightlyRate } });
}

/** A live room with a fresh number, `ready` unless told otherwise. */
export async function addRoom(roomTypeId: string, status: RoomStatus = "ready") {
  rooms += 1;
  return db.room.create({
    data: {
      number: `${100 + rooms}`,
      floor: 1,
      roomTypeId,
      status,
      ...(status === "out_of_order" && { outOfOrderNote: "Broken" }),
    },
  });
}

/** A booked stay for `[checkInDate, checkOutDate)`, by type or for a room. */
export async function addBooking(
  createdById: string,
  stay: {
    roomTypeId: string;
    roomId?: string;
    checkInDate: string;
    checkOutDate: string;
    fullName?: string;
  },
) {
  const fullName = stay.fullName ?? "Selam Haile";
  const guest = await db.guest.create({
    data: { fullName, surname: fullName.split(" ").at(-1)!, phone: "+251911000000" },
  });
  return db.booking.create({
    data: {
      guestId: guest.id,
      roomTypeId: stay.roomTypeId,
      roomId: stay.roomId ?? null,
      guests: 1,
      checkInDate: new Date(`${stay.checkInDate}T00:00:00Z`),
      checkOutDate: new Date(`${stay.checkOutDate}T00:00:00Z`),
      createdById,
    },
  });
}

export const checkInBody = (roomId: string, version = 0) => ({
  roomId,
  idDocumentType: "passport",
  idNumber: "EP1234567",
  version,
});

/** Checks a booking in through the API and answers the stay. */
export async function checkInOk(bookingId: string, roomId: string, cookie: string) {
  const response = await call(
    "POST",
    `/api/v1/inn/bookings/${bookingId}/check-in`,
    cookie,
    checkInBody(roomId),
  );
  expect(response.status).toBe(200);
  return dataOf<StayView>(response);
}

/** The folio's nights: date and amount, oldest first. */
export async function nightsOf(folioId: string) {
  const lines = await db.folioLine.findMany({
    where: { folioId, kind: "night" },
    orderBy: { nightDate: "asc" },
    select: { nightDate: true, amount: true, postedById: true },
  });
  return lines.map((line) => ({
    night: line.nightDate!.toISOString().slice(0, 10),
    amount: line.amount,
    postedById: line.postedById,
  }));
}

/** Reverses every night on the folio, so its balance is zero (FEATURE-0605 owns payments). */
export async function settle(folioId: string, postedById: string) {
  const lines = await db.folioLine.findMany({ where: { folioId, kind: "night" } });
  for (const line of lines) {
    await db.folioLine.create({
      data: {
        folioId,
        kind: "reversal",
        description: `Reversed: ${line.description}`,
        amount: -line.amount,
        reversesId: line.id,
        reason: "Test settlement",
        postedById,
      },
    });
  }
}

export const roomStatus = async (id: string) =>
  (await db.room.findUniqueOrThrow({ where: { id } })).status;

export const bookingOf = (id: string) => db.booking.findUniqueOrThrow({ where: { id } });
