import type { BillPaymentView, ChargeView, PaymentReviewEntry } from "@waldo/contracts";
import { settleCharge } from "@waldo/core/billing";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { gatewayContext } from "@/server/context";
import { db } from "@/server/db";
import { payments, simulatedPayments } from "@/server/payments";
import { signedInStaff } from "./helpers";
import { payCash, serveRound, viewOf, type Cookies } from "./billing-helpers";
import {
  cancelCharge,
  chargeOf,
  enterCode,
  PHONE,
  pollCharge,
  refOf,
  signed,
  signedWebhook,
  startCharge,
  sweep,
  webhook,
} from "./charges-helpers";
import { call, dataOf, errorOf, listen, menuItem, openBill, openDay } from "./service-helpers";
import { addSection, addTable } from "./venue-helpers";

/**
 * Gateway charges in the app (FEATURE-0410, tasks 10.3 to 10.7;
 * payment-gateway spec; EPIC-04/D8, D9, D14) through the mounted `/api`
 * route against a real database, with the simulated provider: a phone's last
 * digit picks how the guest answers, four seconds after the start. Each
 * test moves the app's clock, which the simulated provider reads too.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "gw-boss@example.et");
const cashier = await signedInStaff("cashier", "gw-cashier@example.et");
const waiter = await signedInStaff("waiter", "gw-waiter@example.et");
const other = await signedInStaff("waiter", "gw-other@example.et");
const bartender = await signedInStaff("bartender", "gw-bar@example.et");
const kitchen = await signedInStaff("kitchen", "gw-kitchen@example.et");

let now = new Date("2026-12-26T09:00:00+03:00");
const at = (ms: number) => new Date(now.getTime() + ms);
/** Moves the app's clock on by `seconds`. */
const later = (seconds: number) => {
  now = at(seconds * 1_000);
};
beforeEach(() => {
  // Each test starts ten minutes after the last one's clock.
  later(600);
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  simulatedPayments.setUnavailable(false);
});

vi.spyOn(clock, "now").mockImplementation(() => now);
await openDay(cashier.cookie, 0);
const kitfo = await menuItem(admin.cookie, "Kitfo", "kitchen", 110_000);
const beer = await menuItem(admin.cookie, "St. George", "bar", 12_000);
const lounge = await addSection("Garden", admin.cookie);
vi.restoreAllMocks();

const cookies: Cookies = {
  owner: waiter.cookie,
  cashier: cashier.cookie,
  bar: bartender.cookie,
  kitchen: kitchen.cookie,
};

/** A table bill of the waiter's with one 1,100 ETB Kitfo served, and its whole part. */
async function servedPart(label: string) {
  const table = await addTable(lounge.id, label, admin.cookie);
  const bill = await openBill(table.id, waiter.cookie);
  await serveRound(bill.id, [[kitfo.serveId, 1]], cookies);
  const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
  return { bill, part: part! };
}

async function started(
  partId: string,
  phone: string,
  method: "telebirr" | "cbe_birr" = "telebirr",
) {
  const response = await startCharge(partId, { method, phone }, waiter.cookie);
  expect(response.status).toBe(201);
  return chargeOf(response);
}

async function polled(id: string, cookie = waiter.cookie): Promise<ChargeView> {
  const response = await pollCharge(id, cookie);
  expect(response.status).toBe(200);
  return chargeOf(response);
}

const partOf = async (billId: string, partId: string) =>
  (await viewOf(billId, cashier.cookie)).parts.find((part) => part.id === partId)!;
const paymentsOn = (partId: string) =>
  db.payment.findMany({ where: { billPartId: partId }, orderBy: { at: "asc" } });

