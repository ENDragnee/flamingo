import type { Db, Tx } from "@waldo/db";

/** A live (not removed) table and its waiter, for opening a bill on it. */
export async function findLiveTable(tx: Tx, id: string) {
  return tx.diningTable.findFirst({
    where: { id, removedAt: null },
    select: { id: true, waiterId: true },
  });
}

/** A live table's waiter, for moving a tab onto it. */
export async function findLiveTableWaiter(tx: Tx, id: string) {
  return tx.diningTable.findFirst({
    where: { id, removedAt: null },
    select: { waiterId: true },
  });
}

/** The live table whose QR code a guest scanned. */
export async function findTableByQrCode(db: Db | Tx, qrCode: string) {
  return db.diningTable.findFirst({
    where: { qrCode, removedAt: null },
    select: { id: true, label: true, waiterId: true },
  });
}
