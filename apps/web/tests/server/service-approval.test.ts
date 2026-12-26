import type { ApprovalQueueEntry, RoundView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { newId } from "@waldo/shared";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, signedInStaff } from "./helpers";
import {
  approve,
  call,
  dataOf,
  errorOf,
  listen,
  menuItem,
  openBill,
  openDay,
  openTab,
  sendRound,
} from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Cashier approval (FEATURE-0304, tasks 4.1 to 4.4; cashier-approval spec;
 * EPIC-03/D5, D9) through the mounted `/api` route, against a real
 * database.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "approval-boss@example.et");
const cashier = await signedInStaff("cashier", "approval-cashier@example.et");
const cashier2 = await signedInStaff("cashier", "approval-cashier2@example.et");
const waiter = await signedInStaff("waiter", "approval-waiter@example.et");
const bartender = await signedInStaff("bartender", "approval-bar@example.et");
await openDay(cashier.cookie);

const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const tibs = await menuItem(admin.cookie, "Tibs", "kitchen", 45_000);
const lounge = await addSection("Lounge", admin.cookie);
const table = async (label: string) => addTable(lounge.id, label, admin.cookie);

const queue = async () =>
  dataOf<ApprovalQueueEntry[]>(await call("GET", "/api/v1/approvals", cashier.cookie));
const reject = (roundId: string, body: unknown, cookie = cashier.cookie, key?: string) =>
  call("POST", `/api/v1/rounds/${roundId}/reject`, cookie, body, key);
const ticketsOf = (roundId: string) =>
  db.ticket.findMany({
    where: { roundId },
    orderBy: { station: "asc" },
    include: { items: { select: { itemName: true, quantity: true } } },
  });

describe("Approval queue", () => {
  it("Two rounds waiting: both appear, the older one first", async () => {
    const t2 = await openBill((await table("T2")).id, waiter.cookie);
    const first = await sendRound(t2.id, [[beer.serveId, 2]], waiter.cookie);
    const yonas = await openTab("Yonas", bartender.cookie);
    const second = await sendRound(yonas.id, [[beer.serveId, 1]], bartender.cookie);

    const entries = await queue();
    expect(entries.map((entry) => [entry.round.id, entry.bill.label, entry.owner.id])).toEqual([
      [first, "T2", waiter.id],
      [second, "Yonas", bartender.id],
    ]);
    expect(entries[0]).toMatchObject({
      bill: { id: t2.id, number: t2.number },
      round: {
        status: "pending",
        subtotal: 24_000,
        items: [{ itemName: "St. George", quantity: 2 }],
      },
    });
  });

  it("is the cashier's only", async () => {
    expect((await call("GET", "/api/v1/approvals", waiter.cookie)).status).toBe(403);
    expect((await call("GET", "/api/v1/approvals", bartender.cookie)).status).toBe(403);
  });
});

