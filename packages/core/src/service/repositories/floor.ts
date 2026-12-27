import type { Db, Tx } from "@waldo/db";

/**
 * Every live section and its live tables, in floor order, with each table's
 * waiter, open bill (owner, rounds' lines and tickets) and open call.
 */
export async function boardSections(db: Db | Tx) {
  return db.section.findMany({
    where: { removedAt: null },
    orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
    select: {
      id: true,
      name: true,
      tables: {
        where: { removedAt: null },
        select: {
          id: true,
          label: true,
          seats: true,
          waiter: { select: { id: true, name: true } },
          bills: {
            where: { status: "open" },
            take: 1,
            select: {
              id: true,
              owner: { select: { id: true, name: true } },
              rounds: {
                select: {
                  status: true,
                  items: { select: { unitPrice: true, quantity: true } },
                  tickets: { select: { status: true } },
                },
              },
            },
          },
          calls: {
            where: { status: "open" },
            take: 1,
            select: { id: true, createdAt: true },
          },
        },
      },
    },
  });
}
