import type { PublicSection, PublicTable } from "@waldo/contracts";
import type { Db } from "@waldo/db";
import { liveTableByCode } from "../repositories/public-reads";
import { liveSections } from "../repositories/sections";

/**
 * The longest code worth looking up. A real code is 16 random bytes in
 * base64url, 22 characters (EPIC-02/D7); anything far longer is not one.
 */
const MAX_CODE_LENGTH = 64;

/**
 * The table page's table (EPIC-08/D19): `{ label }` for a live table's
 * current QR code, else `null`. A replaced code, a removed table's code and
 * a code never issued all answer `null`, so the page reveals nothing about
 * which codes were real. A guest has no actor, so there is no access check.
 */
export async function publicTable(db: Db, qrCode: string): Promise<PublicTable | null> {
  if (qrCode.length === 0 || qrCode.length > MAX_CODE_LENGTH) return null;
  const table = await liveTableByCode(db, qrCode);
  return table && { label: table.label };
}

/**
 * The sections a guest may prefer on the lounge request form (EPIC-08/D4,
 * D20): every live section in floor order, as `{ id, name }` only. Removed
 * sections are left out.
 */
export async function publicSections(db: Db): Promise<PublicSection[]> {
  const sections = await liveSections(db);
  return sections.map(({ id, name }) => ({ id, name }));
}
