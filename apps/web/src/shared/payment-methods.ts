import type { GatewayMethod, PaymentMethod } from "@waldo/api-client";

/** How a bill or a folio is paid, and what staff type in themselves (EPIC-04/D4, D10; EPIC-06/D17). */

export const METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room",
};

/** What is charged through a provider: the guest's phone, or a card on the provider's form (EPIC-04/D8). */
export const CHARGED_METHODS = [
  "telebirr",
  "cbe_birr",
  "card",
] as const satisfies readonly GatewayMethod[];
export type ChargedMethod = (typeof CHARGED_METHODS)[number];

export const isCharged = (entry: string): entry is ChargedMethod =>
  CHARGED_METHODS.some((method) => method === entry);

/** What can be entered by hand when its provider or the POS line is down (EPIC-04/D10). */
export const MANUAL_METHODS = [
  "telebirr",
  "cbe_birr",
  "card",
] as const satisfies readonly GatewayMethod[];
export type ManualMethod = (typeof MANUAL_METHODS)[number];

/** Cash, Card with its POS reference typed in, or by hand. */
export type TakenEntry = "counter" | "pos" | "manual";

/** A payment that staff take themselves, without what it comes to. */
type Taken =
  | { entry: "counter"; method: "cash" }
  | { entry: "pos"; method: "card"; reference: string; reason?: string }
  | { entry: "manual"; method: ManualMethod; reference: string; reason: string };

/**
 * How staff took a payment themselves, or what is missing from it.
 * `cardReason`: a provider is set for Card, so typing one in needs a reason
 * (EPIC-04/D10, DEC-0043).
 */
export function readTaken(
  {
    entry,
    method,
    ...typed
  }: { entry: TakenEntry; method: ManualMethod; reference: string; reason: string },
  cardReason: boolean,
): { taken: Taken } | { problems: { reference?: string; reason?: string } } {
  if (entry === "counter") return { taken: { entry, method: "cash" } };
  const reference = typed.reference.trim();
  const reason = typed.reason.trim();
  const isManual = entry === "manual";
  const asksReason = isManual || cardReason;
  if (!reference || (asksReason && !reason)) {
    return {
      problems: {
        ...(!reference && {
          reference: isManual ? "Enter the reference" : "Enter the POS approval reference",
        }),
        ...(asksReason &&
          !reason && {
            reason: isManual
              ? "Say why it is entered by hand"
              : "Say why the card is not charged through the provider",
          }),
      },
    };
  }
  return {
    taken: isManual
      ? { entry, method, reference, reason }
      : { entry, method: "card", reference, ...(asksReason && { reason }) },
  };
}
