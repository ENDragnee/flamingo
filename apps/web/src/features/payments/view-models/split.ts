import type { Bill, BillPart, BillPayment, RoundItem, SplitBill } from "@waldo/api-client";
import { refusalOf } from "@/shared/api-refusal";
import { lineName } from "@/shared/serves";

/** How many parts a bill is split into (`splitBillSchema` in `@waldo/contracts`). */
export const FEWEST_PARTS = 2;
export const MOST_PARTS = 20;

export const SPLIT_MODES = [
  { value: "even", label: "Evenly" },
  { value: "by_item", label: "By item" },
] as const;
export type SplitChoice = (typeof SPLIT_MODES)[number]["value"];

type Split = Pick<BillPayment, "bill" | "lock" | "total" | "parts">;

export const isSplit = ({ parts }: Pick<BillPayment, "parts">) => parts.length > 1;

const anyPaid = ({ parts }: Pick<BillPayment, "parts">) =>
  parts.some(({ status }) => status === "paid");

/** A split can change only while no part is paid and no charge is pending (EPIC-04/D3). */
export const canSplit = (payment: Split): boolean =>
  payment.bill.status === "open" &&
  payment.lock === null &&
  payment.total > 0 &&
  !anyPaid(payment) &&
  !payment.parts.some(({ pendingCharge }) => pendingCharge);

/** Why the parts of an open bill stay as they are, or `null` when there is nothing to say. */
export function fixedText(payment: Split): string | null {
  if (!isSplit(payment) || payment.bill.status !== "open" || payment.lock) return null;
  if (anyPaid(payment))
    return "Part of this bill is paid, so its split can no longer change, nor its discounts.";
  if (payment.parts.some(({ pendingCharge }) => pendingCharge)) {
    return "A charge is waiting for the guest, so the split can't change now, nor the discounts.";
  }
  return null;
}

/**
 * Names the set of parts a bill has. Every split makes new parts, so it tells
 * whether the bill was split again meanwhile.
 */
export const partSetOf = ({ parts }: Pick<BillPayment, "parts">) =>
  parts.map(({ id }) => id).join(" ");

/**
 * A split as it is sent. `replaces` is the set it was made for: the same
 * split of another set is a new request, under a new `Idempotency-Key`.
 */
export interface SentSplit {
  replaces: string;
  body: SplitBill;
}

/** The lines that count on the bill (EPIC-03/D8), which a split by item shares out. */
export const linesOf = ({ rounds }: Pick<Bill, "rounds">): RoundItem[] =>
  rounds
    .filter(({ status }) => status === "approved" || status === "served")
    .flatMap(({ items }) => items);

/** One of a line's units: each goes to a part by itself. */
export interface Unit {
  key: string;
  lineId: string;
  name: string;
  /** "Mojito", or "Mojito, 1 of 2" when the bill has more of them. */
  label: string;
  note: string | null;
  unitPrice: number;
}

export function unitsOf(lines: readonly RoundItem[]): Unit[] {
  const counts = new Map<string, number>();
  for (const line of lines) {
    const name = lineName(line);
    counts.set(name, (counts.get(name) ?? 0) + line.quantity);
  }
  const seen = new Map<string, number>();
  return lines.flatMap((line) =>
    Array.from({ length: line.quantity }, (_, i) => {
      const name = lineName(line);
      const count = counts.get(name)!;
      const at = (seen.get(name) ?? 0) + 1;
      seen.set(name, at);
      return {
        key: `${line.id}:${i}`,
        lineId: line.id,
        name,
        label: count > 1 ? `${name}, ${at} of ${count}` : name,
        note: line.note,
        unitPrice: line.unitPrice,
      };
    }),
  );
}

/** Which part (1 to n) each unit is in, by the unit's key. */
export type Assignment = Readonly<Record<string, number>>;

