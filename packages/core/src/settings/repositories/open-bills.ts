import type { Db, Tx } from "@waldo/db";
import { COUNTED_ROUNDS } from "../domain/day-close";

/**
 * Every open bill and tab, whatever its day, with its label, owner, counted
 * lines and applied adjustments, by number.
 */
export function openBillRows(db: Db | Tx) {
  return db.bill.findMany({
    where: { status: "open" },
    select: {
      id: true,
      number: true,
      kind: true,
      tabName: true,
      table: { select: { label: true } },
      owner: { select: { id: true, name: true } },
      rounds: {
        where: { status: { in: [...COUNTED_ROUNDS] } },
        select: { items: { select: { unitPrice: true, quantity: true } } },
      },
      adjustments: { where: { status: "applied" }, select: { amount: true } },
    },
    orderBy: { number: "asc" },
  });
}
