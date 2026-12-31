import { ApiError, type BookingWithContact, type Folio } from "@waldo/api-client";
import { etb, santim } from "@waldo/shared";
import { isUnanswered, refusalOf, refusalReason } from "@/shared/api-refusal";
import { dateText } from "@/shared/inn-words";
import { isCharged, METHOD_LABEL } from "@/shared/payment-methods";

/** Checking a guest out (EPIC-06/D13). */

/**
 * Nothing is due and no charge waits, as far as the folio was read. The API
 * may still find a night that is due, and says so.
 */
export const isSettled = ({ balance, pendingCharge }: Pick<Folio, "balance" | "pendingCharge">) =>
  balance === 0 && pendingCharge === null;

type Left = Pick<BookingWithContact, "guest" | "room" | "checkOutDate">;

/**
 * What to say once the guest is out. Someone who leaves early has a shorter
 * stay, by the dates that the API answered (spec "Early departure").
 */
export function checkedOutText(before: Left, now: Left): string {
  const out = `Checked ${now.guest.fullName} out${now.room ? ` of room ${now.room.number}` : ""}.`;
  return now.checkOutDate < before.checkOutDate
    ? `${out} The stay ends on ${dateText(now.checkOutDate)} instead of ${dateText(before.checkOutDate)}, and the later nights are free again.`
    : out;
}

/** What `balance_due` and `charge_pending` say of the folio (EPIC-06/D13). */
interface CheckOutDetails {
  balance?: number;
  charge?: { method: string; amount: number };
}

const detailsOf = (error: unknown): CheckOutDetails =>
  (error instanceof ApiError ? (error.details ?? {}) : {}) as CheckOutDetails;

/**
 * Why the guest is not checked out, in words for whoever is at the desk. It
 * is said in the past, because the folio may have been paid since.
 */
export function checkOutRefusalText(
  error: unknown,
  { takesPayments }: { takesPayments: boolean },
): string {
  if (isUnanswered(error)) {
    return "No answer came, so the guest may be checked out already. Try again: nothing is done twice.";
  }
  const { message } = refusalOf(error, {
    changedElsewhere:
      "Someone else changed this booking meanwhile, so the guest was not checked out. Look at it again, then check out.",
    notFound: "This booking is no longer there.",
  });
  const { balance, charge } = detailsOf(error);
  switch (refusalReason(error)) {
    case "balance_due": {
      const due = balance === undefined ? "something" : etb(santim(balance));
      return `Not checked out: the folio had ${due} due. ${
        takesPayments
          ? "Take the payment, then check out."
          : "Someone who takes folio payments has to settle it first."
      }`;
    }
    case "charge_pending": {
      const what =
        charge && isCharged(charge.method)
          ? `a charge of ${etb(santim(charge.amount))} by ${METHOD_LABEL[charge.method]}`
          : "a charge";
      return `Not checked out: ${what} was waiting for the guest. Check out once it is paid or cancelled.`;
    }
    case "not_checked_in":
      return "The guest is not checked in, so there is nobody to check out.";
    case "not_live":
      return "The guest is checked out already.";
    default:
      return message;
  }
}
