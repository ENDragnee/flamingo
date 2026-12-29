import type { Db } from "@waldo/db";

/** A live table's label for its current QR code, or `null` (EPIC-08/D19). One indexed query. */
export function liveTableByCode(db: Db, qrCode: string): Promise<{ label: string } | null> {
  return db.diningTable.findFirst({
    where: { qrCode, removedAt: null },
    select: { label: true },
  });
}
