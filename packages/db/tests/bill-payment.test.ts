import { newId } from "@waldo/shared";
import { testDatabaseUrl } from "@waldo/testing/db";
import { afterAll, describe, expect, it } from "vitest";
import { createDb, type Prisma } from "../src";

/**
 * The bill payment rules the database holds (FEATURE-0401, tasks 1.1 and
 * 1.2; EPIC-04/D13): from `init`, one payment target, the reference rules,
 * one pending charge per part and the note on a cash difference; from
 * `bill_payment`, everything the design adds; from `card_charges`, card
 * through a provider (FEATURE-0411, task 11.1; DEC-0043). Each rule refuses
 * a bad row and accepts a good one.
 */
const db = createDb({ url: testDatabaseUrl(), poolMax: 4 });
afterAll(() => db.$disconnect());

const user = (role = "waiter") => {
  const id = newId();
  return db.user.create({ data: { id, name: role, email: `${id}@example.et`, role } });
};
const cashier = await user("cashier");
const waiter = await user();
const admin = await user("admin");

/** A closed day as day close leaves it (`business_day_closed_shape`). */
const closedDay = () =>
  db.businessDay.create({
    data: {
      businessDate: new Date("2026-12-25"),
      openingFloat: 200000,
      openedById: cashier.id,
      status: "closed",
      closedAt: new Date(),
      closedById: cashier.id,
      expectedCash: 200000,
      countedCash: 200000,
      cashDifference: 0,
    },
  });
// The one open day (`business_day_one_open`) every bill below belongs to.
const today = await db.businessDay.create({
  data: { businessDate: new Date("2026-12-26"), openingFloat: 200000, openedById: cashier.id },
});

const bill = () =>
  db.bill.create({
    data: { kind: "tab", tabName: "Abebe", ownerId: waiter.id, businessDayId: today.id },
  });
/** A bill with one served line of `quantity` × 280 ETB. */
const servedLine = async (quantity = 1) => {
  const { id: billId } = await bill();
  const category = await db.menuCategory.create({ data: { name: `C ${newId()}`, sortOrder: 0 } });
  const item = await db.menuItem.create({
    data: { name: `Tiramisu ${newId()}`, categoryId: category.id, station: "kitchen" },
  });
  const serve = await db.menuServe.create({
    data: { itemId: item.id, name: "Regular", price: 28000, sortOrder: 0 },
  });
  const round = await db.round.create({
    data: { billId, seq: 1, status: "served", createdById: waiter.id },
  });
  const line = await db.roundItem.create({
    data: {
      roundId: round.id,
      menuItemId: item.id,
      serveId: serve.id,
      itemName: item.name,
      serveName: "Regular",
      station: "kitchen",
      unitPrice: 28000,
      quantity,
    },
  });
  return { billId, line };
};
const part = (billId: string, index = 1, data: Partial<Prisma.BillPartUncheckedCreateInput> = {}) =>
  db.billPart.create({ data: { billId, index, mode: "whole", amountDue: 28000, ...data } });

const payment = (data: Partial<Prisma.PaymentUncheckedCreateInput> & { billPartId: string }) =>
  db.payment.create({
    data: {
      method: "cash",
      entry: "counter",
      amount: 28000,
      takenById: waiter.id,
      businessDayId: today.id,
      ...data,
    },
  });
const charge = (billPartId: string, data: Partial<Prisma.GatewayChargeUncheckedCreateInput> = {}) =>
  db.gatewayCharge.create({
    data: {
      provider: "simulated",
      method: "telebirr",
      billPartId,
      amount: 28000,
      phoneMasked: "09•••••123",
      txRef: `FL-${newId()}`,
      requestedById: waiter.id,
      expiresAt: new Date(Date.now() + 90_000),
      ...data,
    },
  });

