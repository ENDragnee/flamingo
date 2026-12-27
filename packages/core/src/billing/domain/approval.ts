/**
 * The discount limit (EPIC-04/D5). Pure. The sum of the bill's applied
 * adjustments with the new one is compared, not each alone, so two 150 ETB
 * discounts cannot pass a 200 ETB limit.
 */
export function needsApproval(discountTotal: number, limit: number): boolean {
  return discountTotal > limit;
}
