import type { Db, Prisma, Tx } from "@waldo/db";
import type { PaidBillKey } from "../domain/cursor";

const PAID_BILL_SELECT = {
  id: true,
  number: true,
  kind: true,
  tabName: true,
  closedAt: true,
  table: { select: { label: true } },
  owner: { select: { id: true, name: true } },
  parts: {
    where: { status: "paid" },
    select: {
      payments: {
        where: { isOverpayment: false },
        select: { method: true, amount: true, at: true },
      },
    },
  },
} as const satisfies Prisma.BillSelect;
export type PaidBillRow = Prisma.BillGetPayload<{ select: typeof PAID_BILL_SELECT }>;

/**
 * `q` against the bill's exact number ("42" or "#42"), or part of its table,
 * tab name or a payment's reference, an overpayment's too, without regard to
 * case. `LIKE`'s wildcards are taken literally, which Prisma leaves to us.
 */
function matching(q: string): Prisma.BillWhereInput {
  const part = { contains: q.replace(/[\\%_]/g, (c) => `\\${c}`), mode: "insensitive" } as const;
  const number = /^#?(\d{1,9})$/.exec(q)?.[1];
  return {
    OR: [
      ...(number ? [{ number: Number(number) }] : []),
      { table: { label: part } },
      { tabName: part },
      { parts: { some: { payments: { some: { reference: part } } } } },
    ],
  };
}

/**
 * Paid bills matching `q`, last paid first, `take` of them after `after`.
 * Read one row more than the page to know whether another follows.
 */
export function paidBillPage(
  db: Db | Tx,
  page: { q?: string | undefined; after?: PaidBillKey | undefined; take: number },
): Promise<PaidBillRow[]> {
  const { q, after, take } = page;
  return db.bill.findMany({
    where: {
      status: "paid",
      AND: [
        ...(q ? [matching(q)] : []),
        ...(after
          ? [{ OR: [{ closedAt: { lt: after.at } }, { closedAt: after.at, id: { lt: after.id } }] }]
          : []),
      ],
    },
    select: PAID_BILL_SELECT,
    orderBy: [{ closedAt: "desc" }, { id: "desc" }],
    take,
  });
}
