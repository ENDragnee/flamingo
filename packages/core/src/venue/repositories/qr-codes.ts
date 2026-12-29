import { type Db, type Prisma, type RecordChanged, type Tx, versionedUpdate } from "@waldo/db";
import { ok, type Result } from "@waldo/shared";

/** What a table's QR entry needs (EPIC-08/D19). Only `venue.table.manage` reads it. */
export const QR_CODE_SELECT = {
  id: true,
  label: true,
  qrCode: true,
  qrIssuedAt: true,
  version: true,
  section: { select: { id: true, sortOrder: true, name: true } },
} as const satisfies Prisma.DiningTableSelect;
export type QrCodeRow = Prisma.DiningTableGetPayload<{ select: typeof QR_CODE_SELECT }>;

/** Every live table with its code, in no particular order. */
export function liveQrCodeRows(db: Db | Tx): Promise<QrCodeRow[]> {
  return db.diningTable.findMany({ where: { removedAt: null }, select: QR_CODE_SELECT });
}

/** A live table with its code, or `null` when there is none with this id. */
export function liveQrCodeRow(tx: Tx, id: string): Promise<QrCodeRow | null> {
  return tx.diningTable.findFirst({ where: { id, removedAt: null }, select: QR_CODE_SELECT });
}

/**
 * Gives the table a new code issued at `at`, while it still has `version`,
 * and bumps the version (DEC-0020). The old code is not kept anywhere.
 */
export async function setQrCode(
  tx: Tx,
  id: string,
  version: number,
  code: { qrCode: string; qrIssuedAt: Date },
): Promise<Result<QrCodeRow, RecordChanged>> {
  const updated = await versionedUpdate(tx.diningTable, { id, version, data: code });
  if (!updated.ok) return updated;
  return ok(await tx.diningTable.findUniqueOrThrow({ where: { id }, select: QR_CODE_SELECT }));
}