describe("Approve a round", () => {
  it("Mixed round: two beers and one Tibs make a bar ticket with the beers and a kitchen ticket with the Tibs", async () => {
    const bill = await openBill((await table("M1")).id, waiter.cookie);
    const roundId = await sendRound(
      bill.id,
      [
        [beer.serveId, 2],
        [tibs.serveId, 1],
      ],
      waiter.cookie,
    );

    const { heard, stop } = listen(["cashier", "floor", "bar", "kitchen"]);
    const response = await approve(roundId, cashier.cookie);
    stop();
    const round = await dataOf<RoundView>(response);
    expect(round).toMatchObject({ status: "approved", decidedBy: { id: cashier.id } });
    expect(round.decidedAt).not.toBeNull();

    const [bar, kitchen] = await ticketsOf(roundId);
    expect(bar).toMatchObject({
      station: "bar",
      status: "queued",
      items: [{ itemName: "St. George", quantity: 2 }],
    });
    expect(kitchen).toMatchObject({
      station: "kitchen",
      items: [{ itemName: "Tibs", quantity: 1 }],
    });
    expect(round.items.map((line) => line.ticketId)).toEqual([bar!.id, kitchen!.id]);
    expect(await queue()).not.toContainEqual(
      expect.objectContaining({ round: expect.objectContaining({ id: roundId }) }),
    );

    expect(heard).toEqual(
      expect.arrayContaining([
        ["bar", { type: "ticket.changed", id: bar!.id }],
        ["kitchen", { type: "ticket.changed", id: kitchen!.id }],
        ["cashier", { type: "round.changed", id: roundId }],
        ["floor", { type: "round.changed", id: roundId }],
      ]),
    );
    expect(heard).toHaveLength(4);
  });

  it("Drinks only: only a bar ticket is created", async () => {
    const bill = await openBill((await table("M2")).id, waiter.cookie);
    const roundId = await sendRound(bill.id, [[beer.serveId, 3]], waiter.cookie);
    const { heard, stop } = listen(["kitchen"]);
    await approve(roundId, cashier.cookie);
    stop();
    expect((await ticketsOf(roundId)).map((ticket) => ticket.station)).toEqual(["bar"]);
    expect(heard).toEqual([]);
  });

  it("two cashiers approving at once give one set of tickets and one 'This round was already handled'", async () => {
    const bill = await openBill((await table("M3")).id, waiter.cookie);
    const roundId = await sendRound(
      bill.id,
      [
        [beer.serveId, 1],
        [tibs.serveId, 1],
      ],
      waiter.cookie,
    );
    const [a, b] = await Promise.all([
      call("POST", `/api/v1/rounds/${roundId}/approve`, cashier.cookie),
      call("POST", `/api/v1/rounds/${roundId}/approve`, cashier2.cookie),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    const loser = a.status === 409 ? a : b;
    expect(await errorOf(loser)).toMatchObject({
      code: "record_changed",
      message: "This round was already handled",
    });
    expect(await ticketsOf(roundId)).toHaveLength(2);
  });

  it("a repeated approve with the same Idempotency-Key replays the first answer", async () => {
    const bill = await openBill((await table("M4")).id, waiter.cookie);
    const roundId = await sendRound(bill.id, [[tibs.serveId, 1]], waiter.cookie);
    const path = `/api/v1/rounds/${roundId}/approve`;
    const first = await call("POST", path, cashier.cookie, undefined, `approve-${roundId}`);
    const again = await call("POST", path, cashier.cookie, undefined, `approve-${roundId}`);
    expect([first.status, again.status]).toEqual([200, 200]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await ticketsOf(roundId)).toHaveLength(1);
  });

  it("is refused to a waiter and for an unknown round", async () => {
    const bill = await openBill((await table("M5")).id, waiter.cookie);
    const roundId = await sendRound(bill.id, [[tibs.serveId, 1]], waiter.cookie);
    expect((await call("POST", `/api/v1/rounds/${roundId}/approve`, waiter.cookie)).status).toBe(
      403,
    );
    expect((await call("POST", `/api/v1/rounds/${newId()}/approve`, cashier.cookie)).status).toBe(
      404,
    );
  });
});

describe("Reject a round", () => {
  it("Reject with other: refused until a note is entered", async () => {
    const bill = await openBill((await table("J1")).id, waiter.cookie);
    const roundId = await sendRound(bill.id, [[tibs.serveId, 1]], waiter.cookie);

    const refused = await reject(roundId, { reason: "other" });
    expect(refused.status).toBe(422);
    expect(await errorOf(refused)).toMatchObject({
      details: { fields: [{ field: "note", messages: ["Say what is wrong"] }] },
    });
    expect((await db.round.findUniqueOrThrow({ where: { id: roundId } })).status).toBe("pending");

    const { heard, stop } = listen(["cashier", "floor", userTopic(waiter.id)]);
    const response = await reject(roundId, { reason: "other", note: "Guest left" });
    stop();
    expect(response.status).toBe(200);
    expect(await dataOf<RoundView>(response)).toMatchObject({
      status: "rejected",
      rejectReason: "other",
      rejectNote: "Guest left",
      decidedBy: { id: cashier.id },
    });
    expect(heard).toEqual(
      expect.arrayContaining([
        ["cashier", { type: "round.changed", id: roundId }],
        ["floor", { type: "round.changed", id: roundId }],
        [userTopic(waiter.id), { type: "round.changed", id: roundId }],
        [userTopic(waiter.id), expect.objectContaining({ type: "notification.changed" })],
      ]),
    );
    expect(heard).toHaveLength(4);

    const [entry] = await auditEntries("round.rejected", cashier.id);
    expect(entry).toMatchObject({
      entityType: "round",
      entityId: roundId,
      after: { status: "rejected", reason: "other", note: "Guest left" },
    });
    expect(
      await db.notification.findMany({
        where: { recipientId: waiter.id, kind: "round_rejected" },
        select: { title: true, body: true, href: true, entityId: true },
      }),
    ).toEqual([
      {
        title: "J1: round 1 was sent back",
        body: "Other: Guest left",
        href: `/floor/bills/${bill.id}`,
        entityId: roundId,
      },
    ]);
    expect(await ticketsOf(roundId)).toHaveLength(0);
  });

  it("rejects with each of the other reasons, and a second decision is already handled", async () => {
    const bill = await openBill((await table("J2")).id, waiter.cookie);
    for (const reason of ["item_unavailable", "wrong_table", "needs_clarification"]) {
      const roundId = await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
      const response = await reject(roundId, { reason });
      expect(response.status).toBe(200);
      expect((await dataOf<RoundView>(response)).rejectReason).toBe(reason);
      // The rejected round goes back to draft before the next one is added.
      expect((await call("POST", `/api/v1/rounds/${roundId}/edit`, waiter.cookie)).status).toBe(
        200,
      );
      await db.round.delete({ where: { id: roundId } });

      const again = await reject(roundId, { reason });
      expect(again.status).toBe(404);
    }
    const roundId = await sendRound(bill.id, [[beer.serveId, 1]], waiter.cookie);
    await approve(roundId, cashier.cookie);
    const late = await reject(roundId, { reason: "wrong_table" });
    expect(late.status).toBe(409);
    expect((await errorOf(late)).message).toBe("This round was already handled");
  });
});

describe("Rounds never skip the cashier", () => {
  it("Bartender's own tab: the round waits in the cashier queue like any other, with no ticket", async () => {
    const tab = await openTab("Sara", bartender.cookie);
    const roundId = await sendRound(tab.id, [[beer.serveId, 1]], bartender.cookie);
    expect((await queue()).map((entry) => entry.round.id)).toContain(roundId);
    expect(await ticketsOf(roundId)).toHaveLength(0);
    // A bartender holds no service.round.approve.
    expect((await call("POST", `/api/v1/rounds/${roundId}/approve`, bartender.cookie)).status).toBe(
      403,
    );
  });

  it("no route makes a ticket for a round that is not approved", async () => {
    const bill = await openBill((await table("N1")).id, waiter.cookie);
    const added = await call("POST", `/api/v1/bills/${bill.id}/draft/items`, waiter.cookie, {
      serveId: beer.serveId,
      quantity: 1,
    });
    const draft = (await dataOf<{ rounds: RoundView[] }>(added)).rounds[0]!;
    // A draft cannot be approved.
    expect((await call("POST", `/api/v1/rounds/${draft.id}/approve`, cashier.cookie)).status).toBe(
      409,
    );
    // A rejected round cannot be approved.
    await call("POST", `/api/v1/rounds/${draft.id}/send`, waiter.cookie);
    await reject(draft.id, { reason: "wrong_table" });
    expect((await call("POST", `/api/v1/rounds/${draft.id}/approve`, cashier.cookie)).status).toBe(
      409,
    );
    expect(await ticketsOf(draft.id)).toHaveLength(0);

    // The database refuses one too (`ticket_needs_approved_round`).
    await expect(
      db.ticket.create({
        data: {
          roundId: draft.id,
          businessDayId: (await db.bill.findUniqueOrThrow({ where: { id: bill.id } }))
            .businessDayId,
          station: "bar",
          number: 999,
        },
      }),
    ).rejects.toThrow(/ticket_needs_approved_round/);
  });
});
