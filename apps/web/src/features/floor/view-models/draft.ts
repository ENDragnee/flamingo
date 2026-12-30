import type { AddDraftItem, OrderableItem, OrderableServe, RoundItem } from "@waldo/api-client";
import { lineName } from "@/shared/serves";

/** The most one line holds (`updateDraftItemSchema` in `@waldo/contracts`). */
export const MOST_PER_LINE = 99;

/**
 * A draft line as the person wants it. Taps change what is wanted at once,
 * and `nextStep` finds what is left to save, so quick taps are never lost
 * and a request sent twice can't count twice: quantities are saved as they
 * should be, not as a difference.
 */
export interface DraftLine {
  /** Names the line on this screen, before and after it is saved. */
  key: string;
  /** Its id on the bill; `null` until it is saved. */
  lineId: string | null;
  serveId: string;
  itemName: string;
  serveName: string;
  unitPrice: number;
  /** 0 while it is being removed. */
  quantity: number;
  note: string | null;
}

const savedLine = (item: RoundItem): DraftLine => ({ ...item, key: item.id, lineId: item.id });

/** The draft as wanted: the saved lines with the changes not saved yet, then the new ones. */
export function wantedLines(saved: readonly RoundItem[], edits: readonly DraftLine[]): DraftLine[] {
  return [
    ...saved.map((item) => {
      const edit = edits.find(({ lineId }) => lineId === item.id);
      const line = savedLine(item);
      return edit ? { ...line, key: edit.key, quantity: edit.quantity, note: edit.note } : line;
    }),
    ...edits.filter(({ lineId }) => lineId === null),
  ];
}

/** `edits` with `changed` lines put in, each in the place it already had. */
export function withEdits(edits: readonly DraftLine[], changed: readonly DraftLine[]): DraftLine[] {
  const known = new Set(edits.map(({ key }) => key));
  return [
    ...edits.map((edit) => changed.find(({ key }) => key === edit.key) ?? edit),
    ...changed.filter(({ key }) => !known.has(key)),
  ];
}

/** A line as it is now, from how it was drawn: it may have been saved, or changed, since. */
export const findLine = (
  lines: readonly DraftLine[],
  { key, lineId, serveId, note }: DraftLine,
): DraftLine | undefined =>
  lines.find((line) => line.key === key) ??
  lines.find((line) => lineId !== null && line.lineId === lineId) ??
  lines.find((line) => line.serveId === serveId && line.note === note);

/** One more of a serve from the menu: on its line without a note, as the API does. */
export function addServe(
  lines: readonly DraftLine[],
  serve: OrderableServe,
  item: OrderableItem,
): DraftLine {
  const plain = lines.find(({ serveId, note }) => serveId === serve.id && note === null);
  if (plain) return { ...plain, quantity: plain.quantity + 1 };
  return {
    key: crypto.randomUUID(),
    lineId: null,
    serveId: serve.id,
    itemName: item.name,
    serveName: serve.name,
    unitPrice: serve.price,
    quantity: 1,
    note: null,
  };
}

/**
 * One fewer of a serve from the menu. With several lines of it, the one
 * without a note goes first, since the menu's plus raises that one; then the
 * line added last. So a note someone typed is the last thing lost.
 */
export function removeServe(
  lines: readonly DraftLine[],
  serve: Pick<OrderableServe, "id">,
): DraftLine | undefined {
  const ofServe = lines.filter(({ serveId, quantity }) => serveId === serve.id && quantity > 0);
  const line = ofServe.find(({ note }) => note === null) ?? ofServe.at(-1);
  return line && { ...line, quantity: line.quantity - 1 };
}

/** A line with another note. It joins a line that already says the same, as the API would have. */
export function noteLine(lines: readonly DraftLine[], line: DraftLine, typed: string): DraftLine[] {
  const note = typed.trim() || null;
  if (note === line.note) return [];
  const same = lines.find(
    (other) =>
      other.key !== line.key &&
      other.serveId === line.serveId &&
      other.note === note &&
      other.quantity > 0,
  );
  if (!same) return [{ ...line, note }];
  return [
    { ...same, quantity: same.quantity + line.quantity },
    { ...line, quantity: 0 },
  ];
}

/** A request that brings one line closer to what is wanted. */
export type DraftStep =
  | { kind: "add"; body: AddDraftItem }
  | { kind: "change"; lineId: string; body: { quantity: number; note?: string | null } }
  | { kind: "remove"; lineId: string };

/** What is left to save of a line, or `null` when the bill already has it. */
export function nextStep(edit: DraftLine, saved: readonly RoundItem[]): DraftStep | null {
  const { lineId, serveId, quantity, note } = edit;
  if (lineId === null) {
    if (quantity === 0) return null;
    return { kind: "add", body: { serveId, quantity, ...(note !== null && { note }) } };
  }
  const line = saved.find(({ id }) => id === lineId);
  if (quantity === 0) return line ? { kind: "remove", lineId } : null;
  if (line?.quantity === quantity && line.note === note) return null;
  return {
    kind: "change",
    lineId,
    body: { quantity, ...(line?.note !== note && { note }) },
  };
}

/**
 * A line after its step was made, or may have been: a line just added gets
 * its id, and one just removed has none, so that wanting it again adds it.
 */
export function afterStep(
  edit: DraftLine,
  step: DraftStep,
  saved: readonly RoundItem[],
): DraftLine {
  if (step.kind === "add") {
    const { serveId, note = null } = step.body;
    const added = saved.find((line) => line.serveId === serveId && line.note === note);
    return added ? { ...edit, lineId: added.id } : edit;
  }
  if (step.kind === "remove" && !saved.some(({ id }) => id === step.lineId)) {
    return { ...edit, lineId: null };
  }
  return edit;
}

/** "Mojito", or "Mojito, no ice": the same serve can be on several lines. */
export const lineLabel = (line: Pick<DraftLine, "itemName" | "serveName" | "note">): string =>
  line.note ? `${lineName(line)}, ${line.note}` : lineName(line);

/** How many of each serve are wanted, over all its lines, for the menu. */
export function quantitiesOf(lines: readonly DraftLine[]): Record<string, number> {
  const quantities: Record<string, number> = {};
  for (const { serveId, quantity } of lines) {
    quantities[serveId] = (quantities[serveId] ?? 0) + quantity;
  }
  return quantities;
}

export const countOf = (lines: readonly DraftLine[]): number =>
  lines.reduce((count, { quantity }) => count + quantity, 0);

export const amountOf = (lines: readonly DraftLine[]): number =>
  lines.reduce((amount, { unitPrice, quantity }) => amount + unitPrice * quantity, 0);