describe("Start a Telebirr charge", () => {
  it("a 1,100 ETB charge request is sent and the screen shows 'Waiting for guest to approve'", async () => {
    const { bill, part } = await servedPart("G1");
    const { heard, stop } = listen(["cashier", `user:${waiter.id}`]);
    const charge = await started(part.id, PHONE.pays);
    stop();

    expect(charge).toMatchObject({
      billPartId: part.id,
      method: "telebirr",
      provider: "simulated",
      amount: 110_000,
      tip: 0,
      phoneMasked: "09•••••566",
      status: "pending",
      failure: null,
      action: { kind: "ussd_push" },
      providerRef: null,
      settledAt: null,
    });
    expect(new Date(charge.expiresAt).getTime() - new Date(charge.createdAt).getTime()).toBe(
      90_000,
    );
    expect((await partOf(bill.id, part.id)).pendingCharge).toMatchObject({
      id: charge.id,
      amount: 110_000,
    });
    // The full number went to the provider and is not kept.
    const row = await db.gatewayCharge.findUniqueOrThrow({ where: { id: charge.id } });
    expect(JSON.stringify(row)).not.toContain("911234566");
    expect(row.providerRef).toMatch(/^SIM-/);
    expect(row.txRef.length).toBeLessThanOrEqual(20);
    // D14: a bare signal for the cashier, the charge on the requester's own topic.
    expect(heard).toContainEqual(["cashier", { type: "charge.changed", id: charge.id }]);
    expect(heard).toContainEqual([
      `user:${waiter.id}`,
      {
        type: "charge.changed",
        id: charge.id,
        charge: expect.objectContaining({ status: "pending" }),
      },
    ]);
  });

  it("a tip is part of the charge", async () => {
    const { part } = await servedPart("G2");
    const response = await startCharge(
      part.id,
      { method: "telebirr", phone: PHONE.pays, tip: 10_000 },
      waiter.cookie,
    );
    expect(await chargeOf(response)).toMatchObject({ amount: 120_000, tip: 10_000 });
  });

  it("only the bill's owner or the cashier may charge", async () => {
    const { part } = await servedPart("G3");
    const response = await startCharge(
      part.id,
      { method: "telebirr", phone: PHONE.pays },
      other.cookie,
    );
    expect(response.status).toBe(403);
    expect((await errorOf(response)).details).toMatchObject({ reason: "not_owner" });
    const byCashier = await startCharge(
      part.id,
      { method: "telebirr", phone: PHONE.pays },
      cashier.cookie,
    );
    expect(byCashier.status).toBe(201);
  });

  it("a method whose provider is switched off is unavailable, so staff use the manual fallback", async () => {
    const { part } = await servedPart("G4");
    await db.paymentMethodProvider.create({ data: { method: "telebirr", provider: "chapa" } });
    try {
      const response = await startCharge(
        part.id,
        { method: "telebirr", phone: PHONE.pays },
        waiter.cookie,
      );
      expect(response.status).toBe(503);
      expect((await errorOf(response)).details).toMatchObject({ reason: "provider_unavailable" });
      expect(await db.gatewayCharge.count({ where: { billPartId: part.id } })).toBe(0);
    } finally {
      await db.paymentMethodProvider.delete({ where: { method: "telebirr" } });
    }
  });

  it("the gateway is down: the charge fails with the reason and the part takes another charge", async () => {
    const { bill, part } = await servedPart("G5");
    const charge = await started(part.id, PHONE.gatewayDown);
    expect(charge).toMatchObject({
      status: "failed",
      failure: "provider_unavailable",
      action: null,
    });
    expect(await partOf(bill.id, part.id)).toMatchObject({ status: "due", pendingCharge: null });
    expect((await started(part.id, PHONE.pays)).status).toBe("pending");
  });

  it("a part that is not unlocked or not open takes no charge", async () => {
    const table = await addTable(lounge.id, "G6", admin.cookie);
    const bill = await openBill(table.id, waiter.cookie);
    await serveRound(bill.id, [[beer.serveId, 1]], cookies);
    const [part] = (await viewOf(bill.id, waiter.cookie)).parts;
    await payCash(part!.id, waiter.cookie);
    const response = await startCharge(
      part!.id,
      { method: "telebirr", phone: PHONE.pays },
      waiter.cookie,
    );
    expect(response.status).toBe(409);
  });
});