describe("charges", () => {
  it("allow one pending charge per part (gateway_charge_one_pending_part, init)", async () => {
    const { id } = await part((await bill()).id);
    const first = await charge(id);
    await expect(charge(id)).rejects.toMatchObject({ code: "P2002" });
    await db.gatewayCharge.update({ where: { id: first.id }, data: { status: "declined" } });
    await expect(charge(id)).resolves.toMatchObject({ status: "pending" });
  });

  it("keep a tip below the amount (gateway_charge_amounts)", async () => {
    const { id } = await part((await bill()).id);
    await expect(charge(id, { amount: 0 })).rejects.toThrow(/gateway_charge_amounts/);
    await expect(charge(id, { tip: 28000 })).rejects.toThrow(/gateway_charge_amounts/);
    await expect(charge(id, { tip: -1 })).rejects.toThrow(/gateway_charge_amounts/);
    await expect(charge(id, { amount: 30000, tip: 2000 })).resolves.toMatchObject({ tip: 2000 });
  });

  it("expire after they start (gateway_charge_expiry)", async () => {
    const { id } = await part((await bill()).id);
    await expect(charge(id, { expiresAt: new Date(Date.now() - 1000) })).rejects.toThrow(
      /gateway_charge_expiry/,
    );
  });

  it("charge mobile money and card only (gateway_charge_method)", async () => {
    const { id } = await part((await bill()).id);
    for (const method of ["cash", "room"] as const) {
      await expect(charge(id, { method })).rejects.toThrow(/gateway_charge_method/);
    }
    await expect(charge(id, { method: "cbe_birr", provider: "yagoutpay" })).resolves.toMatchObject({
      provider: "yagoutpay",
    });
    const card = await part((await bill()).id);
    await expect(
      charge(card.id, { method: "card", provider: "yagoutpay", phoneMasked: null }),
    ).resolves.toMatchObject({ method: "card", phoneMasked: null });
  });

  it("have a phone exactly when they are not a card (gateway_charge_phone)", async () => {
    const { id } = await part((await bill()).id);
    await expect(charge(id, { phoneMasked: null })).rejects.toThrow(/gateway_charge_phone/);
    await expect(charge(id, { method: "card" })).rejects.toThrow(/gateway_charge_phone/);
  });

  it("keep a card form on a card only (gateway_charge_form_url)", async () => {
    const form = "https://pay.example.test/card/form";
    const mobile = await part((await bill()).id);
    await expect(charge(mobile.id, { formUrl: form })).rejects.toThrow(/gateway_charge_form_url/);
    const card = (await part((await bill()).id)).id;
    const asCard = { method: "card", phoneMasked: null } as const;
    for (const data of [{ formUrl: " " }, { formUrl: form, paymentCode: "4400123456" }]) {
      await expect(charge(card, { ...asCard, ...data })).rejects.toThrow(/gateway_charge_form_url/);
    }
    await expect(charge(card, { ...asCard, formUrl: form })).resolves.toMatchObject({
      formUrl: form,
    });
  });

  it("say when they succeeded (gateway_charge_settled)", async () => {
    const { id } = await charge((await part((await bill()).id)).id);
    await expect(
      db.gatewayCharge.update({ where: { id }, data: { status: "succeeded" } }),
    ).rejects.toThrow(/gateway_charge_settled/);
    await expect(
      db.gatewayCharge.update({
        where: { id },
        data: { status: "succeeded", settledAt: new Date(), providerRef: `CH-${newId()}` },
      }),
    ).resolves.toMatchObject({ status: "succeeded" });
  });

  it("keep the provider names of the packages", async () => {
    const { id } = await part((await bill()).id);
    await expect(charge(id, { provider: "chapa" })).resolves.toMatchObject({ provider: "chapa" });
    await expect(db.$executeRawUnsafe(`SELECT 'yagout'::"PaymentProvider"`)).rejects.toThrow(
      /invalid input value/,
    );
  });
});

