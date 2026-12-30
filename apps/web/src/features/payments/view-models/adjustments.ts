import type { Adjustment, ApplyAdjustment, BillPayment, RoundItem } from "@waldo/api-client";
import { etb, parseEtb, santim } from "@waldo/shared";
import { isUnanswered, refusalOf, type Refusal } from "@/shared/api-refusal";
import { lineName } from "@/shared/serves";

/** What staff take off a bill: some money, or a whole line (EPIC-04/D5). */
export type AdjustmentChoice = "discount" | "comp";

export const DISCOUNT_UNITS = [
  { value: "percent", label: "Percent" },
  { value: "birr", label: "Birr" },
] as const;
export type DiscountUnit = (typeof DISCOUNT_UNITS)[number]["value"];

/** The reasons v4 offers; "Other" is typed. */
export const REASONS: Readonly<Record<AdjustmentChoice, readonly string[]>> = {
  discount: ["Long wait", "Complaint", "Regular guest", "Group booking", "Staff meal"],
  comp: ["Complaint", "Birthday", "Manager's guest", "Kitchen or bar mistake", "Regular guest"],
};
export const OTHER_REASON = "other";

/** Discounts change only while no part is paid and no charge is pending, locked or not (EPIC-04/D5). */
export const canAdjust = ({ bill, parts }: Pick<BillPayment, "bill" | "parts">): boolean =>
  bill.status === "open" &&
  !parts.some(({ status, pendingCharge }) => status === "paid" || pendingCharge);

/** Names the adjustments a bill has and where each stands, to tell whether they changed. */
export const adjustmentSetOf = ({ adjustments }: Pick<BillPayment, "adjustments">) =>
  adjustments.map(({ id, status }) => `${id}:${status}`).join(" ");

export const waitingOf = ({ adjustments }: Pick<BillPayment, "adjustments">): Adjustment[] =>
  adjustments.filter(({ status }) => status === "pending_approval");

/** "2× Beer", with its note when there is one: the same drink may be there twice. */
const lineText = (line: RoundItem) =>
  `${line.quantity}× ${lineName(line)}${line.note ? ` (${line.note})` : ""}`;

/** A line as it is chosen from: "2× Beer, 200.00 ETB each". A line takes one adjustment. */
export function lineOption(line: RoundItem, { adjustments }: Pick<BillPayment, "adjustments">) {
  const taken = adjustments.some(({ roundItemId }) => roundItemId === line.id);
  const price = `${etb(santim(line.unitPrice))}${line.quantity > 1 ? " each" : ""}`;
  return {
    id: line.id,
    taken,
    label: `${lineText(line)}, ${taken ? "already has one" : price}`,
  };
}

/** "10% off the whole bill", or "1× Tiramisu, free (0.00 ETB)" once it is. */
export function adjustmentText(
  { kind, value, roundItemId, status }: Adjustment,
  lines: readonly RoundItem[] = [],
): string {
  const line = lines.find(({ id }) => id === roundItemId);
  const target = line ? lineText(line) : "one item";
  if (kind === "comp") {
    return `${target}, free${status === "applied" ? ` (${etb(santim(0))})` : ""}`;
  }
  // Basis points: 1250 is 12.5%.
  const off = kind === "discount_percent" ? `${value / 100}%` : etb(santim(value));
  return `${off} off ${roundItemId === null ? "the whole bill" : target}`;
}

/** What is typed into the step. */
export interface TypedAdjustment {
  unit: DiscountUnit;
  amount: string;
  /** Empty for the whole bill, or for a free item not chosen yet. */
  lineId: string;
  /** One of `REASONS`, `OTHER_REASON`, or empty. */
  reason: string;
  otherReason: string;
}

export type AdjustmentField = "amount" | "lineId" | "reason" | "otherReason";
export type AdjustmentProblems = Partial<Record<AdjustmentField, string>>;

/** The percentage typed, in basis points, or `null`. It has two decimals at most, as birr has. */
function readPercent(typed: string): number | null {
  const basisPoints = parseEtb(typed.replace(/\s*%\s*$/, ""));
  return basisPoints !== null && basisPoints > 0 && basisPoints <= 10_000 ? basisPoints : null;
}