describe("Guest declines", () => {
  it("staff see 'Declined by guest' and the bill part is still due", async () => {
    const { bill, part } = await servedPart("D1");
    const charge = await started(part.id, PHONE.declines);
    later(5);
    expect(await polled(charge.id)).toMatchObject({
      status: "declined",
      failure: "declined_by_guest",
      action: null,
    });
    expect(await partOf(bill.id, part.id)).toMatchObject({ status: "due", pendingCharge: null });
    expect(await paymentsOn(part.id)).toEqual([]);
    // Retry, or another method.
    await payCash(part.id, waiter.cookie);
  });

  it("each reason is named: wrong PIN, no answer in time", async () => {
    const { part } = await servedPart("D2");
    const wrongPin = await started(part.id, PHONE.wrongPin);
    later(5);
    expect(await polled(wrongPin.id)).toMatchObject({ status: "failed", failure: "wrong_pin" });

    const noAnswer = await started(part.id, PHONE.noAnswer);
    later(91);
    expect(await polled(noAnswer.id)).toMatchObject({ status: "expired", failure: "timed_out" });
  });
});

describe("Double tap", () => {
  it("pressing 'Charge' twice sends one charge request", async () => {
    const { part } = await servedPart("T1");
    const input = { method: "telebirr", phone: PHONE.pays } as const;
    const answers = await Promise.all([
      startCharge(part.id, input, waiter.cookie),
      startCharge(part.id, input, waiter.cookie),
    ]);
    expect(answers.map((answer) => answer.status).sort()).toEqual([201, 409]);
    const refused = answers.find((answer) => answer.status === 409)!;
    expect((await errorOf(refused)).details).toMatchObject({ reason: "charge_pending" });
    expect(await db.gatewayCharge.count({ where: { billPartId: part.id } })).toBe(1);
  });

  it("the same Idempotency-Key gives back the first answer", async () => {
    const { part } = await servedPart("T2");
    const input = { method: "telebirr", phone: PHONE.pays } as const;
    const first = await startCharge(part.id, input, waiter.cookie, `charge-${part.id}`);
    const again = await startCharge(part.id, input, waiter.cookie, `charge-${part.id}`);
    expect([first.status, again.status]).toEqual([201, 201]);
    expect(again.headers.get("Idempotent-Replayed")).toBe("true");
    expect(await db.gatewayCharge.count({ where: { billPartId: part.id } })).toBe(1);
  });

  it("a waiting charge blocks a typed payment until it is cancelled", async () => {
    const { bill, part } = await servedPart("T3");
    const charge = await started(part.id, PHONE.noAnswer);
    const cash = await call("POST", `/api/v1/bill-parts/${part.id}/payments`, waiter.cookie, {
      entry: "counter",
      method: "cash",
    });
    expect(cash.status).toBe(409);
    expect((await errorOf(cash)).details).toMatchObject({ reason: "charge_pending" });

    const cancelled = await cancelCharge(charge.id, waiter.cookie);
    expect(await chargeOf(cancelled)).toMatchObject({ status: "cancelled", action: null });
    expect((await cancelCharge(charge.id, waiter.cookie)).status).toBe(409);
    expect(await db.gatewayCharge.findUnique({ where: { id: charge.id } })).toMatchObject({
      cancelledById: waiter.id,
    });
    await payCash(part.id, waiter.cookie);
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");
  });
});

