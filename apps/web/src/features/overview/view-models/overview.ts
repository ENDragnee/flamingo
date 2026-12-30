import { ApiError, type Dashboard, type PaymentMethod } from "@waldo/api-client";
import { localDateOf } from "@waldo/shared";
import { SERVER_UNREACHABLE, SIGNED_OUT } from "@/shared/api-refusal";
import { venueClock } from "@/shared/venue-clock";

export const METHOD_LABEL: Readonly<Record<PaymentMethod, string>> = {
  cash: "Cash",
  card: "Card",
  telebirr: "Telebirr",
  cbe_birr: "CBE Birr",
  mpesa: "M-Pesa",
  room: "Room",
};

/** A business date is the venue's already, so it is read as it stands. */
const { date: businessDateText } = venueClock("UTC");

/** The dashboard's day in words (EPIC-07/D6): open, the last one closed, or none yet. */
export function dayText(day: Dashboard["day"], timeZone: string) {
  if (!day) {
    return {
      title: "No business day yet",
      status: null,
      detail: "The figures start when the cashier opens the first day.",
    };
  }
  const { businessDate, openedAt, closedAt } = day;
  const clock = venueClock(timeZone);
  // A day may run past midnight, and then the date goes with the time.
  const moment = (at: string) =>
    localDateOf(new Date(at), timeZone) === businessDate
      ? clock.time(at)
      : `${clock.date(at)}, ${clock.time(at)}`;
  return {
    title: businessDateText(businessDate),
    status: day.status,
    detail:
      day.status === "closed" && closedAt
        ? `Closed at ${moment(closedAt)}`
        : `Opened at ${moment(openedAt)}`,
  };
}

/**
 * What revenue is made of (EPIC-07/D4, D5). Room nights already posted count
 * while the inn is off too, so they are left out only when there are none.
 */
export const revenueParts = ({
  money: { bar, kitchen, rooms },
  inn,
}: Pick<Dashboard, "money" | "inn">): { label: string; amount: number }[] => [
  { label: "Bar", amount: bar },
  { label: "Kitchen", amount: kitchen },
  ...(inn || rooms !== 0 ? [{ label: "Room nights", amount: rooms }] : []),
];

/** "1 payment", "2 payments". */
export const counted = (count: number, one: string, many = `${one}s`): string =>
  `${count} ${count === 1 ? one : many}`;

/** Their permission or the `reporting` module is gone, so the figures must go too. */
export const isRefused = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 403;

/** Why the figures did not come. */
export function dashboardRefusal(error: unknown): string {
  if (isRefused(error)) return "You can't see these figures any more.";
  if (error instanceof ApiError) {
    if (error.status === 0) return SERVER_UNREACHABLE;
    if (error.code === "unauthenticated") return SIGNED_OUT;
  }
  return "Couldn't load the figures.";
}
