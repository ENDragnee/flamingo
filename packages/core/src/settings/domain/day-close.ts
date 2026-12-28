import type { DayMethodTotalView } from "@waldo/contracts";

/** One method's takings, in the order the methods are declared. */
export const METHOD_ORDER = ["cash", "card", "telebirr", "cbe_birr", "mpesa", "room"] as const;

/** Rounds whose lines count on a bill (EPIC-03/D8). */
export const COUNTED_ROUNDS = ["approved", "served"] as const;

/** A payment as the day's takings count it. */
export interface CountedPayment {
  method: DayMethodTotalView["method"];
  amount: number;
  tip: number;
}

/**
 * The day's takings by method (EPIC-04/D7), in `METHOD_ORDER`. A method
 * appears once it took money.
 */
export function totalsByMethod(payments: readonly CountedPayment[]): DayMethodTotalView[] {
  const totals = new Map<string, DayMethodTotalView>();
  for (const payment of payments) {
    const total = totals.get(payment.method) ?? {
      method: payment.method,
      amount: 0,
      tips: 0,
      count: 0,
    };
    total.amount += payment.amount;
    total.tips += payment.tip;
    total.count += 1;
    totals.set(payment.method, total);
  }
  return METHOD_ORDER.flatMap((method) => totals.get(method) ?? []);
}

/** Stored totals put in `METHOD_ORDER`. */
export function inMethodOrder<T extends { method: string }>(totals: readonly T[]): T[] {
  return METHOD_ORDER.flatMap((method) => totals.find((total) => total.method === method) ?? []);
}

/** Expected cash (ARCH-009 §6): the float plus the day's cash payments and their tips. */
export function expectedCashOf(
  openingFloat: number,
  totals: readonly DayMethodTotalView[],
): number {
  const cash = totals.find((total) => total.method === "cash");
  return openingFloat + (cash ? cash.amount + cash.tips : 0);
}

/**
 * An open bill's total for the close screen: the counted lines less the
 * applied adjustments' amounts as last worked out, never below zero.
 */
export function openBillTotal(
  lines: readonly { unitPrice: number; quantity: number }[],
  adjustments: readonly { amount: number }[],
): number {
  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);
  const off = adjustments.reduce((sum, adjustment) => sum + adjustment.amount, 0);
  return Math.max(0, subtotal - off);
}
