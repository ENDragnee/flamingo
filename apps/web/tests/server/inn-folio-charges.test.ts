import type { ChargeView, FolioView, PaymentReviewEntry } from "@waldo/contracts";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { audit } from "@/server/audit";
import { clock } from "@/server/clock";
import { db } from "@/server/db";
import { simulatedPayments } from "@/server/payments";
import { signedInStaff } from "./helpers";
import {
  cancelCharge,
  chargeOf,
  enterCode,
  PHONE,
  pollCharge,
  signedWebhook,
  sweep,
} from "./charges-helpers";
import {
  checkedInStay,
  checkOut,
  payFolio,
  roomType,
  startFolioCharge,
  viewFolio,
} from "./inn-folio-helpers";
import { call, dataOf, errorOf, listen, openDay } from "./service-helpers";

/**
 * Gateway charges on a folio (FEATURE-0605, tasks 5.3 and 5.5; guest-folio
 * spec "Telebirr on the folio"; EPIC-06/D17, D23) through the mounted `/api`
 * route against a real database, with the simulated provider: a phone's
 * last digit picks how the guest answers, four seconds after the start.
 * Each test moves the app's clock, which the simulated provider reads too.
 */
afterAll(async () => {
  await audit.shutdown();
  await db.$disconnect();
});

const admin = await signedInStaff("admin", "fc-boss@example.et");
const desk = await signedInStaff("front_desk", "fc-desk@example.et");
const cashier = await signedInStaff("cashier", "fc-cashier@example.et");
const waiter = await signedInStaff("waiter", "fc-waiter@example.et");

let now = new Date("2026-12-26T09:00:00+03:00");
const later = (seconds: number) => {
  now = new Date(now.getTime() + seconds * 1_000);
};
beforeEach(() => {
  later(600);
  vi.spyOn(clock, "now").mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  simulatedPayments.setUnavailable(false);
});

vi.spyOn(clock, "now").mockImplementation(() => now);
await openDay(cashier.cookie, 0);
vi.restoreAllMocks();

const suite = await roomType("Suite", 350_000);
let guests = 0;
/** A one-night 3,500 ETB stay, for a guest named once per test. */
async function stay(name?: string) {
  guests += 1;
  return checkedInStay({
    typeId: suite.id,
    typeName: suite.name,
    rate: suite.nightlyRate,
    guest: name ?? `Guest${guests} Surname${guests}`,
    deskId: desk.id,
    nights: ["2026-12-25"],
    checkOutDate: "2026-12-27",
  });
}

async function started(folioId: string, amount = 350_000, phone: string = PHONE.pays) {
  const response = await startFolioCharge(
    folioId,
    { method: "telebirr", phone, amount },
    desk.cookie,
  );
  expect(response.status).toBe(201);
  return chargeOf(response);
}

async function polled(id: string): Promise<ChargeView> {
  const response = await pollCharge(id, desk.cookie);
  expect(response.status).toBe(200);
  return chargeOf(response);
}

const paymentsOn = (folioId: string) =>
  db.payment.findMany({ where: { folioId }, orderBy: { at: "asc" } });