describe("Guest shows a success screen", () => {
  it("until the provider confirms, the part stays unpaid and still waits", async () => {
    const { bill, part } = await servedPart("S1");
    const charge = await started(part.id, PHONE.pays);
    later(2);
    expect(await polled(charge.id)).toMatchObject({
      status: "pending",
      action: { kind: "ussd_push" },
    });

    // A webhook body that says "succeeded", signed, while the provider says pending.
    const ref = await refOf(charge.id);
    const forged = signed({ id: "forged-1", ...ref, status: "succeeded" });
    expect((await webhook("simulated", forged.body, forged.headers)).status).toBe(200);
    expect(await polled(charge.id)).toMatchObject({ status: "pending" });
    expect(await partOf(bill.id, part.id)).toMatchObject({ status: "due" });
    expect(await paymentsOn(part.id)).toEqual([]);

    // The provider confirms.
    later(3);
    const paid = await polled(charge.id);
    expect(paid).toMatchObject({ status: "succeeded", providerRef: ref.providerReference });
    expect(await partOf(bill.id, part.id)).toMatchObject({ status: "paid" });
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");
  });

  it("polling asks the provider at most once every 3 s", async () => {
    const { part } = await servedPart("S2");
    const charge = await started(part.id, PHONE.noAnswer);
    const verify = vi.spyOn(payments.registry.get("simulated")!, "verify");
    await polled(charge.id);
    later(1);
    await polled(charge.id);
    expect(verify).toHaveBeenCalledTimes(1);
    later(3);
    await polled(charge.id);
    expect(verify).toHaveBeenCalledTimes(2);
  });
});

describe("Look up a payment", () => {
  it("a paid bill shows the provider's reference next to the CBE Birr payment", async () => {
    const { bill, part } = await servedPart("R1");
    const charge = await started(part.id, PHONE.pays, "cbe_birr");
    expect(charge.action).toEqual({ kind: "otp", length: 6 });

    const wrong = await enterCode(charge.id, "000000", waiter.cookie);
    expect(wrong.status).toBe(422);
    expect((await errorOf(wrong)).details).toMatchObject({ fields: [{ field: "code" }] });

    const right = await enterCode(charge.id, "123456", waiter.cookie);
    expect(right.status).toBe(200);
    const paid = await chargeOf(right);
    expect(paid.status).toBe("succeeded");

    const view: BillPaymentView = await viewOf(bill.id, cashier.cookie);
    expect(view.bill.status).toBe("paid");
    expect(view.parts[0]!.payments).toEqual([
      expect.objectContaining({
        method: "cbe_birr",
        entry: "gateway",
        amount: 110_000,
        reference: paid.providerRef,
        isOverpayment: false,
        takenBy: expect.objectContaining({ id: waiter.id }),
      }),
    ]);
    expect(paid.providerRef).toMatch(/^SIM-/);
  });

  it("a code on a charge that takes none is refused", async () => {
    const { part } = await servedPart("R2");
    const charge = await started(part.id, PHONE.noAnswer);
    const response = await enterCode(charge.id, "123456", waiter.cookie);
    expect(response.status).toBe(409);
    expect((await errorOf(response)).details).toMatchObject({ reason: "no_otp" });
  });
});

describe("settleCharge", () => {
  it("settling one charge twice, or twice at once, records one payment", async () => {
    const { part } = await servedPart("X1");
    const charge = await started(part.id, PHONE.pays);
    later(5);
    const result = await payments.registry.get("simulated")!.verify(await refOf(charge.id));
    const outcomes = await Promise.all([
      settleCharge(gatewayContext(), charge.id, result),
      settleCharge(gatewayContext(), charge.id, result),
    ]);
    expect(outcomes.map((o) => o.outcome).sort()).toEqual(["already_settled", "settled"]);
    expect((await settleCharge(gatewayContext(), charge.id, result)).outcome).toBe(
      "already_settled",
    );
    expect(await paymentsOn(part.id)).toHaveLength(1);
  });

  it("refuses a success for another amount", async () => {
    const { part } = await servedPart("X2");
    const charge = await started(part.id, PHONE.pays);
    later(5);
    const result = await payments.registry.get("simulated")!.verify(await refOf(charge.id));
    if (result.status !== "succeeded") throw new Error("expected a success");
    expect(
      await settleCharge(gatewayContext(), charge.id, { ...result, amountMinor: 11_000 }),
    ).toEqual({ outcome: "refused", reason: "amount_mismatch" });
    expect(await paymentsOn(part.id)).toEqual([]);
  });
});

