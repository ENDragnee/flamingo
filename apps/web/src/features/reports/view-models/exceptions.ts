import type {
  Exception,
  ExceptionKind,
  ExceptionsReport,
  ExportExceptionsReportData,
} from "@waldo/api-client";
import { EXCEPTION_KINDS } from "@waldo/contracts";
import { etb, localDateOf, santim } from "@waldo/shared";
import type { Dates } from "@/shared/date-range";
import { METHOD_LABEL } from "@/shared/payment-methods";
import { venueClock } from "@/shared/venue-clock";
import { dateText } from "./dates";

/** The exceptions' own filters; "" is all of them. */
export interface ExceptionFilters {
  kind: ExceptionKind | "";
  by: string;
}
export const NO_FILTERS: ExceptionFilters = { kind: "", by: "" };

/** The dates, and the exceptions' filters: the other reports have none. */
export type ExportQuery = ExportExceptionsReportData["query"];

/** The dates and filters as the API takes them, for the list and the export alike. */
export const exceptionsQuery = (
  { from, to }: Dates,
  { kind, by }: ExceptionFilters,
): ExportQuery => ({ from, to, ...(kind && { kinds: kind }), ...(by && { staffId: by }) });

/** Each kind as the CSV calls it, and what its staff member did. */
export const KIND_WORDS: Readonly<Record<ExceptionKind, { label: string; by: string }>> = {
  discount: { label: "Discount", by: "Given by" },
  comp: { label: "Comp", by: "Given by" },
  void: { label: "Void", by: "Voided by" },
  rejected_round: { label: "Rejected round", by: "Rejected by" },
  manual_payment: { label: "Manual payment", by: "Taken by" },
  overpayment: { label: "Overpayment", by: "Taken by" },
  cash_difference: { label: "Cash difference", by: "Day closed by" },
  folio_reversal: { label: "Folio reversal", by: "Reversed by" },
};

export type Totals = ExceptionsReport["totals"];

/** Every kind's totals, with the chosen kind's own from its list, which was read last. */
export const totalsOf = (every: Totals | undefined, chosen: Totals | undefined): Totals => [
  ...(every ?? []).filter(({ kind }) => !chosen?.some((one) => one.kind === kind)),
  ...(chosen ?? []),
];

/** A chip for all the kinds and one for each, with its count and what it comes to once known. */
export function kindChips(
  totals: Totals,
): { value: ExceptionKind | ""; label: string; count: string | undefined }[] {
  const known = EXCEPTION_KINDS.every((kind) => totals.some((one) => one.kind === kind));
  return [
    {
      value: "",
      label: "All",
      // Their amounts mean different things, so only the counts are added up.
      count: known ? String(totals.reduce((sum, { count }) => sum + count, 0)) : undefined,
    },
    ...EXCEPTION_KINDS.map((kind) => {
      const total = totals.find((one) => one.kind === kind);
      // A rejected round has no amount.
      const amount = total && total.count > 0 && kind !== "rejected_round";
      return {
        value: kind,
        label: KIND_WORDS[kind].label,
        count: total && `${total.count}${amount ? ` · ${etb(santim(total.amount))}` : ""}`,
      };
    }),
  ];
}

/** Reads a moment on the venue's clock, with its year: a range can cross two. */
export function momentClock(timeZone: string) {
  const { time } = venueClock(timeZone);
  const day = (at: string) => localDateOf(new Date(at), timeZone);
  return {
    time,
    day,
    /** "30 Dec 2026". */
    date: (at: string) => dateText(day(at)),
  };
}
export type MomentClock = ReturnType<typeof momentClock>;

/** What to say beside an amount, when the number alone could be misread. */
export function amountNote({ kind, amount }: Pick<Exception, "kind" | "amount">): string | null {
  if (amount === null) return null;
  if (kind === "cash_difference") return amount < 0 ? "short" : "over";
  // D11's amount is the payment with its tip; the answer does not say how much was the tip.
  return kind === "manual_payment" || kind === "overpayment" ? "with any tip" : null;
}

const REVERSED = { night: "Night", room_charge: "Room charge" } as const;

/** A kind's own fields (EPIC-07/D11), those that the API has a value for. */
export function factsOf(
  exception: Exception,
  clock: MomentClock,
): { name: string; text: string }[] {
  const { kind, date, at, reviewedAt, reviewedBy, method, reversedKind } = exception;
  const money = (amount: number | null) => amount !== null && etb(santim(amount));
  const review =
    reviewedAt === null
      ? "Not yet"
      : [reviewedBy?.name, `${clock.date(reviewedAt)}, ${clock.time(reviewedAt)}`]
          .filter(Boolean)
          .join(", ");
  const facts: [string, string | number | false | null | undefined][] = [
    ["Item", exception.item],
    ["Approved by", exception.approvedBy?.name],
    ["Bill's owner", exception.owner?.name],
    ["Round", exception.roundNumber],
    ["Note", exception.note],
    // `null` for the other kinds, although its generated type leaves that out.
    ["Method", method && METHOD_LABEL[method]],
    ["Reference", exception.reference],
    ["Reviewed", (kind === "manual_payment" || kind === "overpayment") && review],
    ["Expected cash", money(exception.expectedCash)],
    ["Counted cash", money(exception.countedCash)],
    ["Line reversed", reversedKind && REVERSED[reversedKind]],
    ["Moved to room", exception.movedTo],
    // The report goes by the business day, which can end after midnight.
    ["Business day", date !== clock.day(at) && dateText(date)],
  ];
  return facts.flatMap(([name, value]) =>
    value === null || value === undefined || value === false || value === ""
      ? []
      : [{ name, text: String(value) }],
  );
}
