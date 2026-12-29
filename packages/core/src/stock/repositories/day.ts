import type { Db, Tx } from "@waldo/db";

/** The business day the stock screen's figures are of (EPIC-09/D11). */
export interface StockDayRow {
  id: string;
  /** The day's local date, "YYYY-MM-DD". */
  businessDate: string;
  open: boolean;
}

const dateOf = (value: Date) => value.toISOString().slice(0, 10);

/**
 * The stock screen's day (D11): the open business day; else the most
 * recently closed one, labelled "{13 Dec}, day closed"; else `null`.
 */
export async function screenDay(db: Db | Tx): Promise<StockDayRow | null> {
  const day =
    (await db.businessDay.findFirst({
      where: { status: "open" },
      select: { id: true, businessDate: true, status: true },
    })) ??
    (await db.businessDay.findFirst({
      where: { status: "closed" },
      orderBy: [{ closedAt: "desc" }, { number: "desc" }],
      select: { id: true, businessDate: true, status: true },
    }));
  if (!day) return null;
  return { id: day.id, businessDate: dateOf(day.businessDate), open: day.status === "open" };
}

/** The open business day's id, for a movement that is not a ticket's (D11); `null` before it opens. */
export async function openDayId(db: Db | Tx): Promise<string | null> {
  const day = await db.businessDay.findFirst({ where: { status: "open" }, select: { id: true } });
  return day?.id ?? null;
}

/**
 * "Used today" and "waste today" of `businessDayId` per item (D11): minus
 * the sum of its `consume` and of its `waste` rows, on the
 * `(businessDayId, stockItemId)` index. An item with neither is left out.
 */
export async function dayUse(
  db: Db | Tx,
  businessDayId: string,
  stockItemIds?: readonly string[],
): Promise<Map<string, { usedToday: number; wasteToday: number }>> {
  const rows = await db.stockMovement.groupBy({
    by: ["stockItemId", "kind"],
    where: {
      businessDayId,
      kind: { in: ["consume", "waste"] },
      ...(stockItemIds && { stockItemId: { in: [...stockItemIds] } }),
    },
    _sum: { quantity: true },
  });
  const use = new Map<string, { usedToday: number; wasteToday: number }>();
  for (const row of rows) {
    const entry = use.get(row.stockItemId) ?? { usedToday: 0, wasteToday: 0 };
    const amount = -(row._sum.quantity ?? 0);
    if (row.kind === "consume") entry.usedToday = amount;
    else entry.wasteToday = amount;
    use.set(row.stockItemId, entry);
  }
  return use;
}
