import { fillStockMessage } from "@waldo/contracts";

/**
 * The stock screen's day (EPIC-09/D11) as a label: the open day's date
 * alone, a closed one's "13 Dec, day closed".
 */
export function stockDayLabel(day: { businessDate: string; open: boolean } | null): string | null {
  if (!day) return null;
  const [year, month, date] = day.businessDate.split("-").map(Number);
  const label = new Date(Date.UTC(year!, month! - 1, date!)).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  return day.open ? label : fillStockMessage("dayClosed", { date: label });
}
