import { encodeQR } from "qr";
import { headers } from "next/headers";
import { qrCodes } from "./api/venue/qr-codes";
import { requirePermission } from "./staff";

/** A live table's QR code, drawn to print (EPIC-08/D19). */
export interface DrawnCode {
  id: string;
  label: string;
  section: string;
  /** When the code was made: it changes only with the code. */
  issuedAt: string;
  /** The table's, to send back to replace the code (DEC-0020). */
  version: number;
  /** The code as an SVG image, its quiet zone included. */
  image: string;
}

export interface DrawnCodes {
  /** Different for each reading, so a page can tell a new drawing from the one it had. */
  drawnAt: string;
  codes: DrawnCode[];
}

/** The light squares around a code that a scanner needs, in squares (ISO/IEC 18004). */
const QUIET_ZONE = 4;

/** `link` as a QR code: black on white whatever the theme, and readable with 15% of it damaged. */
export function drawCode(link: string): string {
  const svg = encodeQR(link, "svg", { ecc: "medium", border: QUIET_ZONE });
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * Every live table's code in floor order, for holders of `venue.table.manage`
 * only: checked here, on each call, and never cached, so a replaced code is
 * never drawn again. `null` when they cannot be read. Call it inside
 * `<Suspense>`.
 */
export async function drawnTableCodes(): Promise<DrawnCodes | null> {
  const staff = await requirePermission("venue.table.manage");
  const listed = await listCodes(staff);
  if (!listed) return null;
  return {
    drawnAt: new Date().toISOString(),
    codes: listed.map(({ id, label, section, link, qrIssuedAt, version }) => ({
      id,
      label,
      section: section.name,
      issuedAt: qrIssuedAt,
      version,
      image: drawCode(link),
    })),
  };
}

async function listCodes(staff: Awaited<ReturnType<typeof requirePermission>>) {
  try {
    const listed = await qrCodes.list(staff, await headers());
    if (listed.ok) return listed.value;
    console.error("table codes: reading the codes was refused", listed.error);
  } catch (error) {
    console.error("table codes: reading the codes failed", error);
  }
  return null;
}