describe("Webhooks", () => {
  it("a bad signature is refused and nothing is stored", async () => {
    const { part } = await servedPart("W1");
    const charge = await started(part.id, PHONE.pays);
    const before = await db.gatewayEvent.count();
    const body = JSON.stringify({ id: "evt-x", ...(await refOf(charge.id)), status: "succeeded" });
    const unsigned = await webhook("simulated", body);
    expect(unsigned.status).toBe(401);
    const wrong = await webhook("simulated", body, { "x-simulated-signature": "ab".repeat(32) });
    expect(wrong.status).toBe(401);
    expect(await db.gatewayEvent.count()).toBe(before);
    expect((await webhook("stripe", body)).status).toBe(404);
  });

  it("a signed webhook settles once verified, and a replayed event changes nothing", async () => {
    const { bill, part } = await servedPart("W2");
    const charge = await started(part.id, PHONE.pays);
    later(5);
    const first = await signedWebhook(charge.id);
    expect(first.status).toBe(200);
    expect(await dataOf(first)).toEqual({ status: "stored", settlement: "settled" });
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");

    const replay = await signedWebhook(charge.id);
    expect(replay.status).toBe(200);
    expect(await dataOf(replay)).toEqual({ status: "duplicate", settlement: null });
    expect(await db.gatewayEvent.count({ where: { chargeId: charge.id } })).toBe(1);
    expect(await db.gatewayEvent.findFirst({ where: { chargeId: charge.id } })).toMatchObject({
      provider: "simulated",
      processedAt: expect.any(Date),
    });
    expect(await paymentsOn(part.id)).toHaveLength(1);
  });

  it("stores the event with the phone redacted, and acknowledges one about no charge of ours", async () => {
    const event = signed({
      id: "evt-unknown",
      reference: "FLNOSUCHCHARGE",
      providerReference: "SIM-999999",
      status: "succeeded",
      customer: { customerPhone: "0911234566" },
    });
    const response = await webhook("simulated", event.body, event.headers);
    expect(response.status).toBe(200);
    const stored = await db.gatewayEvent.findUniqueOrThrow({
      where: { provider_eventKey: { provider: "simulated", eventKey: "evt-unknown" } },
    });
    expect(stored).toMatchObject({ chargeId: null, error: "no_such_charge" });
    expect(JSON.stringify(stored.payload)).not.toContain("911234566");
    expect(stored.payload).toMatchObject({ customer: { customerPhone: "[redacted]" } });
  });

  it("an event the provider cannot be asked about yet stays for the sweep", async () => {
    const { part } = await servedPart("W3");
    const charge = await started(part.id, PHONE.pays);
    later(5);
    const raw = signed({ id: "evt-later", ...(await refOf(charge.id)), status: "succeeded" });
    simulatedPayments.setUnavailable(true);
    expect((await webhook("simulated", raw.body, raw.headers)).status).toBe(200);
    simulatedPayments.setUnavailable(false);
    expect(await db.gatewayEvent.findFirst({ where: { chargeId: charge.id } })).toMatchObject({
      processedAt: null,
    });
    expect(await paymentsOn(part.id)).toEqual([]);

    later(21);
    await sweep();
    expect(await paymentsOn(part.id)).toHaveLength(1);
    expect(await db.gatewayEvent.findFirst({ where: { chargeId: charge.id } })).toMatchObject({
      processedAt: expect.any(Date),
    });
  });
});

