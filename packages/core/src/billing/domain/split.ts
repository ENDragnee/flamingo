/**
 * Splitting a bill into parts (EPIC-04/D3). Pure: money is integer santim,
 * and the parts always add up to the bill total exactly.
 */

/**
 * `total` in `n` parts: each gets `floor(total / n)` and the santim left
 * over go to part 1, so 1,000 ETB in three is 333.34, 333.33 and 333.33
 * (spec "Three ways").
 */
export function splitEvenly(total: number, n: number): number[] {
  const each = Math.floor(total / n);
  const amounts = Array.from({ length: n }, () => each);
  amounts[0]! += total - each * n;
  return amounts;
}

export interface SplitLine {
  id: string;
  quantity: number;
  /** The line's amount less its item adjustments (`BillTotals.lineNet`). */
  net: number;
}

/** One part of a by-item split: how many units of each line it takes. */
export type Assignment = readonly (readonly { roundItemId: string; quantity: number }[])[];

/** A line whose units are not each in exactly one part. */
export interface Misassigned {
  roundItemId: string;
  /** Units the line has. */
  quantity: number;
  /** Units the parts hold of it. */
  assigned: number;
}

export type ByItemSplit =
  | {
      ok: true;
      /** Each part's amount, in the assignment's order. */
      amounts: number[];
      /** Each part's lines, a line named once per part. */
      lines: { roundItemId: string; quantity: number }[][];
    }
  | {
      ok: false;
      /** Lines with units in no part. */
      unassigned: Misassigned[];
      /** Lines with more units in the parts than on the bill. */
      overAssigned: Misassigned[];
      /** Ids that are not lines of this bill. */
      unknown: string[];
    };

/**
 * A by-item split: every unit of every line must be in exactly one part. A
 * part's amount is its units' share of each line's net amount (santim left
 * over go to the lowest part holding that line), less its share of the
 * bill adjustments in proportion to its net (santim left over to part 1,
 * or the next part with enough left). The amounts add up to
 * Σ net − `billDiscount`.
 */
export function splitByItem(
  lines: readonly SplitLine[],
  billDiscount: number,
  assignment: Assignment,
): ByItemSplit {
  const byId = new Map(lines.map((line) => [line.id, line]));
  const unknown = new Set<string>();
  const merged = assignment.map((part) => {
    const units = new Map<string, number>();
    for (const { roundItemId, quantity } of part) {
      if (!byId.has(roundItemId)) unknown.add(roundItemId);
      units.set(roundItemId, (units.get(roundItemId) ?? 0) + quantity);
    }
    return units;
  });

  const unassigned: Misassigned[] = [];
  const overAssigned: Misassigned[] = [];
  for (const line of lines) {
    const assigned = merged.reduce((sum, part) => sum + (part.get(line.id) ?? 0), 0);
    const entry = { roundItemId: line.id, quantity: line.quantity, assigned };
    if (assigned < line.quantity) unassigned.push(entry);
    if (assigned > line.quantity) overAssigned.push(entry);
  }
  if (unassigned.length > 0 || overAssigned.length > 0 || unknown.size > 0) {
    return { ok: false, unassigned, overAssigned, unknown: [...unknown] };
  }

  const nets = merged.map(() => 0);
  for (const line of lines) {
    let given = 0;
    let first = -1;
    merged.forEach((part, i) => {
      const units = part.get(line.id);
      if (units === undefined) return;
      if (first === -1) first = i;
      const share = Math.floor((line.net * units) / line.quantity);
      nets[i]! += share;
      given += share;
    });
    nets[first]! += line.net - given;
  }

  const totalNet = nets.reduce((sum, net) => sum + net, 0);
  const shares = nets.map((net) =>
    totalNet === 0 ? 0 : Math.floor((billDiscount * net) / totalNet),
  );
  let left = billDiscount - shares.reduce((sum, share) => sum + share, 0);
  for (let i = 0; left > 0 && i < nets.length; i++) {
    const room = nets[i]! - shares[i]!;
    const take = Math.min(room, left);
    shares[i]! += take;
    left -= take;
  }

  return {
    ok: true,
    amounts: nets.map((net, i) => net - shares[i]!),
    lines: merged.map((part) =>
      [...part].map(([roundItemId, quantity]) => ({ roundItemId, quantity })),
    ),
  };
}