/** The discount or free item as typed, or what is missing from it. */
export function readAdjustment(
  choice: AdjustmentChoice,
  typed: TypedAdjustment,
): { body: ApplyAdjustment } | { problems: AdjustmentProblems } {
  const problems: AdjustmentProblems = {};
  const { unit, lineId } = typed;
  const isOther = typed.reason === OTHER_REASON;
  const reason = isOther ? typed.otherReason.trim() : typed.reason;
  const amount = unit === "percent" ? readPercent(typed.amount) : parseEtb(typed.amount);

  if (choice === "comp" && !lineId) problems.lineId = "Choose the item";
  if (choice === "discount" && !amount) {
    problems.amount =
      unit === "percent"
        ? "Enter a percentage up to 100, like 10 or 12.5"
        : "Enter an amount in birr, like 100 or 100.50";
  }
  if (!reason) {
    if (isOther) problems.otherReason = "Enter a reason";
    else problems.reason = "Choose a reason";
  }
  if (Object.keys(problems).length > 0) return { problems };

  if (choice === "comp") return { body: { kind: "comp", roundItemId: lineId, reason } };
  const on = lineId ? { roundItemId: lineId } : {};
  return {
    body:
      unit === "percent"
        ? { kind: "discount_percent", percent: amount!, ...on, reason }
        : { kind: "discount_amount", amount: amount!, ...on, reason },
  };
}

/**
 * A change as it is sent. `replaces` is the bill it was made for: the same
 * discount applied after it was removed is a new request, under a new
 * `Idempotency-Key`, and not the first one's stored answer.
 */
export type SentAdjustment = { undoesSplit: boolean } & (
  | { type: "apply"; replaces: string; body: ApplyAdjustment }
  | { type: "remove"; id: string }
);

const totalText = ({ total }: BillPayment) => `The total is now ${etb(santim(total))}.`;

/** What to say once the bill was changed, with the amounts the API answered. */
export function adjustedText(sent: SentAdjustment, answer: BillPayment): string {
  const split = sent.undoesSplit ? " The bill is one part again." : "";
  if (sent.type === "remove") return `Removed. ${totalText(answer)}${split}`;
  // They come in the order they were asked for.
  const made = answer.adjustments.at(-1);
  return made?.status === "pending_approval"
    ? `Sent to admin. The total stays the same until it is approved.${split}`
    : `${etb(santim(made?.amount ?? 0))} taken off. ${totalText(answer)}${split}`;
}

/** Why a change was refused, in the API's words. */
export function adjustmentRefusalOf(error: unknown): Refusal {
  if (isUnanswered(error)) {
    return {
      message:
        "No answer came from the server. Check the discounts on this bill, then try again if yours is missing.",
      fields: {},
    };
  }
  return refusalOf(error, {
    changedElsewhere: "This discount was already handled.",
    notFound: "This is no longer on the bill.",
  });
}

/**
 * What became of what was waiting for admin, for whoever waits at the sheet;
 * `null` when nothing did. The API leaves a declined or removed one out, so
 * those two can't be told apart.
 */
export function settledText(before: BillPayment, now: BillPayment): string | null {
  const settled = waitingOf(before).flatMap(({ id, kind }) => {
    const after = now.adjustments.find((one) => one.id === id);
    if (after?.status === "pending_approval") return [];
    const name = kind === "comp" ? "free item" : "discount";
    return after
      ? `${after.decidedBy?.name ?? "Admin"} approved the ${name}: ${etb(santim(after.amount))} taken off.`
      : `The ${name} that was waiting was declined or removed.`;
  });
  return settled.length > 0 ? settled.join(" ") : null;
}

export type Decision = "approve" | "decline";

/** Admin's decision on one that waits. */
export interface SentDecision {
  id: string;
  decision: Decision;
}

export function decidedText({ id, decision }: SentDecision, answer: BillPayment): string {
  if (decision === "decline") return `Declined. The total stays ${etb(santim(answer.total))}.`;
  const amount = answer.adjustments.find((one) => one.id === id)?.amount ?? 0;
  return `Approved: ${etb(santim(amount))} taken off. ${totalText(answer)}`;
}

export const decisionRefusalOf = (error: unknown): Refusal =>
  refusalOf(error, {
    changedElsewhere: "Someone else already decided on this, or it was removed.",
    notFound: "This is no longer on the bill.",
  });

/** The rounds' lines are needed only to name what an adjustment is on. */
export const namesLines = ({ adjustments }: Pick<BillPayment, "adjustments">) =>
  adjustments.some(({ roundItemId }) => roundItemId !== null);
