import {
  ApiError,
  type CountStock,
  type ReceiveStock,
  type StockItem,
  type StockUnit,
  type WasteStock,
} from "@waldo/api-client";
import { fillStockMessage, MAX_PACKS, MAX_UNITS, STOCK_MESSAGES } from "@waldo/contracts";
import { refusalReason } from "@/shared/api-refusal";
import { amountText, packsText } from "./stock";

/** What to fix before a form can be sent, by field, named as the API names them. */
export type Problems = Readonly<Record<string, string>>;

/** "ml", "g" or "pieces", for a label. */
export const unitWord = (unit: StockUnit): string => (unit === "piece" ? "pieces" : unit);

/** A whole number as typed, "1500" or "1,500", or `null`. "1,5" is no whole number. */
export function wholeNumber(typed: string): number | null {
  const text = typed.trim();
  return /^(\d+|\d{1,3}(,\d{3})+)$/.test(text) ? Number(text.replaceAll(",", "")) : null;
}

// ── Waste and deliveries (EPIC-09/D13) ───────────────────────────────────

export type AmountKind = "waste" | "receive";
type AmountIn = WasteStock["in"];

/** Why something was wasted, one tap each; "Other" is typed. */
export const WASTE_REASONS = ["Dropped glass", "Spilt", "Bad pour", "Expired", "Other"] as const;
export type WasteReason = (typeof WASTE_REASONS)[number];

export interface AmountDraft {
  in: AmountIn;
  quantity: string;
  /** Waste only; `null` until one is chosen. */
  preset: WasteReason | null;
  /** The reason typed for "Other", or a delivery's note. */
  text: string;
}

/** Deliveries come in packs; what is spilt is measured. */
export const emptyAmount = (kind: AmountKind): AmountDraft => ({
  in: kind === "receive" ? "packs" : "units",
  quantity: "",
  preset: null,
  text: "",
});

/** What the amount is typed in: an item with no pack size only has its unit. */
export const amountIn = (
  draft: AmountDraft,
  { packSize }: Pick<StockItem, "packSize">,
): AmountIn => (packSize === null ? "units" : draft.in);

export type StockAmount =
  | { kind: "waste"; itemId: string; body: WasteStock }
  | { kind: "receive"; itemId: string; body: ReceiveStock };

/** The waste or delivery to send, or what to fix first. */
export function readAmount(
  kind: AmountKind,
  draft: AmountDraft,
  item: StockItem,
): { amount: StockAmount; problems?: never } | { amount?: never; problems: Problems } {
  const unit = amountIn(draft, item);
  const quantity = wholeNumber(draft.quantity);
  const fits =
    quantity !== null && quantity >= 1 && quantity <= (unit === "packs" ? MAX_PACKS : MAX_UNITS);
  const text = draft.text.trim();
  const reason = draft.preset === "Other" ? text : (draft.preset ?? "");
  const problems: Problems = {
    ...(!fits && {
      quantity: unit === "packs" ? STOCK_MESSAGES.packsQuantity : STOCK_MESSAGES.unitsQuantity,
    }),
    ...(kind === "waste" && !reason && { reason: STOCK_MESSAGES.wasteReason }),
  };
  if (!fits || Object.keys(problems).length > 0) return { problems };
  const amount = { quantity, in: unit };
  return {
    amount:
      kind === "waste"
        ? { kind, itemId: item.id, body: { ...amount, reason } }
        : { kind, itemId: item.id, body: { ...amount, ...(text && { note: text }) } },
  };
}

/** What packs come to: "1 bottle is 750 ml", then "That is 1,500 ml"; `null` for base units. */
export function packsHint(draft: AmountDraft, item: StockItem): string | null {
  const { packSize, packLabel, unit } = item;
  if (packSize === null || amountIn(draft, item) !== "packs") return null;
  const quantity = wholeNumber(draft.quantity);
  return quantity
    ? `That is ${amountText(quantity * packSize, unit)}`
    : `1 ${packLabel} is ${amountText(packSize, unit)}`;
}