/** Where the units are now, for a bill already split by item. */
export function assignmentOf(units: readonly Unit[], parts: readonly BillPart[]): Assignment {
  const left = parts.map(({ index, lines }) => ({
    index,
    lines: new Map(lines.map(({ roundItemId, quantity }) => [roundItemId, quantity])),
  }));
  const assignment: Record<string, number> = {};
  for (const { key, lineId } of units) {
    const part = left.find(({ lines }) => (lines.get(lineId) ?? 0) > 0);
    if (!part) continue;
    part.lines.set(lineId, part.lines.get(lineId)! - 1);
    assignment[key] = part.index;
  }
  return assignment;
}

/** The part a unit is in, or `null`: also when there are no longer so many parts. */
export function partOfUnit(assignment: Assignment, { key }: Unit, count: number): number | null {
  const part = assignment[key];
  return part !== undefined && part <= count ? part : null;
}

export const unassignedOf = (units: readonly Unit[], assignment: Assignment, count: number) =>
  units.filter((unit) => partOfUnit(assignment, unit, count) === null);

/** "2× Draft beer, 1× Mojito". */
export function countedNames(items: readonly { name: string; quantity: number }[]): string {
  const counts = new Map<string, number>();
  for (const { name, quantity } of items) counts.set(name, (counts.get(name) ?? 0) + quantity);
  return [...counts].map(([name, quantity]) => `${quantity}× ${name}`).join(", ");
}

/** What a part of a split by item holds. Empty for any other part, or until the lines are known. */
export const partItems = ({ lines }: BillPart, all: readonly RoundItem[]): string =>
  countedNames(
    lines.flatMap(({ roundItemId, quantity }) => {
      const line = all.find(({ id }) => id === roundItemId);
      return line ? [{ name: lineName(line), quantity }] : [];
    }),
  );

/** The number of parts as typed, or `null` when it is not 2 to 20. */
export function readCount(typed: string): number | null {
  const text = typed.trim();
  const count = /^\d+$/.test(text) ? Number(text) : 0;
  return count >= FEWEST_PARTS && count <= MOST_PARTS ? count : null;
}

export const COUNT_PROBLEM = `Enter ${FEWEST_PARTS} to ${MOST_PARTS} parts`;

/** The split by item, or what keeps it from being made: units in no part, or a part with none. */
export function readByItem(
  units: readonly Unit[],
  assignment: Assignment,
  count: number,
): { body: SplitBill } | { problem: string } {
  if (unassignedOf(units, assignment, count).length > 0) {
    return { problem: "Put every item in a part first." };
  }
  const parts = Array.from({ length: count }, () => new Map<string, number>());
  for (const unit of units) {
    const lines = parts[assignment[unit.key]! - 1]!;
    lines.set(unit.lineId, (lines.get(unit.lineId) ?? 0) + 1);
  }
  const empty = parts.findIndex(({ size }) => size === 0);
  if (empty !== -1) {
    return { problem: `Part ${empty + 1} has no items. Give it one, or enter fewer parts.` };
  }
  return {
    body: {
      mode: "by_item",
      parts: parts.map((lines) => ({
        lines: [...lines].map(([roundItemId, quantity]) => ({ roundItemId, quantity })),
      })),
    },
  };
}

/** What to say once the bill is split. */
export function splitText({ body }: SentSplit): string {
  if (body.mode === "whole") return "The bill is one part again.";
  return body.mode === "even"
    ? `Split evenly into ${body.parts} parts.`
    : `Split by item into ${body.parts.length} parts.`;
}

/** Why the split was refused, in the API's words, with the items it names. */
export function splitRefusalOf(error: unknown) {
  const refusal = refusalOf(error, {
    changedElsewhere: "The bill changed meanwhile. Check it, then try again.",
    notFound: "There is no such bill.",
  });
  const items = refusal.fields["parts"];
  return items ? { ...refusal, message: `${refusal.message}. ${items}.` } : refusal;
}