describe("Telebirr on the folio", () => {
  it("a 3,500 ETB charge the provider confirms shows on the folio and the balance drops", async () => {
    const { booking, folio } = await stay();
    const { heard, stop } = listen(["frontdesk", "cashier", `user:${desk.id}`]);
    const charge = await started(folio.id);
    stop();
    expect(charge).toMatchObject({
      billPartId: null,
      folioId: folio.id,
      method: "telebirr",
      provider: "simulated",
      amount: 350_000,
      tip: 0,
      status: "pending",
    });
    expect(heard).toContainEqual(["frontdesk", { type: "charge.changed", id: charge.id }]);
    expect(heard).toContainEqual(["frontdesk", { type: "folio.changed", id: folio.id }]);
    expect(heard).toContainEqual([
      `user:${desk.id}`,
      expect.objectContaining({ type: "charge.changed", id: charge.id }),
    ]);
    // A folio charge is front desk's, not the cashier's.
    expect(heard.some(([topic]) => topic === "cashier")).toBe(false);

    const waiting = await viewFolio(booking.id, desk.cookie);
    expect(waiting.pendingCharge).toMatchObject({ id: charge.id, amount: 350_000 });

    later(5);
    expect(await polled(charge.id)).toMatchObject({ status: "succeeded", folioId: folio.id });
    const view = await viewFolio(booking.id, desk.cookie);
    expect(view.balance).toBe(0);
    expect(view.pendingCharge).toBeNull();
    expect(view.lines.at(-1)).toMatchObject({
      kind: "payment",
      amount: -350_000,
      description: "Telebirr",
      postedBy: { id: desk.id },
    });
    const [payment] = await paymentsOn(folio.id);
    expect(payment).toMatchObject({
      method: "telebirr",
      entry: "gateway",
      amount: 350_000,
      tip: 0,
      chargeId: charge.id,
      isOverpayment: false,
      takenById: desk.id,
    });
  });

  it("one charge waits at a time, and a typed payment waits for it too", async () => {
    const { folio } = await stay();
    await started(folio.id, 100_000, PHONE.noAnswer);
    const second = await startFolioCharge(
      folio.id,
      { method: "telebirr", phone: PHONE.pays, amount: 100_000 },
      desk.cookie,
    );
    expect(second.status).toBe(409);
    expect((await errorOf(second)).details).toEqual({ reason: "charge_pending" });
    const typed = await payFolio(
      folio.id,
      { entry: "counter", method: "cash", amount: 100_000 },
      desk.cookie,
    );
    expect(typed.status).toBe(409);
    expect((await errorOf(typed)).details).toEqual({ reason: "charge_pending" });
  });

  it("asks at most the balance due", async () => {
    const { folio } = await stay();
    const response = await startFolioCharge(
      folio.id,
      { method: "telebirr", phone: PHONE.pays, amount: 350_001 },
      desk.cookie,
    );
    expect(response.status).toBe(422);
    expect((await errorOf(response)).details).toMatchObject({ balance: 350_000 });
  });

  it("is front desk's: polling a folio charge needs inn.folio.manage", async () => {
    const { folio } = await stay();
    const charge = await started(folio.id, 100_000, PHONE.noAnswer);
    expect((await pollCharge(charge.id, waiter.cookie)).status).toBe(403);
    expect((await pollCharge(charge.id, cashier.cookie)).status).toBe(403);
    expect((await pollCharge(charge.id, admin.cookie)).status).toBe(200);
  });

  it("cancelled, it lets front desk take the payment another way", async () => {
    const { folio } = await stay();
    const charge = await started(folio.id, 100_000, PHONE.noAnswer);
    const response = await cancelCharge(charge.id, desk.cookie);
    expect(response.status).toBe(200);
    expect(await chargeOf(response)).toMatchObject({ status: "cancelled", folioId: folio.id });
    const typed = await payFolio(
      folio.id,
      { entry: "counter", method: "cash", amount: 100_000 },
      desk.cookie,
    );
    expect(typed.status).toBe(201);
    expect((await dataOf<FolioView>(typed)).balance).toBe(250_000);
  });

  it("the webhook and the sweep settle a folio charge as any charge", async () => {
    const hooked = await stay();
    const byHook = await started(hooked.folio.id, 200_000);
    later(5);
    expect((await signedWebhook(byHook.id)).status).toBe(200);
    expect(await paymentsOn(hooked.folio.id)).toHaveLength(1);

    const swept = await stay();
    const bySweep = await started(swept.folio.id, 150_000);
    later(25);
    await sweep();
    expect(await db.gatewayCharge.findUnique({ where: { id: bySweep.id } })).toMatchObject({
      status: "succeeded",
    });
    expect((await viewFolio(swept.booking.id, desk.cookie)).balance).toBe(200_000);
  });
});