/** "Logged 40 ml of waste", with the packs as base units. */
export function amountDoneText({ kind, body }: StockAmount, item: StockItem): string {
  const units = body.in === "packs" ? body.quantity * (item.packSize ?? 1) : body.quantity;
  const amount = amountText(units, item.unit);
  return kind === "waste" ? `Logged ${amount} of waste` : `Received ${amount}`;
}

// ── Counts (EPIC-09/D13) ─────────────────────────────────────────────────

export interface CountDraft {
  /** Whole packs found; not asked for an item with no pack size. */
  packs: string;
  /** Base units found, beside the whole packs. */
  units: string;
  reason: string;
}

export const EMPTY_COUNT: CountDraft = { packs: "", units: "", reason: "" };

/** The base units found, or `null` while that is not a whole number. */
export function countedUnits(
  { packs, units }: CountDraft,
  { packSize }: Pick<StockItem, "packSize">,
): number | null {
  const typedPacks = packSize === null ? "" : packs.trim();
  if (!typedPacks && !units.trim()) return null;
  const whole = typedPacks ? wholeNumber(typedPacks) : 0;
  const rest = units.trim() ? wholeNumber(units) : 0;
  if (whole === null || rest === null) return null;
  const counted = whole * (packSize ?? 0) + rest;
  return counted <= MAX_UNITS ? counted : null;
}

export interface CountAction {
  itemId: string;
  body: CountStock;
}

/** The count to send, started from `seen` on hand, or what to fix first. */
export function readCount(
  draft: CountDraft,
  item: StockItem,
  seen: number,
): { count: CountAction; problems?: never } | { count?: never; problems: Problems } {
  const counted = countedUnits(draft, item);
  if (counted === null) return { problems: { counted: STOCK_MESSAGES.counted } };
  const reason = draft.reason.trim();
  if (counted === seen) return { count: { itemId: item.id, body: { counted, onHandSeen: seen } } };
  return reason
    ? { count: { itemId: item.id, body: { counted, onHandSeen: seen, reason } } }
    : { problems: { reason: STOCK_MESSAGES.countReason } };
}

/** "9,200 ml (12 bottles + 200 ml)", as the count starts from it. */
export function onHandText(onHand: number, item: StockItem): string {
  const { packSize } = item;
  const packs =
    packSize === null || onHand < 0
      ? null
      : packsText({
          ...item,
          packs: { whole: Math.floor(onHand / packSize), rest: onHand % packSize },
        });
  const amount = amountText(onHand, item.unit);
  return packs ? `${amount} (${packs})` : amount;
}

/** "That is 8,700 ml: 500 ml less than expected". */
export function differenceText(counted: number, seen: number, unit: StockUnit): string {
  const found = `That is ${amountText(counted, unit)}`;
  if (counted === seen) return `${found}, as expected`;
  const difference = amountText(Math.abs(counted - seen), unit);
  return `${found}: ${difference} ${counted < seen ? "less" : "more"} than expected`;
}

export function countDoneText({ body }: CountAction, { unit }: StockItem): string {
  const difference = body.counted - body.onHandSeen;
  if (difference === 0) return "Counted, and it matches";
  return `Counted. Corrected by ${difference > 0 ? "+" : ""}${amountText(difference, unit)}`;
}

/** The amount on hand now, when a count was refused because the stock moved since it was read. */
export function movedTo(error: unknown): number | null {
  if (refusalReason(error) !== "moved_since_read" || !(error instanceof ApiError)) return null;
  const { onHand } = error.details as { onHand?: unknown };
  return typeof onHand === "number" ? onHand : null;
}

/** "Stock moved while you counted: it is now 8,640 ml. Save your count anyway?" */
export const movedText = (onHand: number, unit: StockUnit): string =>
  fillStockMessage("movedSinceRead", { onHand: amountText(onHand, unit) });
