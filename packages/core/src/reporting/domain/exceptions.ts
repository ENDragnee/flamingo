import { EXCEPTION_KINDS, type ExceptionKind } from "@waldo/contracts";

/**
 * The exceptions report's kinds (EPIC-07/D11), with what the screen and the
 * export call them. Their rows and dates are D11's table; the order is
 * `EXCEPTION_KINDS`, which is also the tie-break after `at` (D12).
 */
export { EXCEPTION_KINDS, type ExceptionKind };

export const EXCEPTION_LABELS: Record<ExceptionKind, string> = {
  discount: "Discount",
  comp: "Comp",
  void: "Void",
  rejected_round: "Rejected round",
  manual_payment: "Manual payment",
  overpayment: "Overpayment",
  cash_difference: "Cash difference",
  folio_reversal: "Folio reversal",
};

/** The kinds a filter names, in `EXCEPTION_KINDS` order; every kind with none (D11). */
export function kindsOf(filter: readonly ExceptionKind[] | undefined): ExceptionKind[] {
  if (!filter || filter.length === 0) return [...EXCEPTION_KINDS];
  return EXCEPTION_KINDS.filter((kind) => filter.includes(kind));
}

/** A kind's place in the order, for D12's tie-break. */
export function kindRank(kind: ExceptionKind): number {
  return EXCEPTION_KINDS.indexOf(kind);
}
