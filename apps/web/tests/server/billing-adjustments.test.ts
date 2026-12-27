import type { ApplyAdjustment, BillPaymentView, NotificationView } from "@waldo/contracts";
import { userTopic } from "@waldo/contracts";
import { afterAll, describe, expect, it } from "vitest";
import { audit } from "@/server/audit";
import { db } from "@/server/db";
import { auditEntries, get, signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import { call, dataOf, errorOf, listen, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable, data } from "./venue-helpers";

/**
 * Discounts, comps and the approval limit (FEATURE-0404, tasks 4.1 to 4.4;
 * bill-payment spec; EPIC-04/D5) through the mounted `/api` route, against
 * a real database. The limit is the column default, 200 ETB.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "adj-boss@example.et");
const admin2 = await signedInStaff("admin", "adj-boss2@example.et");
const cashier = await signedInStaff("cashier", "adj-cashier@example.et");
const waiter = await signedInStaff("waiter", "adj-waiter@example.et");
const other = await signedInStaff("waiter", "adj-other@example.et");
const bartender = await signedInStaff("bartender", "adj-bar@example.et");
const kitchen = await signedInStaff("kitchen", "adj-kitchen@example.et");
await openDay(cashier.cookie);

const steak = await menuItem(admin.cookie, "Steak", "kitchen", 120_000);
const tiramisu = await menuItem(admin.cookie, "Tiramisu", "kitchen", 15_000);
const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const terrace = await addSection("Terrace", admin.cookie);
const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

async function servedBill(label: string, lines: [string, number][]) {
  const table = await addTable(terrace.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, lines, cookies);
  return bill;
}
const apply = (billId: string, input: ApplyAdjustment, cookie = waiter.cookie, key?: string) =>
  call("POST", `/api/v1/bills/${billId}/adjustments`, cookie, input, key);
async function applied(billId: string, input: ApplyAdjustment, cookie = waiter.cookie) {
  const response = await apply(billId, input, cookie);
  expect(response.status).toBe(201);
  return dataOf<BillPaymentView>(response);
}
const decide = (id: string, decision: "approve" | "decline", cookie = admin.cookie) =>
  call("POST", `/api/v1/adjustments/${id}/${decision}`, cookie);
const remove = (id: string, cookie = waiter.cookie) =>
  call("DELETE", `/api/v1/adjustments/${id}`, cookie);
const lineOf = async (billId: string, name: string) =>
  db.roundItem.findFirstOrThrow({ where: { round: { billId }, itemName: name } });
const inbox = async (cookie: string) =>
  data<NotificationView[]>(await get("/api/v1/notifications", cookie));

describe("Discounts", () => {
  it("Discount without reason: 10% off is not applied until a reason is entered", async () => {
    const bill = await servedBill("D1", [[steak.serveId, 1]]);
    for (const reason of [undefined, "   "]) {
      const response = await apply(bill.id, {
        kind: "discount_percent",
        percent: 1_000,
        reason,
      } as never);
      expect(response.status).toBe(422);
    }
    expect(await db.adjustment.count({ where: { billId: bill.id } })).toBe(0);

    const view = await applied(bill.id, {
      kind: "discount_percent",
      percent: 1_000,
      reason: "Regulars",
    });
    expect(view).toMatchObject({ subtotal: 120_000, discountTotal: 12_000, total: 108_000 });
    expect(view.adjustments).toEqual([
      expect.objectContaining({
        kind: "discount_percent",
        value: 1_000,
        amount: 12_000,
        roundItemId: null,
        reason: "Regulars",
        status: "applied",
        requestedBy: { id: waiter.id, name: expect.any(String) },
      }),
    ]);
  });

  it("a discount larger than the bill makes it 0, not negative, and the bill closes with nothing to pay", async () => {
    const bill = await servedBill("D2", [[beer.serveId, 2]]);
    const view = await applied(
      bill.id,
      { kind: "discount_amount", amount: 50_000, reason: "Owner's guests" },
      admin.cookie,
    );
    expect(view).toMatchObject({ subtotal: 24_000, discountTotal: 24_000, total: 0 });
    expect(view.adjustments[0]).toMatchObject({ value: 50_000, amount: 24_000 });

    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    expect(part).toMatchObject({ amountDue: 0 });
    const paid = await payCash(part!.id, waiter.cookie);
    expect(paid.bill.status).toBe("paid");
    expect(await db.payment.count({ where: { billPartId: part!.id } })).toBe(0);
  });

  it("an item discount comes off its line only, and a line takes one live adjustment", async () => {
    const bill = await servedBill("D3", [
      [steak.serveId, 1],
      [beer.serveId, 1],
    ]);
    const line = await lineOf(bill.id, "St. George");
    const view = await applied(bill.id, {
      kind: "discount_percent",
      percent: 5_000,
      roundItemId: line.id,
      reason: "Happy hour",
    });
    expect(view).toMatchObject({ discountTotal: 6_000, total: 126_000 });
    const again = await apply(bill.id, { kind: "comp", roundItemId: line.id, reason: "Again" });
    expect(again.status).toBe(409);
    expect((await errorOf(again)).details).toEqual({ reason: "line_adjusted" });
  });

  it("is refused to another waiter, to kitchen staff, for a line of another bill, and after a paid part", async () => {
    const bill = await servedBill("D4", [[steak.serveId, 1]]);
    const input = { kind: "discount_amount", amount: 1_000, reason: "Sorry" } as const;
    const refused = await apply(bill.id, input, other.cookie);
    expect(refused.status).toBe(403);
    expect((await errorOf(refused)).details).toEqual({ reason: "not_owner" });
    expect((await apply(bill.id, input, kitchen.cookie)).status).toBe(403);

    const elsewhere = await servedBill("D5", [[beer.serveId, 1]]);
    const foreign = await lineOf(elsewhere.id, "St. George");
    const wrongLine = await apply(bill.id, { ...input, roundItemId: foreign.id });
    expect(wrongLine.status).toBe(422);

    const split = await call("POST", `/api/v1/bills/${bill.id}/split`, waiter.cookie, {
      mode: "even",
      parts: 2,
    });
    const [first] = (await dataOf<BillPaymentView>(split)).parts;
    await payCash(first!.id, waiter.cookie);
    const late = await apply(bill.id, input, cashier.cookie);
    expect(late.status).toBe(409);
    expect((await errorOf(late)).details).toEqual({ reason: "bill_paying" });
  });

  it("drops the bill's parts, to be made again at the new total", async () => {
    const bill = await servedBill("D6", [[steak.serveId, 1]]);
    const before = await viewOf(bill.id, waiter.cookie);
    expect(before.parts[0]).toMatchObject({ amountDue: 120_000 });
    const view = await applied(bill.id, {
      kind: "discount_amount",
      amount: 10_000,
      reason: "Wait",
    });
    expect(view.parts).toEqual([]);
    expect((await viewOf(bill.id, waiter.cookie)).parts).toEqual([
      expect.objectContaining({ amountDue: 110_000 }),
    ]);
  });
});

describe("Comps", () => {
  it("Comp a dessert: the Tiramisu shows 0 ETB with the reason 'Birthday'", async () => {
    const bill = await servedBill("C1", [
      [steak.serveId, 1],
      [tiramisu.serveId, 1],
    ]);
    const line = await lineOf(bill.id, "Tiramisu");
    const view = await applied(bill.id, {
      kind: "comp",
      roundItemId: line.id,
      reason: "Birthday",
    });
    expect(view.adjustments).toEqual([
      expect.objectContaining({
        kind: "comp",
        value: 0,
        amount: 15_000,
        roundItemId: line.id,
        reason: "Birthday",
        status: "applied",
      }),
    ]);
    // The line's 150 ETB is taken off in full: it shows 0 ETB.
    expect(view).toMatchObject({ subtotal: 135_000, discountTotal: 15_000, total: 120_000 });
  });
});

describe("The approval limit", () => {
  it("Over the limit: a cashier's 300 ETB discount waits for admin and the total is unchanged until admin approves", async () => {
    const bill = await servedBill("A1", [[steak.serveId, 1]]);
    const { heard, stop } = listen(["floor", "cashier", userTopic(admin.id)]);
    const view = await applied(
      bill.id,
      { kind: "discount_amount", amount: 30_000, reason: "Complaint" },
      cashier.cookie,
    );
    stop();
    const [adjustment] = view.adjustments;
    expect(adjustment).toMatchObject({ status: "pending_approval", amount: 0 });
    expect(view).toMatchObject({ lock: "adjustment_pending", total: 120_000, discountTotal: 0 });

    const [notice] = (await inbox(admin.cookie)).filter(
      (n) => n.kind === "discount_needs_approval",
    );
    expect(notice).toMatchObject({
      title: "A1: 300.00 ETB discount waits for approval",
      href: `/floor/bills/${bill.id}`,
    });
    expect((await inbox(admin2.cookie)).some((n) => n.kind === "discount_needs_approval")).toBe(
      true,
    );
    expect(heard).toEqual(
      expect.arrayContaining([
        ["floor", { type: "bill.changed", id: bill.id }],
        ["cashier", { type: "bill.changed", id: bill.id }],
        [userTopic(admin.id), expect.objectContaining({ type: "notification.changed" })],
      ]),
    );

    // Payment is locked meanwhile, and nobody but admin decides.
    expect((await decide(adjustment!.id, "approve", cashier.cookie)).status).toBe(403);
    const approved = await decide(adjustment!.id, "approve");
    expect(approved.status).toBe(200);
    const after = await dataOf<BillPaymentView>(approved);
    expect(after.adjustments[0]).toMatchObject({
      status: "applied",
      amount: 30_000,
      decidedBy: { id: admin.id },
    });
    expect(after).toMatchObject({ lock: null, total: 90_000 });
    // Dismissed for every admin.
    for (const cookie of [admin.cookie, admin2.cookie]) {
      expect((await inbox(cookie)).some((n) => n.kind === "discount_needs_approval")).toBe(false);
    }
  });

  it("two discounts under the limit whose sum is over it: the second waits", async () => {
    const bill = await servedBill("A2", [[steak.serveId, 1]]);
    const input = { kind: "discount_amount", amount: 15_000, reason: "Slow service" } as const;
    expect((await applied(bill.id, input)).adjustments[0]!.status).toBe("applied");
    const second = await applied(bill.id, input);
    expect(second.adjustments.map((a) => a.status)).toEqual(["applied", "pending_approval"]);
    expect(second).toMatchObject({ total: 105_000, lock: "adjustment_pending" });
  });

  it("admin's own adjustment applies at once, whatever the limit", async () => {
    const bill = await servedBill("A3", [[steak.serveId, 1]]);
    const view = await applied(
      bill.id,
      { kind: "discount_percent", percent: 5_000, reason: "Staff meal" },
      admin.cookie,
    );
    expect(view.adjustments[0]).toMatchObject({ status: "applied", amount: 60_000 });
  });

  it("two admins deciding at once give one decision", async () => {
    const bill = await servedBill("A4", [[steak.serveId, 1]]);
    const view = await applied(bill.id, {
      kind: "discount_amount",
      amount: 25_000,
      reason: "Birthday party",
    });
    const id = view.adjustments[0]!.id;
    const answers = await Promise.all([
      decide(id, "approve", admin.cookie),
      decide(id, "decline", admin2.cookie),
    ]);
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409]);
    const loser = answers.find((r) => r.status === 409)!;
    expect((await errorOf(loser)).code).toBe("record_changed");
    const row = await db.adjustment.findUniqueOrThrow({ where: { id } });
    expect(["applied", "declined"]).toContain(row.status);
    expect(row.decidedAt).not.toBeNull();
  });

  it("a declined adjustment leaves the total and unlocks payment", async () => {
    const bill = await servedBill("A5", [[steak.serveId, 1]]);
    const view = await applied(bill.id, { kind: "discount_amount", amount: 25_000, reason: "Ask" });
    const declined = await dataOf<BillPaymentView>(
      await decide(view.adjustments[0]!.id, "decline", admin2.cookie),
    );
    expect(declined).toMatchObject({ lock: null, total: 120_000, adjustments: [] });
    const row = await db.adjustment.findUniqueOrThrow({ where: { id: view.adjustments[0]!.id } });
    expect(row).toMatchObject({ status: "declined", decidedById: admin2.id });
  });
});

describe("Removing and the audit log", () => {
  it("audits a request, an approval and a removal", async () => {
    const bill = await servedBill("U1", [[steak.serveId, 1]]);
    const view = await applied(bill.id, {
      kind: "discount_amount",
      amount: 25_000,
      reason: "Cold food",
    });
    const id = view.adjustments[0]!.id;
    await decide(id, "approve");
    const removed = await remove(id);
    expect(removed.status).toBe(200);
    expect(await dataOf<BillPaymentView>(removed)).toMatchObject({
      total: 120_000,
      adjustments: [],
    });
    expect((await remove(id)).status).toBe(409);

    const requests = await auditEntries("adjustment.requested", waiter.id);
    expect(requests.find((entry) => entry.entityId === id)).toMatchObject({
      entityType: "adjustment",
      entityId: id,
      after: { billId: bill.id, amount: 25_000, reason: "Cold food", status: "pending_approval" },
    });
    const approvals = await auditEntries("adjustment.approved", admin.id);
    expect(approvals.find((entry) => entry.entityId === id)).toMatchObject({
      before: { status: "pending_approval" },
      after: { status: "applied", amount: 25_000, reason: "Cold food" },
    });
    const removals = await auditEntries("adjustment.removed", waiter.id);
    expect(removals.find((entry) => entry.entityId === id)).toMatchObject({
      entityId: id,
      before: { status: "applied", amount: 25_000 },
      after: { status: "removed", reason: "Cold food" },
    });
  });

  it("withdrawing a waiting request dismisses its notification", async () => {
    const bill = await servedBill("U2", [[steak.serveId, 1]]);
    const view = await applied(bill.id, {
      kind: "discount_amount",
      amount: 25_000,
      reason: "Oops",
    });
    const id = view.adjustments[0]!.id;
    expect((await remove(id, other.cookie)).status).toBe(403);
    const withdrawn = await dataOf<BillPaymentView>(await remove(id));
    expect(withdrawn).toMatchObject({ lock: null, adjustments: [] });
    const notes = await db.notification.findMany({
      where: { kind: "discount_needs_approval", entityId: id },
    });
    expect(notes.length).toBeGreaterThan(0);
    expect(notes.every((note) => note.dismissedAt !== null)).toBe(true);
  });

  it("a repeated apply with the same key records one adjustment", async () => {
    const bill = await servedBill("U3", [[steak.serveId, 1]]);
    const input = { kind: "discount_amount", amount: 1_000, reason: "Once" } as const;
    const first = await apply(bill.id, input, waiter.cookie, `adj-${bill.id}`);
    const again = await apply(bill.id, input, waiter.cookie, `adj-${bill.id}`);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await db.adjustment.count({ where: { billId: bill.id } })).toBe(1);
  });
});
