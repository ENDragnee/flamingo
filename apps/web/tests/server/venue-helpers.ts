import type { DiningTableView, SectionView } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { expect } from "vitest";
import { DELETE, PUT } from "@/app/api/[[...route]]/route";
import { db } from "@/server/db";
import { ORIGIN, post } from "./helpers";

/** Venue (FEATURE-0206, 0207) requests and test factories. */

export const put = (path: string, body: unknown, cookie: string) =>
  PUT(
    new Request(`${ORIGIN}${path}`, {
      method: "PUT",
      headers: { "content-type": "application/json", origin: ORIGIN, cookie },
      body: JSON.stringify(body),
    }),
  );

export const del = (path: string, cookie: string) =>
  DELETE(
    new Request(`${ORIGIN}${path}`, { method: "DELETE", headers: { origin: ORIGIN, cookie } }),
  );

export async function data<T>(response: Response): Promise<T> {
  return ((await response.json()) as { data: T }).data;
}

export async function errorOf(response: Response) {
  return (
    (await response.json()) as {
      error: { code: string; message: string; details?: Record<string, unknown> };
    }
  ).error;
}

/** Adds a section through the API. */
export async function addSection(name: string, cookie: string): Promise<SectionView> {
  const response = await post("/api/v1/venue/sections", { name }, cookie);
  expect(response.status).toBe(201);
  return data<SectionView>(response);
}

/** Adds a table through the API. */
export async function addTable(
  sectionId: string,
  label: string,
  cookie: string,
  seats = 4,
): Promise<DiningTableView> {
  const response = await post("/api/v1/venue/tables", { label, sectionId, seats }, cookie);
  expect(response.status).toBe(201);
  return data<DiningTableView>(response);
}

/**
 * An open bill on a table, written straight to the database: epic 3 owns
 * opening bills, so this stands in for it.
 */
export async function openBillOn(tableId: string, ownerId: string) {
  // Only one business day may be open (`business_day_one_open`).
  const day =
    (await db.businessDay.findFirst({ where: { status: "open" } })) ??
    (await db.businessDay.create({
      data: {
        id: newId(),
        businessDate: new Date("2026-12-26"),
        openingFloat: 0,
        openedById: ownerId,
      },
    }));
  return db.bill.create({
    data: { id: newId(), kind: "table", tableId, ownerId, businessDayId: day.id },
  });
}

/**
 * A reservation on a table, written straight to the database: epic 5 owns
 * booking, so this stands in for it. A seated or completed one gets a bill
 * on the table (open, or closed when completed) and its seating fields; an
 * ended one its `endedAt`, as `lounge_reservations` requires (EPIC-05/D15).
 */
export async function reserve(
  tableId: string,
  createdById: string,
  {
    startsAt,
    endsAt,
    status = "booked" as const,
  }: {
    startsAt: Date;
    endsAt: Date;
    status?: "booked" | "seated" | "completed" | "cancelled" | "no_show";
  },
) {
  const now = new Date();
  let seating = {};
  if (status === "seated" || status === "completed") {
    const bill = await openBillOn(tableId, createdById);
    if (status === "completed") {
      await db.bill.update({ where: { id: bill.id }, data: { status: "closed", closedAt: now } });
    }
    seating = { billId: bill.id, seatedAt: startsAt, seatedById: createdById };
  }
  const ended = status === "completed" || status === "cancelled" || status === "no_show";
  return db.reservation.create({
    data: {
      id: newId(),
      guestName: "Hana",
      phone: "+251911000000",
      partySize: 2,
      startsAt,
      endsAt,
      tableId,
      status,
      createdById,
      ...seating,
      ...(ended && { endedAt: now }),
    },
  });
}

export const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);
