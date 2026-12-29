import type { ReplaceTableQrCode, TableQrCode } from "@waldo/contracts";
import { err, isUuid, ok, type Result } from "@waldo/shared";
import type { Ctx, DomainError } from "../../context";
import { withTx } from "../../transaction";
import { sortTables } from "../domain/labels";
import { liveQrCodeRow, liveQrCodeRows, type QrCodeRow, setQrCode } from "../repositories/qr-codes";
import { lockTable } from "../repositories/tables";
import { MANAGE, record, signalled } from "./shared";

const NOT_FOUND: DomainError = { code: "not_found", message: "No such table" };

/**
 * Every live table's QR link, for printing (EPIC-08/D19), ordered as the
 * tables list: by section order, then section name, then label. `origin` is
 * the address the app is served at (`BETTER_AUTH_URL`'s); the app gives it.
 * Only holders of `venue.table.manage` ever see a code.
 */
export async function listTableQrCodes(ctx: Ctx, origin: string): Promise<TableQrCode[]> {
  ctx.access.assert(ctx.actor, MANAGE);
  return sortTables(await liveQrCodeRows(ctx.db)).map((row) => toEntry(row, origin));
}

/**
 * Gives a live table a new random code, version-checked (DEC-0020), so its
 * printed QR stops working (EPIC-08/D19). The old code is not kept, so it
 * then reads the same as one never issued. A removed table is `not_found`.
 * Audited as `venue.table-qr-replaced` with the issue times only, never a
 * code, and signalled as `venue.changed`. A call already open stays open.
 */
export async function replaceTableQrCode(
  ctx: Ctx,
  id: string,
  input: ReplaceTableQrCode,
  origin: string,
): Promise<Result<TableQrCode, DomainError>> {
  ctx.access.assert(ctx.actor, MANAGE);
  if (!isUuid(id)) return err(NOT_FOUND);

  return withTx(ctx.db, async (tx): Promise<Result<TableQrCode, DomainError>> => {
    await lockTable(tx, id);
    const before = await liveQrCodeRow(tx, id);
    if (!before) return err(NOT_FOUND);

    const after = await setQrCode(tx, id, input.version, {
      qrCode: newQrCode(),
      qrIssuedAt: ctx.clock.now(),
    });
    if (!after.ok) return after;
    await record(
      ctx,
      tx,
      "venue.table-qr-replaced",
      { type: "table", id, label: before.label },
      { qrIssuedAt: before.qrIssuedAt.toISOString() },
      { qrIssuedAt: after.value.qrIssuedAt.toISOString() },
    );
    return signalled(ctx, ok(toEntry(after.value, origin)), (entry) => entry.id);
  });
}

/**
 * 16 random bytes in base64url: unguessable, never derived from the label
 * (EPIC-02/D7, EPIC-08/D19). The same rule as a new table's code.
 */
function newQrCode(): string {
  return Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64url");
}

function toEntry(row: QrCodeRow, origin: string): TableQrCode {
  return {
    id: row.id,
    label: row.label,
    section: { id: row.section.id, name: row.section.name },
    link: `${origin}/t/${row.qrCode}`,
    qrIssuedAt: row.qrIssuedAt.toISOString(),
    version: row.version,
  };
}