describe("payments", () => {
  it("have exactly one target (payment_one_target, init)", async () => {
    const { id } = await part((await bill()).id);
    await expect(
      db.payment.create({
        data: {
          method: "cash",
          entry: "counter",
          amount: 100,
          takenById: waiter.id,
          businessDayId: today.id,
        },
      }),
    ).rejects.toThrow(/payment_one_target/);
    await expect(payment({ billPartId: id })).resolves.toMatchObject({ entry: "counter" });
  });

  it("need a POS approval reference for a card (payment_reference_rules)", async () => {
    const { id } = await part((await bill()).id);
    const card = { billPartId: id, method: "card", entry: "pos" } as const;
    await expect(payment(card)).rejects.toThrow(/payment_reference_rules/);
    await expect(payment({ ...card, reference: "  " })).rejects.toThrow(/payment_reference_rules/);
    await expect(payment({ ...card, reference: "APP-482913" })).resolves.toMatchObject({
      reference: "APP-482913",
    });
  });

  it("need a reference and a reason by hand (payment_reference_rules)", async () => {
    const { id } = await part((await bill()).id);
    const manual = { billPartId: id, method: "telebirr", entry: "manual" } as const;
    await expect(payment({ ...manual, reference: "TB-1" })).rejects.toThrow(
      /payment_reference_rules/,
    );
    await expect(payment({ ...manual, reference: "TB-1", manualReason: "" })).rejects.toThrow(
      /payment_reference_rules/,
    );
    await expect(
      payment({ ...manual, reference: "TB-1", manualReason: "Provider down" }),
    ).resolves.toMatchObject({ entry: "manual" });
  });

  it("match their entry and method (payment_entry_method)", async () => {
    const { billId } = await servedLine();
    let index = 1;
    const on = async () => (await part(billId, index++)).id;
    const { id: chargeId } = await charge(await on());
    const refused = [
      { method: "card", entry: "counter" },
      { method: "cash", entry: "pos", reference: "A1" },
      { method: "telebirr", entry: "gateway", reference: "CH-1" },
      { method: "cash", entry: "manual", reference: "M1", manualReason: "Why" },
    ] as const;
    for (const data of refused) {
      await expect(payment({ billPartId: await on(), ...data })).rejects.toThrow(
        /payment_entry_method/,
      );
    }
    await expect(
      payment({
        billPartId: await on(),
        method: "telebirr",
        entry: "gateway",
        reference: "CH-1",
        chargeId,
      }),
    ).resolves.toMatchObject({ entry: "gateway" });
    // A card confirmed by a provider (FEATURE-0411).
    const card = await on();
    const { id: cardCharge } = await charge(card, { method: "card", phoneMasked: null });
    await expect(
      payment({
        billPartId: card,
        method: "card",
        entry: "gateway",
        reference: "cs_1",
        chargeId: cardCharge,
      }),
    ).resolves.toMatchObject({ method: "card", entry: "gateway" });
  });

  it("list manual entries, overpayments and cards typed with a reason for review (payment_needs_review)", async () => {
    const [index] = await db.$queryRaw<{ indexdef: string }[]>`
      SELECT indexdef FROM pg_indexes WHERE indexname = 'payment_needs_review'`;
    expect(index?.indexdef).toMatch(/entry = 'manual'/);
    expect(index?.indexdef).toMatch(/"isOverpayment"/);
    expect(index?.indexdef).toMatch(/entry = 'pos'.*"manualReason" IS NOT NULL/);
  });

  it("are one per part, overpayments aside (payment_one_per_part)", async () => {
    const { id } = await part((await bill()).id);
    await payment({ billPartId: id });
    await expect(payment({ billPartId: id })).rejects.toMatchObject({ code: "P2002" });
    const { id: chargeId } = await charge(id);
    const late = {
      billPartId: id,
      method: "telebirr",
      entry: "gateway",
      reference: "CH-2",
      chargeId,
      isOverpayment: true,
    } as const;
    await expect(payment(late)).resolves.toMatchObject({ isOverpayment: true });
  });

  it("are overpaid only through a provider (payment_overpayment_gateway)", async () => {
    const { id } = await part((await bill()).id);
    await expect(payment({ billPartId: id, isOverpayment: true })).rejects.toThrow(
      /payment_overpayment_gateway/,
    );
  });

  it("are never edited, only reviewed once (payment_immutable)", async () => {
    const { id: billPartId } = await part((await bill()).id);
    const { id } = await payment({
      billPartId,
      method: "card",
      entry: "manual",
      reference: "POS-9",
      manualReason: "Terminal offline",
    });
    await expect(db.payment.update({ where: { id }, data: { amount: 1 } })).rejects.toThrow(
      /payment_immutable/,
    );
    await expect(
      db.payment.update({ where: { id }, data: { reviewedAt: new Date() } }),
    ).rejects.toThrow(/payment_immutable/);
    await expect(
      db.payment.update({
        where: { id },
        data: { reviewedAt: new Date(), reviewedById: admin.id },
      }),
    ).resolves.toMatchObject({ reviewedById: admin.id });
    await expect(
      db.payment.update({ where: { id }, data: { reviewedAt: new Date() } }),
    ).rejects.toThrow(/payment_immutable/);
    await expect(db.payment.delete({ where: { id } })).rejects.toThrow(/payment_immutable/);
  });

  it("are taken only on the open day (payment_on_open_day)", async () => {
    const { id } = await part((await bill()).id);
    const { id: businessDayId } = await closedDay();
    await expect(payment({ billPartId: id, businessDayId })).rejects.toThrow(/payment_on_open_day/);
  });
});

