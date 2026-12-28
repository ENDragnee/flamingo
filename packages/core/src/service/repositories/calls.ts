import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";

export const CALL_SELECT = {
  id: true,
  status: true,
  createdAt: true,
  attendedAt: true,
  attendedBy: { select: { id: true, name: true } },
  table: {
    select: {
      id: true,
      label: true,
      section: { select: { name: true } },
      waiter: { select: { id: true, name: true } },
    },
  },
} as const satisfies Prisma.TableCallSelect;
export type CallRow = Prisma.TableCallGetPayload<{ select: typeof CALL_SELECT }>;

/** A new open call on the table; `table_call_one_open` refuses a second. */
export function insertCall(tx: Tx, tableId: string, createdAt: Date): Promise<{ id: string }> {
  return tx.tableCall.create({
    data: { tableId, createdAt },
    select: { id: true },
  });
}

export function findCallRow(db: Db | Tx, id: string): Promise<CallRow> {
  return db.tableCall.findUniqueOrThrow({ where: { id }, select: CALL_SELECT });
}

/** Every open call, oldest first. */
export function openCallRows(db: Db | Tx): Promise<CallRow[]> {
  return db.tableCall.findMany({
    where: { status: "open" },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: CALL_SELECT,
  });
}

/** `open → attended`; `RECORD_CHANGED` when the call is no longer open. */
export function markAttended(tx: Tx, id: string, attendedAt: Date, attendedById: string) {
  return conditionalUpdate(tx.tableCall, {
    where: { id, status: "open" },
    data: { status: "attended", attendedAt, attendedById },
    select: { id: true },
  });
}

export async function callExists(db: Db | Tx, id: string): Promise<boolean> {
  return (await db.tableCall.count({ where: { id } })) > 0;
}
