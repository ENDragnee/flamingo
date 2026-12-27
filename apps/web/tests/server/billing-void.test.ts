import type { BillPaymentView, TableBoard } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  sendRound,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Void a bill (FEATURE-0405, task 5.1; bill-payment spec; EPIC-04/D6)
 * through the mounted `/api` route, against a real database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "void-boss@example.et");
const cashier = await signedInStaff("cashier", "void-cashier@example.et");
const waiter = await signedInStaff("waiter", "void-waiter@example.et");
const bartender = await signedInStaff("bartender", "void-bar@example.et");
const kitchen = await signedInStaff("kitchen", "void-kitchen@example.et");
await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const patio = await addSection("Patio", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

const voidBill = (billId: string, reason: unknown, cookie = admin.cookie, key?: string) =>
  call("POST", `/api/v1/bills/${billId}/void`, cookie, { reason }, key);
const onBoard = async (tableId: string) =>
  (await dataOf<TableBoard>(await call("GET", "/api/v1/floor", waiter.cookie))).sections
    .flatMap((section) => section.tables)
    .find((t) => t.id === tableId)!;

describe("Void a bill", () => {
  it("Void after a partial payment: the void is refused", async () => {
    const table = await addTable(patio.id, "V1", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 2]], cookies);
    const split = await call("POST", `/api/v1/bills/${bill.id}/split`, waiter.cookie, {
      mode: "even",
      parts: 2,
    });
    const [first] = (await dataOf<BillPaymentView>(split)).parts;
    await payCash(first!.id, waiter.cookie);

    const refused = await voidBill(bill.id, "Walked out");
    expect(refused.status).toBe(409);
    expect((await errorOf(refused)).details).toEqual({ reason: "bill_has_payments" });
    expect((await db.bill.findUniqueOrThrow({ where: { id: bill.id } })).status).toBe("open");
  });

  it("frees the table, stops the work under way, and is audited as bill.voided", async () => {
    const table = await addTable(patio.id, "V2", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    const approved = await sendRound(bill.id, [[tibs.serveId, 1]], waiter.cookie);
    await approve(approved, cashier.cookie);
    const pending = await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 3,
    });
    expect(added.status).toBe(200);
    const [kitchenTicket] = await db.ticket.findMany({ where: { roundId: approved } });
    expect((await onBoard(table.id)).bill).not.toBeNull();

    const { heard, stop } = listen(["floor", "cashier", "kitchen"]);
    const response = await voidBill(bill.id, "Wrong table opened");
    stop();
    expect(response.status).toBe(200);
    expect((await dataOf<BillPaymentView>(response)).bill.status).toBe("voided");

    const row = await db.bill.findUniqueOrThrow({ where: { id: bill.id } });
    expect(row).toMatchObject({
      status: "voided",
      voidedById: admin.id,
      voidReason: "Wrong table opened",
    });
    expect(row.closedAt).not.toBeNull();
    expect(await db.round.count({ where: { billId: bill.id, status: "draft" } })).toBe(0);
    expect(await db.round.findUniqueOrThrow({ where: { id: pending } })).toMatchObject({
      status: "rejected",
      rejectReason: "other",
      rejectNote: "Bill voided",
    });
    expect((await db.ticket.findUniqueOrThrow({ where: { id: kitchenTicket!.id } })).status).toBe(
      "cancelled",
    );
    // The served ticket stays served.
    const served = await db.ticket.findMany({
      where: { round: { billId: bill.id }, status: "served" },
    });
    expect(served).toHaveLength(1);

    expect((await onBoard(table.id)).bill).toBeNull();

    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "round.changed", id: pending }],
        ["floor", { type: "round.changed", id: pending }],
        ["kitchen", { type: "ticket.changed", id: kitchenTicket!.id }],
        ["floor", { type: "ticket.changed", id: kitchenTicket!.id }],
      ]),
    );
    expect(heard).toHaveLength(6);

    const [entry] = await auditEntries("bill.voided", admin.id);
    expect(entry).toMatchObject({
      entityType: "bill",
      entityId: bill.id,
      before: { status: "open" },
      after: {
        status: "voided",
        reason: "Wrong table opened",
        roundsRejected: 1,
        ticketsCancelled: 1,
      },
    });

    const again = await voidBill(bill.id, "Twice");
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "closed" });
  });

  it("is admin's only, needs a reason, and waits for a charge to end", async () => {
    const table = await addTable(patio.id, "V3", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    expect((await voidBill(bill.id, "No", cashier.cookie)).status).toBe(403);
    expect((await voidBill(bill.id, "No", waiter.cookie)).status).toBe(403);
    expect((await voidBill(bill.id, " ")).status).toBe(422);
    expect((await voidBill(bill.id, undefined)).status).toBe(422);
    expect((await voidBill(newId(), "Gone")).status).toBe(404);

    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    const charge = await db.gatewayCharge.create({
      data: {
        provider: "simulated",
        method: "telebirr",
        billPartId: part!.id,
        amount: 12_000,
        phoneMasked: "09•••••123",
        txRef: `test-${newId()}`,
        requestedById: waiter.id,
        expiresAt: new Date(Date.now() + 3_600_000),
      },
    });
    const waiting = await voidBill(bill.id, "Left");
    expect(waiting.status).toBe(409);
    expect((await errorOf(waiting)).details).toEqual({ reason: "charge_pending" });

    await db.gatewayCharge.update({
      where: { id: charge.id },
      data: { status: "cancelled", cancelledById: waiter.id },
    });
    const first = await voidBill(bill.id, "Left", admin.cookie, `void-${bill.id}`);
    const again = await voidBill(bill.id, "Left", admin.cookie, `void-${bill.id}`);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    // The part a failed charge points at is kept, as replaced.
    expect((await db.billPart.findUniqueOrThrow({ where: { id: part!.id } })).status).toBe(
      "replaced",
    );
  });
});