describe("parts", () => {
  it("number 1 to 20 among live parts (bill_part_index_live, bill_part_shape)", async () => {
    const { id: billId } = await bill();
    const first = await part(billId, 1);
    await expect(part(billId, 1)).rejects.toMatchObject({ code: "P2002" });
    await expect(part(billId, 0)).rejects.toThrow(/bill_part_shape/);
    await expect(part(billId, 21)).rejects.toThrow(/bill_part_shape/);
    // A replaced part keeps its charges, and its index is free again.
    await charge(first.id, { status: "failed" });
    await db.billPart.update({ where: { id: first.id }, data: { status: "replaced" } });
    await expect(part(billId, 1, { mode: "even" })).resolves.toMatchObject({ index: 1 });
  });

  it("say when they were paid (bill_part_shape)", async () => {
    const { id } = await part((await bill()).id);
    await expect(db.billPart.update({ where: { id }, data: { status: "paid" } })).rejects.toThrow(
      /bill_part_shape/,
    );
    await expect(
      db.billPart.update({ where: { id }, data: { status: "paid", paidAt: new Date() } }),
    ).resolves.toMatchObject({ status: "paid" });
  });
});

describe("adjustments", () => {
  const adjust = (billId: string, data: Partial<Prisma.AdjustmentUncheckedCreateInput>) =>
    db.adjustment.create({
      data: {
        billId,
        kind: "discount_percent",
        value: 1000,
        amount: 0,
        reason: "Regular guest",
        status: "applied",
        requestedById: waiter.id,
        ...data,
      },
    });

  it("hold a value that fits their kind (adjustment_value)", async () => {
    const { billId, line } = await servedLine();
    for (const value of [0, 10001]) {
      await expect(adjust(billId, { value })).rejects.toThrow(/adjustment_value/);
    }
    await expect(adjust(billId, { kind: "discount_amount", value: 0 })).rejects.toThrow(
      /adjustment_value/,
    );
    await expect(adjust(billId, { kind: "comp", value: 0 })).rejects.toThrow(/adjustment_value/);
    await expect(
      adjust(billId, { kind: "comp", value: 0, roundItemId: line.id, amount: 28000 }),
    ).resolves.toMatchObject({ kind: "comp" });
  });

  it("need a reason (adjustment_reason) and never a negative amount (adjustment_amount, init)", async () => {
    const { id: billId } = await bill();
    await expect(adjust(billId, { reason: " " })).rejects.toThrow(/adjustment_reason/);
    await expect(adjust(billId, { amount: -1 })).rejects.toThrow(/adjustment_amount/);
  });

  it("are declined by someone (adjustment_decided)", async () => {
    const { id: billId } = await bill();
    await expect(adjust(billId, { status: "declined" })).rejects.toThrow(/adjustment_decided/);
    await expect(
      adjust(billId, { status: "declined", decidedById: admin.id, decidedAt: new Date() }),
    ).resolves.toMatchObject({ status: "declined" });
  });

  it("allow one live adjustment per line (adjustment_one_live_per_line)", async () => {
    const { billId, line } = await servedLine();
    const comp = { kind: "comp", value: 0, roundItemId: line.id } as const;
    const first = await adjust(billId, { ...comp, status: "pending_approval" });
    await expect(adjust(billId, comp)).rejects.toMatchObject({ code: "P2002" });
    await db.adjustment.update({ where: { id: first.id }, data: { status: "removed" } });
    await expect(adjust(billId, comp)).resolves.toMatchObject({ status: "applied" });
    // Bill-wide discounts may stack.
    await adjust(billId, {});
    await expect(adjust(billId, {})).resolves.toMatchObject({ roundItemId: null });
  });
});