describe("charges-sweep", () => {
  it("verifies a charge with no news for 20 s", async () => {
    const { part } = await servedPart("C1");
    const waiting = await started(part.id, PHONE.noAnswer);
    const { part: second } = await servedPart("C2");
    const paying = await started(second.id, PHONE.pays);
    later(25);
    const report = await sweep();
    expect(report).toMatchObject({ ran: true });
    expect(await db.gatewayCharge.findUnique({ where: { id: waiting.id } })).toMatchObject({
      status: "pending",
      lastCheckedAt: now,
    });
    expect(await db.gatewayCharge.findUnique({ where: { id: paying.id } })).toMatchObject({
      status: "succeeded",
    });
    expect(await paymentsOn(second.id)).toHaveLength(1);
  });

  it("expires a charge past expiresAt", async () => {
    const { part } = await servedPart("C3");
    const charge = await started(part.id, PHONE.noAnswer);
    later(91);
    await sweep();
    expect(await db.gatewayCharge.findUnique({ where: { id: charge.id } })).toMatchObject({
      status: "expired",
      failureReason: "timed_out",
    });
  });

  it("finds a late success on a cancelled charge, which pays the part still due", async () => {
    const { bill, part } = await servedPart("C4");
    const charge = await started(part.id, PHONE.pays);
    // The provider cannot close it (as YagoutPay never can), so the guest can still pay.
    simulatedPayments.setUnavailable(true);
    expect((await chargeOf(await cancelCharge(charge.id, waiter.cookie))).status).toBe("cancelled");
    simulatedPayments.setUnavailable(false);

    later(25);
    await sweep();
    expect(await db.gatewayCharge.findUnique({ where: { id: charge.id } })).toMatchObject({
      status: "succeeded",
    });
    const [payment, ...more] = await paymentsOn(part.id);
    expect(more).toEqual([]);
    expect(payment).toMatchObject({ entry: "gateway", isOverpayment: false, chargeId: charge.id });
    expect((await viewOf(bill.id, waiter.cookie)).bill.status).toBe("paid");
  });

  it("a late success that pays the part ends the retry still waiting on it", async () => {
    const { part } = await servedPart("C5");
    const first = await started(part.id, PHONE.pays);
    simulatedPayments.setUnavailable(true);
    await cancelCharge(first.id, waiter.cookie);
    simulatedPayments.setUnavailable(false);
    const retry = await started(part.id, PHONE.noAnswer);

    later(25);
    await sweep();
    expect(await db.gatewayCharge.findUnique({ where: { id: first.id } })).toMatchObject({
      status: "succeeded",
    });
    expect(await db.gatewayCharge.findUnique({ where: { id: retry.id } })).toMatchObject({
      status: "cancelled",
    });
    expect(await paymentsOn(part.id)).toHaveLength(1);
  });

  it("does nothing while another run holds its lock", async () => {
    const report = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('flamingo:cron:charges-sweep'))`;
      return sweep();
    });
    expect(report).toEqual({ ran: false });
  });
});

describe("Paid twice", () => {
  it("cancelled, paid in cash, then Telebirr confirms: both are recorded and the cashier is alerted", async () => {
    const { bill, part } = await servedPart("P1");
    const charge = await started(part.id, PHONE.pays);
    simulatedPayments.setUnavailable(true);
    await cancelCharge(charge.id, waiter.cookie);
    simulatedPayments.setUnavailable(false);
    await payCash(part.id, waiter.cookie);

    later(25);
    const { heard, stop } = listen([`user:${cashier.id}`]);
    await sweep();
    stop();

    const recorded = await paymentsOn(part.id);
    expect(recorded.map(({ method, isOverpayment }) => [method, isOverpayment])).toEqual([
      ["cash", false],
      ["telebirr", true],
    ]);
    expect(await db.gatewayCharge.findUnique({ where: { id: charge.id } })).toMatchObject({
      status: "succeeded",
    });
    const alert = await db.notification.findFirst({
      where: { recipientId: cashier.id, kind: "overpayment", entityId: charge.id },
    });
    expect(alert).toMatchObject({ href: `/floor/bills/${bill.id}` });
    expect(alert!.title).toContain("paid twice");
    expect(heard.some(([, event]) => event.type === "notification.changed")).toBe(true);
    // An overpayment is not revenue: the bill shows the cash payment only.
    expect(await viewOf(bill.id, cashier.cookie)).toMatchObject({ paid: 110_000 });

    // Admin's review list carries it (D10).
    const review = await call("GET", "/api/v1/payments/review", admin.cookie);
    expect(await dataOf<PaymentReviewEntry[]>(review)).toContainEqual(
      expect.objectContaining({
        flag: "overpayment",
        bill: expect.objectContaining({ id: bill.id }),
      }),
    );
  });
});
