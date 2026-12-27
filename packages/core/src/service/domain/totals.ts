/** A bill's money (EPIC-03/D8), in santim. Pure. */

/** Σ unitPrice × quantity of the round's lines, in santim. */
export function subtotalOf(round: { items: { unitPrice: number; quantity: number }[] }): number {
  return round.items.reduce((total, line) => total + line.unitPrice * line.quantity, 0);
}

/** Approved and served lines count on the bill (D8). */
const COUNTED = ["approved", "served"] as const;

/** The bill's total: the lines of its approved and served rounds. */
export const totalOf = (
  rounds: { status: string; items: { unitPrice: number; quantity: number }[] }[],
): number =>
  rounds
    .filter((round) => (COUNTED as readonly string[]).includes(round.status))
    .flatMap((round) => round.items)
    .reduce((total, line) => total + line.unitPrice * line.quantity, 0);