describe("bills", () => {
  it("say when they closed (bill_closed_at) and who voided them (bill_voided_by)", async () => {
    const { id } = await bill();
    await expect(db.bill.update({ where: { id }, data: { status: "paid" } })).rejects.toThrow(
      /bill_closed_at/,
    );
    await expect(
      db.bill.update({
        where: { id },
        data: { status: "voided", closedAt: new Date(), voidReason: "Test order" },
      }),
    ).rejects.toThrow(/bill_voided_by/);
    await expect(
      db.bill.update({
        where: { id },
        data: { status: "voided", closedAt: new Date(), voidReason: "Test", voidedById: admin.id },
      }),
    ).resolves.toMatchObject({ status: "voided" });
  });
});

describe("business days", () => {
  it("close with a complete cash count (business_day_closed_shape)", async () => {
    const base = { businessDate: new Date("2026-12-24"), openingFloat: 0, openedById: cashier.id };
    await expect(db.businessDay.create({ data: { ...base, status: "closed" } })).rejects.toThrow(
      /business_day_closed_shape/,
    );
    const counted = {
      ...base,
      status: "closed",
      closedAt: new Date(),
      closedById: cashier.id,
      expectedCash: 1240000,
      countedCash: 1225000,
      closeNote: "Change given twice",
    } as const;
    await expect(
      db.businessDay.create({ data: { ...counted, cashDifference: 15000 } }),
    ).rejects.toThrow(/business_day_closed_shape/);
    await expect(
      db.businessDay.create({ data: { ...counted, cashDifference: -15000 } }),
    ).resolves.toMatchObject({ cashDifference: -15000 });
  });

  it("need a note when the cash differs (business_day_note_on_difference, init)", async () => {
    await expect(
      db.businessDay.create({
        data: {
          businessDate: new Date("2026-12-24"),
          openingFloat: 0,
          openedById: cashier.id,
          status: "closed",
          closedAt: new Date(),
          closedById: cashier.id,
          expectedCash: 1240000,
          countedCash: 1225000,
          cashDifference: -15000,
        },
      }),
    ).rejects.toThrow(/business_day_note_on_difference/);
  });

  it("never hold negative money (business_day_money)", async () => {
    await expect(
      db.businessDay.create({
        data: { businessDate: new Date("2026-12-24"), openingFloat: -1, openedById: cashier.id },
      }),
    ).rejects.toThrow(/business_day_money/);
  });

  it("stay closed, totals included (business_day_closed_final, day_method_total_frozen)", async () => {
    const { id } = await closedDay();
    await expect(
      db.businessDay.update({ where: { id }, data: { status: "open" } }),
    ).rejects.toThrow(/business_day_closed_final/);
    await expect(
      db.businessDay.update({ where: { id }, data: { closeNote: "Edited later" } }),
    ).rejects.toThrow(/business_day_closed_final/);
    await expect(
      db.dayMethodTotal.create({
        data: { businessDayId: id, method: "cash", amount: 100, tips: 0, count: 1 },
      }),
    ).rejects.toThrow(/day_method_total_frozen/);
  });

  it("take their totals while they close", async () => {
    await expect(
      db.dayMethodTotal.create({
        data: { businessDayId: today.id, method: "telebirr", amount: 69000, tips: 0, count: 1 },
      }),
    ).resolves.toMatchObject({ amount: 69000 });
  });
});

describe("settings", () => {
  it("never take a negative discount limit (venue_settings_discount_limit)", async () => {
    await expect(
      db.venueSettings.upsert({
        where: { id: 1 },
        create: { id: 1, discountLimit: -1 },
        update: { discountLimit: -1 },
      }),
    ).rejects.toThrow(/venue_settings_discount_limit/);
  });

  it("set a provider for gateway methods only (payment_method_provider_method)", async () => {
    await expect(
      db.paymentMethodProvider.create({ data: { method: "cash", provider: "chapa" } }),
    ).rejects.toThrow(/payment_method_provider_method/);
    await expect(
      db.paymentMethodProvider.create({ data: { method: "card", provider: "yagoutpay" } }),
    ).resolves.toMatchObject({ method: "card" });
    await expect(
      db.paymentMethodProvider.create({
        data: { method: "telebirr", provider: "chapa", updatedById: admin.id },
      }),
    ).resolves.toMatchObject({ provider: "chapa" });
    await expect(
      db.paymentMethodProvider.create({ data: { method: "telebirr", provider: "yagoutpay" } }),
    ).rejects.toMatchObject({ code: "P2002" });
  });
});
