/**
 * What a bill owes (EPIC-04/D3, D5; ARCH-009 §6). Pure: money is integer
 * santim (DEC-0021).
 */

export interface TotalLine {
  id: string;
  unitPrice: number;
  quantity: number;
}

export interface TotalAdjustment {
  id: string;
  kind: "discount_percent" | "discount_amount" | "comp";
  /** Basis points for a percentage, santim for an amount, 0 for a comp. */
  value: number;
  /** The line it is on; `null` for the whole bill. */
  roundItemId: string | null;
}

export interface BillTotals {
  /** Σ unitPrice × quantity. */
  subtotal: number;
  /** Santim each adjustment takes off, by id. An adjustment on a line not counted takes 0. */
  amounts: ReadonlyMap<string, number>;
  /** Each line's amount less its item adjustments, by line id. */
  lineNet: ReadonlyMap<string, number>;
  /** Σ the item adjustments. */
  itemDiscount: number;
  /** Σ the bill adjustments. */
  billDiscount: number;
  discountTotal: number;
  total: number;
}

/** `amount × basisPoints / 10,000`, rounded half up to the santim. */
export function percentOf(amount: number, basisPoints: number): number {
  return Math.floor((amount * basisPoints + 5_000) / 10_000);
}

/**
 * The bill's totals with its applied adjustments, given in the order they
 * were asked for. Item adjustments come off their line first, each clamped
 * to what is left of the line; bill adjustments then come off the rest in
 * order, each clamped to what is left, so no total goes negative. A
 * percentage is of what is left when it comes off.
 */
export function billTotals(
  lines: readonly TotalLine[],
  adjustments: readonly TotalAdjustment[],
): BillTotals {
  const amounts = new Map<string, number>();
  const lineNet = new Map<string, number>();
  let subtotal = 0;
  for (const line of lines) {
    const amount = line.unitPrice * line.quantity;
    subtotal += amount;
    lineNet.set(line.id, amount);
  }

  let itemDiscount = 0;
  for (const adjustment of adjustments) {
    if (adjustment.roundItemId === null) continue;
    const left = lineNet.get(adjustment.roundItemId);
    if (left === undefined) {
      amounts.set(adjustment.id, 0);
      continue;
    }
    const amount = Math.min(amountOf(adjustment, left), left);
    amounts.set(adjustment.id, amount);
    lineNet.set(adjustment.roundItemId, left - amount);
    itemDiscount += amount;
  }

  let left = subtotal - itemDiscount;
  let billDiscount = 0;
  for (const adjustment of adjustments) {
    if (adjustment.roundItemId !== null) continue;
    const amount = Math.min(amountOf(adjustment, left), left);
    amounts.set(adjustment.id, amount);
    left -= amount;
    billDiscount += amount;
  }

  return {
    subtotal,
    amounts,
    lineNet,
    itemDiscount,
    billDiscount,
    discountTotal: itemDiscount + billDiscount,
    total: left,
  };
}

/** What an adjustment would take off `base`, before clamping. */
function amountOf(adjustment: TotalAdjustment, base: number): number {
  switch (adjustment.kind) {
    case "discount_percent":
      return percentOf(base, adjustment.value);
    case "discount_amount":
      return adjustment.value;
    case "comp":
      return base;
  }
}
