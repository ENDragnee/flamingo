import type { BillPaymentView, RecordPayment } from "@waldo/contracts";
import { expect } from "vitest";
import { db } from "@/server/db";
import { approve, call, dataOf, sendRound } from "./service-helpers";

/** Bill payment (EPIC-04) requests and test factories. */

export interface Cookies {
  owner: string;
  cashier: string;
  bar: string;
  kitchen: string;
}

/**
 * Sends `lines` on the bill, has the cashier approve them, each station
 * mark its ticket ready and the owner mark it served, all through the API:
 * the round ends `served`. Returns its id.
 */
export async function serveRound(
  billId: string,
  lines: [serveId: string, quantity: number][],
  cookies: Cookies,
): Promise<string> {
  const roundId = await sendRound(billId, lines, cookies.owner);
  await approve(roundId, cookies.cashier);
  const tickets = await db.ticket.findMany({ where: { roundId } });
  for (const ticket of tickets) {
    const station = ticket.station === "bar" ? cookies.bar : cookies.kitchen;
    expect((await call("POST", `/api/v1/tickets/${ticket.id}/ready`, station)).status).toBe(200);
    expect((await call("POST", `/api/v1/tickets/${ticket.id}/served`, cookies.owner)).status).toBe(
      200,
    );
  }
  return roundId;
}

export const paymentOf = (billId: string, cookie: string) =>
  call("GET", `/api/v1/bills/${billId}/payment`, cookie);

/** The bill's payment view, which must be allowed. */
export async function viewOf(billId: string, cookie: string): Promise<BillPaymentView> {
  const response = await paymentOf(billId, cookie);
  expect(response.status).toBe(200);
  return dataOf<BillPaymentView>(response);
}

export const pay = (partId: string, input: RecordPayment, cookie: string, key?: string) =>
  call("POST", `/api/v1/bill-parts/${partId}/payments`, cookie, input, key);

/** Pays the part in cash, which must be allowed. */
export async function payCash(partId: string, cookie: string): Promise<BillPaymentView> {
  const response = await pay(partId, { entry: "counter", method: "cash" }, cookie);
  expect(response.status).toBe(201);
  return dataOf<BillPaymentView>(response);
}
