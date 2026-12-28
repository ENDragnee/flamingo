/**
 * The station split (EPIC-07/D5). A bill's counted amount is shared among
 * its lines in proportion to each line's net (`unitPrice × quantity` less
 * its applied item adjustment), so a bill discount falls on bar and kitchen
 * alike and the shares add up to the amount exactly. The SQL in
 * `repositories/` does the same with window functions; this is the
 * reference a test compares it with.
 */

export interface AllocationLine {
  /** The `RoundItem` id; ties go to the smallest. */
  id: string;
  /** santim, never negative. */
  net: number;
}

export interface AllocatedLine {
  id: string;
  amount: number;
}

/**
 * Gives each line `floor(amount × net / Σ net)`, then hands the santim left
 * over, one each, to the lines with the largest remainder, ties by line id.
 * With no net at all (every line comped), the amount is shared equally the
 * same way. The answer has the lines in the order given.
 */
export function allocate(amount: number, lines: readonly AllocationLine[]): AllocatedLine[] {
  if (lines.length === 0) return [];
  const total = lines.reduce((sum, line) => sum + line.net, 0);
  const weights = total > 0 ? lines.map((line) => line.net) : lines.map(() => 1);
  const weightSum = total > 0 ? total : lines.length;
  // BigInt keeps `amount × net` exact past 2^53.
  const shares = lines.map((line, index) => {
    const product = BigInt(amount) * BigInt(weights[index]!);
    const sum = BigInt(weightSum);
    const floor = product >= 0n ? product / sum : -((-product + sum - 1n) / sum);
    return { id: line.id, index, amount: Number(floor), remainder: product - floor * sum };
  });
  let left = amount - shares.reduce((sum, share) => sum + share.amount, 0);
  // Largest remainder first; ties by line id, smallest first.
  const order = [...shares].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    if (a.id === b.id) return 0;
    return a.id < b.id ? -1 : 1;
  });
  for (const share of order) {
    if (left <= 0) break;
    share.amount += 1;
    left -= 1;
  }
  return shares.map(({ id, amount: share }) => ({ id, amount: share }));
}
