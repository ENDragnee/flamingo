import type { DiningTableView, TableCallView } from "@waldo/contracts";
import { expect } from "vitest";
import { POST } from "@/app/api/[[...route]]/route";
import { db } from "@/server/db";
import { get, ORIGIN, post } from "./helpers";
import { addSection, addTable, data, put } from "./venue-helpers";

/** Guest calls (FEATURE-0307) requests and test factories. */

/**
 * A guest's call from a table's QR page: signed out, from `ip`. Each test
 * gives its own address, so the per-IP budget of one test never refuses
 * another's.
 */
export const guestCall = (qrCode: string, ip: string, idempotencyKey?: string) =>
  POST(
    new Request(`${ORIGIN}/api/public/tables/${encodeURIComponent(qrCode)}/call`, {
      method: "POST",
      headers: {
        "x-forwarded-for": ip,
        ...(idempotencyKey !== undefined && { "idempotency-key": idempotencyKey }),
      },
    }),
  );

export const openCalls = async (cookie: string) =>
  data<TableCallView[]>(await get("/api/v1/calls", cookie));

export const attend = (callId: string, cookie: string, idempotencyKey?: string) =>
  POST(
    new Request(`${ORIGIN}/api/v1/calls/${callId}/attend`, {
      method: "POST",
      headers: {
        origin: ORIGIN,
        cookie,
        ...(idempotencyKey !== undefined && { "idempotency-key": idempotencyKey }),
      },
    }),
  );

/** A new table in a new section, with its QR code and, when given, its waiter. */
export async function tableWithQr(
  label: string,
  adminCookie: string,
  waiterId: string | null = null,
): Promise<DiningTableView & { qrCode: string }> {
  const section = await addSection(`Section of ${label}`, adminCookie);
  let table = await addTable(section.id, label, adminCookie);
  if (waiterId !== null) {
    const response = await put(
      `/api/v1/venue/tables/${table.id}/waiter`,
      { waiterId, version: table.version },
      adminCookie,
    );
    expect(response.status).toBe(200);
    table = await data<DiningTableView>(response);
  }
  const { qrCode } = await db.diningTable.findUniqueOrThrow({
    where: { id: table.id },
    select: { qrCode: true },
  });
  return { ...table, qrCode };
}

/** The open call of a table, from the database. */
export const openCallOf = (tableId: string) =>
  db.tableCall.findFirstOrThrow({ where: { tableId, status: "open" }, select: { id: true } });

export { post };
