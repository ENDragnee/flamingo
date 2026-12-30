import { conditionalUpdate, type Db, type Prisma, type Tx } from "@waldo/db";
import { newId } from "@waldo/shared";

/** A round with its lines, as every screen shows it. */
export const ROUND_SELECT = {
  id: true,
  billId: true,
  seq: true,
  status: true,
  sentAt: true,
  decidedAt: true,
  decidedBy: { select: { id: true, name: true } },
  rejectReason: true,
  rejectNote: true,
  version: true,
  items: {
    select: {
      id: true,
      menuItemId: true,
      serveId: true,
      itemName: true,
      serveName: true,
      station: true,
      unitPrice: true,
      quantity: true,
      note: true,
      ticketId: true,
    },
    // Ids are UUIDv7, so this is the order the lines were added in.
    orderBy: { id: "asc" },
  },
  // Made at approval (D5): none before it. The enum puts bar before kitchen.
  tickets: {
    select: { id: true, station: true, number: true, status: true, readyAt: true, servedAt: true },
    orderBy: [{ station: "asc" }, { id: "asc" }],
  },
} as const satisfies Prisma.RoundSelect;
export type RoundRow = Prisma.RoundGetPayload<{ select: typeof ROUND_SELECT }>;

export const BILL_SELECT = {
  id: true,
  number: true,
  kind: true,
  status: true,
  tabName: true,
  openedAt: true,
  version: true,
  table: { select: { id: true, label: true } },
  owner: { select: { id: true, name: true } },
  rounds: { select: ROUND_SELECT, orderBy: { seq: "asc" } },
} as const satisfies Prisma.BillSelect;
export type BillRow = Prisma.BillGetPayload<{ select: typeof BILL_SELECT }>;

/** A round's bill as the approval queue and a rejection name it. */
export const BILL_OF_ROUND = {
  id: true,
  number: true,
  tabName: true,
  businessDayId: true,
  table: { select: { label: true } },
  owner: { select: { id: true, name: true } },
} as const;

export function findBillRow(db: Db | Tx, id: string): Promise<BillRow> {
  return db.bill.findUniqueOrThrow({ where: { id }, select: BILL_SELECT });
}

/** Whether a bill with this id exists. */
export async function billExists(db: Db | Tx, id: string): Promise<boolean> {
  return (await db.bill.count({ where: { id } })) !== 0;
}

/** The table's open bill, or `null`. */
export async function findOpenBillOfTable(db: Db | Tx, tableId: string) {
  return db.bill.findFirst({
    where: { tableId, status: "open" },
    select: { id: true },
  });
}

export interface NewTableBill {
  tableId: string;
  ownerId: string;
  businessDayId: string;
  openedAt: Date;
}

/** The row a new table bill is, for both inserts below. */
function tableBillData(bill: NewTableBill) {
  return {
    id: newId(),
    kind: "table",
    tableId: bill.tableId,
    ownerId: bill.ownerId,
    businessDayId: bill.businessDayId,
    openedAt: bill.openedAt,
  } as const;
}

export function insertTableBill(tx: Tx, bill: NewTableBill): Promise<{ id: string }> {
  return tx.bill.create({ data: tableBillData(bill), select: { id: true } });
}

/**
 * Inserts the table's bill unless the table has an open one: `ON CONFLICT
 * DO NOTHING` on `bill_one_open_per_table`, so a bill opened at the same
 * moment gives `null` instead of an error that would abort the caller's
 * transaction (EPIC-05/D8).
 */
export async function insertTableBillUnlessTaken(
  tx: Tx,
  bill: NewTableBill,
): Promise<{ id: string } | null> {
  const data = tableBillData(bill);
  const { count } = await tx.bill.createMany({ data: [data], skipDuplicates: true });
  return count === 1 ? { id: data.id } : null;
}

export function insertTab(
  tx: Tx,
  tab: { tabName: string; ownerId: string; businessDayId: string; openedAt: Date },
): Promise<{ id: string }> {
  return tx.bill.create({
    data: {
      id: newId(),
      kind: "tab",
      tabName: tab.tabName,
      ownerId: tab.ownerId,
      businessDayId: tab.businessDayId,
      openedAt: tab.openedAt,
    },
    select: { id: true },
  });
}

export async function findBillOwner(tx: Tx, id: string) {
  return tx.bill.findUnique({ where: { id }, select: { ownerId: true } });
}

/** Moves the owner's open tab onto the table; `RECORD_CHANGED` when it is no longer one. */
export function moveTabToTable(tx: Tx, id: string, ownerId: string, tableId: string) {
  return conditionalUpdate(tx.bill, {
    where: { id, kind: "tab", status: "open", ownerId },
    data: { kind: "table", tableId, version: { increment: 1 } },
  });
}

/**
 * Locks the bill's row for the rest of the transaction, so line changes,
 * a new draft's `seq` and a send on one bill run one at a time (D4).
 */
export async function lockBill(tx: Tx, id: string) {
  const [bill] = await tx.$queryRaw<{ ownerId: string; status: string }[]>`
    SELECT "ownerId", status::text AS status FROM "Bill" WHERE id = ${id}::uuid FOR UPDATE`;
  return bill;
}

export async function findBillOfRound(tx: Tx, id: string) {
  return tx.bill.findUniqueOrThrow({ where: { id }, select: BILL_OF_ROUND });
}

/** The business day an approval numbers its tickets in, and whom it tells. */
export async function findBillDayAndOwner(tx: Tx, id: string) {
  return tx.bill.findUniqueOrThrow({
    where: { id },
    select: { businessDayId: true, ownerId: true },
  });
}

/** Closes the bill while it is open: `open → paid`; `RECORD_CHANGED` when it was not open. */
export function markBillPaid(tx: Tx, id: string, closedAt: Date) {
  return conditionalUpdate(tx.bill, {
    where: { id, status: "open" },
    data: { status: "paid", closedAt, version: { increment: 1 } },
  });
}

export function countPaidParts(tx: Tx, billId: string): Promise<number> {
  return tx.billPart.count({ where: { billId, status: "paid" } });
}

export function countPendingCharges(tx: Tx, billId: string): Promise<number> {
  return tx.gatewayCharge.count({ where: { status: "pending", billPart: { billId } } });
}

/** Drops the bill's due parts: they are made again when payment is next asked for. */
export async function replaceDueParts(tx: Tx, billId: string): Promise<void> {
  await tx.billPart.updateMany({
    where: { billId, status: "due" },
    data: { status: "replaced", version: { increment: 1 } },
  });
}

/** Open tabs, oldest first, with their rounds' lines for the total. Uses `Bill(status, kind)`. */
export async function openTabRows(db: Db | Tx) {
  return db.bill.findMany({
    where: { status: "open", kind: "tab" },
    orderBy: [{ openedAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      tabName: true,
      openedAt: true,
      owner: { select: { id: true, name: true } },
      rounds: { select: { status: true, items: { select: { unitPrice: true, quantity: true } } } },
    },
  });
}