describe("Check-out by CBE Birr", () => {
  it("a 7,000 ETB balance charged by CBE Birr becomes zero and the payment shows the provider reference", async () => {
    const { booking, folio } = await checkedInStay({
      typeId: suite.id,
      typeName: suite.name,
      rate: suite.nightlyRate,
      guest: "Hanna Girma",
      deskId: desk.id,
      nights: ["2026-12-24", "2026-12-25"],
      checkOutDate: "2026-12-26",
    });
    expect((await viewFolio(booking.id, desk.cookie)).balance).toBe(700_000);
    const response = await startFolioCharge(
      folio.id,
      { method: "cbe_birr", phone: PHONE.pays, amount: 700_000 },
      desk.cookie,
    );
    expect(response.status).toBe(201);
    const charge = await chargeOf(response);
    expect(charge).toMatchObject({ status: "pending", action: { kind: "otp", length: 6 } });

    // Until the provider confirms, the folio owes it all.
    expect((await viewFolio(booking.id, desk.cookie)).balance).toBe(700_000);
    const confirmed = await enterCode(charge.id, "123456", desk.cookie);
    expect(confirmed.status).toBe(200);
    const paid = await chargeOf(confirmed);
    expect(paid.status).toBe("succeeded");
    expect(paid.providerRef).toMatch(/^SIM-/);

    const view = await viewFolio(booking.id, desk.cookie);
    expect(view.balance).toBe(0);
    expect(view.lines.map(({ kind, reference }) => [kind, reference])).toEqual([
      ["night", null],
      ["night", null],
      ["payment", paid.providerRef],
    ]);
    expect(view.lines.at(-1)).toMatchObject({ amount: -700_000, description: "CBE Birr" });
  });

  it("a typed payment shows its own reference, and cash none", async () => {
    const { booking, folio } = await stay();
    const cash = { entry: "counter", method: "cash", amount: 100_000 } as const;
    const byHand = {
      entry: "manual",
      method: "cbe_birr",
      amount: 250_000,
      reference: "FT-88",
      reason: "Provider down",
    } as const;
    for (const input of [cash, byHand]) {
      expect((await payFolio(folio.id, input, desk.cookie)).status).toBe(201);
      later(1);
    }
    const { lines } = await viewFolio(booking.id, desk.cookie);
    expect(lines.slice(-2).map((line) => line.reference)).toEqual([null, "FT-88"]);
  });
});

describe("A confirmation after check-out", () => {
  it("records an overpayment with no line and notifies front desk", async () => {
    const { booking, folio, room } = await stay("Robel Girma");
    const charge = await started(folio.id);
    await checkOut(booking.id, folio.id, desk.id);

    later(5);
    expect(await polled(charge.id)).toMatchObject({ status: "succeeded" });
    const [payment] = await paymentsOn(folio.id);
    expect(payment).toMatchObject({ isOverpayment: true, amount: 350_000, chargeId: charge.id });
    expect(await db.folioLine.count({ where: { folioId: folio.id, kind: "payment" } })).toBe(0);
    expect((await viewFolio(booking.id, desk.cookie)).balance).toBe(350_000);

    const alert = await db.notification.findFirst({
      where: { recipientId: desk.id, kind: "overpayment", entityId: charge.id },
    });
    expect(alert).toMatchObject({
      title: `Room ${room.number} · Robel Girma: overpaid, 3,500.00 ETB by Telebirr`,
      href: `/bookings/${booking.id}`,
    });
    // Whoever only takes bill payments is not told.
    expect(
      await db.notification.count({ where: { recipientId: cashier.id, entityId: charge.id } }),
    ).toBe(0);

    const listed = await call("GET", "/api/v1/payments/review", admin.cookie);
    const entries = await dataOf<PaymentReviewEntry[]>(listed);
    expect(entries.find((entry) => entry.payment.id === payment!.id)).toMatchObject({
      flag: "overpayment",
      bill: null,
      folio: { id: folio.id, label: `Room ${room.number} · Robel Girma` },
    });
  });

  it("a confirmation for more than is left due is an overpayment too", async () => {
    const { booking, folio } = await stay();
    const charge = await started(folio.id, 300_000);
    // Paid another way meanwhile: the charge was cancelled at the desk, but the guest paid.
    await db.gatewayCharge.update({ where: { id: charge.id }, data: { status: "cancelled" } });
    expect(
      (await payFolio(folio.id, { entry: "counter", method: "cash", amount: 200_000 }, desk.cookie))
        .status,
    ).toBe(201);
    later(30);
    await sweep();
    const payments = await paymentsOn(folio.id);
    expect(payments.map((payment) => payment.isOverpayment)).toEqual([false, true]);
    expect((await viewFolio(booking.id, desk.cookie)).balance).toBe(150_000);
  });
});
