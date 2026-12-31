import type { BillPart, Charge, PaymentMethod } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { isUnanswered, refusalOf } from "./api-refusal";
import { isCharged, METHOD_LABEL, type ChargedMethod } from "./payment-methods";

/** What a guest can be charged for: a bill's part (EPIC-04/D8), or a folio (EPIC-06/D17). */
export type ChargeTarget = Pick<BillPart, "id" | "status" | "pendingCharge">;

/** How often a waiting charge is read while it is followed (EPIC-04/D8). */
export const READ_EVERY_MS = 3_000;

/** The last charge seen on each target, by the target's id. */
export type Followed = Readonly<Record<string, string>>;

/** `followed` with the charges that wait on `targets`; the same object when there is none new. */
export function followCharges(followed: Followed, targets: readonly ChargeTarget[]): Followed {
  const found = targets.filter(
    ({ id, pendingCharge }) => pendingCharge && followed[id] !== pendingCharge.id,
  );
  return found.length === 0
    ? followed
    : { ...followed, ...Object.fromEntries(found.map((one) => [one.id, one.pendingCharge!.id])) };
}

/** What the sheet shows of the last charge on what is due. */
export type ShownCharge =
  | {
      state: "waiting";
      id: string;
      method: PaymentMethod;
      amount: number;
      expiresAt: string;
      /** `null` until the charge itself is read. */
      charge: Charge | null;
    }
  /** The provider confirmed it, and the bill or folio is being read again. */
  | { state: "confirmed"; method: PaymentMethod }
  /** It took nothing, and what it was for is still due. */
  | { state: "ended"; charge: Charge };

/**
 * The target's last charge, by the charge as last read; until then by what the
 * bill or folio says waits. `null` when there is nothing to show: none was made, or
 * staff cancelled it.
 */
export function shownCharge(
  { status, pendingCharge }: Pick<ChargeTarget, "status" | "pendingCharge">,
  charge: Charge | undefined,
): ShownCharge | null {
  if (status !== "due") return null;
  if (!charge) return pendingCharge && { state: "waiting", ...pendingCharge, charge: null };
  switch (charge.status) {
    case "pending": {
      const { id, method, amount, expiresAt } = charge;
      return { state: "waiting", id, method, amount, expiresAt, charge };
    }
    case "succeeded":
      return { state: "confirmed", method: charge.method };
    case "cancelled":
      return null;
    default:
      return { state: "ended", charge };
  }
}

/**
 * A charge as it is sent. `after` is the last charge seen on the target: the
 * same charge once that one is over is a new request, under a new
 * `Idempotency-Key`, also when the first one's answer was lost.
 */
export interface SentCharge<Body> {
  targetId: string;
  after: string | null;
  body: Body;
}

export interface SentCode {
  chargeId: string;
  code: string;
}

/** The provider's card form of a waiting charge, or why there is none to open. Only `https` is opened. */
export function cardForm(charge: Charge | null): { url: string } | "not_ready" | "unsafe" {
  // Until the provider has answered, the API says a card waits as a phone does.
  if (charge?.action?.kind !== "redirect") return "not_ready";
  const { url } = charge.action;
  return /^https:\/\//i.test(url) ? { url } : "unsafe";
}

/** What the guest must do, in words for the staff member beside them. */
export function guestTask({ method, charge }: Extract<ShownCharge, { state: "waiting" }>): string {
  if (method === "card") {
    switch (cardForm(charge)) {
      case "not_ready":
        return "Getting the card form.";
      case "unsafe":
        return "The card form's address is not safe to open. Cancel the charge and type the POS reference.";
      default:
        return "Open the card form and let the guest enter their card on it. Then come back here.";
    }
  }
  switch (charge?.action?.kind) {
    case "ussd_push":
      return "Ask the guest to approve it on their phone with their PIN.";
    case "otp":
      return "The guest got a code on their phone. Enter it here.";
    case "payment_code":
      return `Show the guest this code. They enter it in their ${METHOD_LABEL[method]} app.`;
    default:
      return "The guest has to approve it.";
  }
}

/** Seconds until the charge runs out. The device's clock may differ from the server's. */
export function secondsLeft(
  { expiresAt, charge }: Extract<ShownCharge, { state: "waiting" }>,
  now: number,
): number {
  const end = Date.parse(expiresAt);
  const most = charge ? end - Date.parse(charge.createdAt) : Infinity;
  return Math.ceil(Math.max(0, Math.min(end - now, most)) / 1_000);
}

/** "1:05" */
export const clockText = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

/** The reasons a card says in other words than a phone. */
const CARD_FAILURE: Partial<Record<NonNullable<Charge["failure"]>, string>> = {
  declined_by_guest: "Card declined",
  insufficient_balance: "Not enough money on the card",
  timed_out: "The card form was not completed in time",
  provider_unavailable: "The card provider can't be reached now",
};

/** Why the charge took nothing (EPIC-04/D8). */
export function failureText({ failure, method }: Pick<Charge, "failure" | "method">): string {
  const ofCard = method === "card" && failure && CARD_FAILURE[failure];
  if (ofCard) return ofCard;
  switch (failure) {
    case "declined_by_guest":
      return "Declined by guest";
    case "wrong_pin":
      return "Wrong PIN too many times";
    case "insufficient_balance":
      return "Not enough balance";
    case "timed_out":
      return "No answer in time";
    case "provider_unavailable":
      return `${METHOD_LABEL[method]} can't be reached now`;
    default:
      return "The charge did not go through";
  }
}

/**
 * The method that can't be charged now, whichever way the API said so: the
 * last charge failed for it, or starting one by `entry` was refused.
 */
export function methodDown(
  failed: Pick<Charge, "failure" | "method"> | null,
  unavailable: boolean,
  entry: string,
): ChargedMethod | null {
  const down =
    failed?.failure === "provider_unavailable" ? failed.method : unavailable ? entry : null;
  return down !== null && isCharged(down) ? down : null;
}

/** What to say once a charge is over, or `null` for one that failed: the form says why. */
export function overText({
  status,
  method,
  amount,
  tip,
  providerRef,
}: Pick<Charge, "status" | "method" | "amount" | "tip" | "providerRef">): string | null {
  if (status === "cancelled") {
    // A form that is still open may still take the card (EPIC-04, design.md, Risks).
    const open = method === "card" ? " Close the card form if it is still open." : "";
    return `The charge was cancelled. Nothing was taken.${open}`;
  }
  if (status !== "succeeded") return null;
  const paid = `${etb(santim(amount))} paid by ${METHOD_LABEL[method]}`;
  const tipped = tip > 0 ? `, with a ${etb(santim(tip))} tip` : "";
  return `${paid}${tipped}.${providerRef ? ` Reference ${providerRef}.` : ""}`;
}

/** What to say after a code was accepted and the provider has not confirmed yet. */
export const codeSentText = ({ status, method }: Pick<Charge, "status" | "method">): string =>
  status === "pending" ? `The code was sent. Waiting for ${METHOD_LABEL[method]} to confirm.` : "";

/** Why a waiting charge could not be cancelled, or its code not entered. */
export const chargeRefusalOf = (error: unknown) =>
  refusalOf(error, {
    changedElsewhere: "This charge is no longer waiting for the guest.",
    notFound: "There is no such charge.",
  });

/** What to say while the charge can't be read. */
export const unreadText = (error: unknown): string =>
  isUnanswered(error)
    ? "Can't reach the server to check this charge. Still trying."
    : chargeRefusalOf(error).message;
