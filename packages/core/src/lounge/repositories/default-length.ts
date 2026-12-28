import { conditionalUpdate, type RecordChanged, type Tx } from "@waldo/db";
import type { Result } from "@waldo/shared";

/** The default length's writes (FEATURE-0502; EPIC-05/D4). `loungeSettings` reads it. */

/** Makes sure the venue settings row exists, so its version can be checked. */
export async function ensureVenueSettings(tx: Tx): Promise<void> {
  await tx.venueSettings.upsert({
    where: { id: 1 },
    create: { id: 1 },
    update: {},
  });
}

/** Sets the default length while the row still has `version`, and bumps it (DEC-0020). */
export function updateDefaultMinutes(
  tx: Tx,
  version: number,
  reservationDefaultMinutes: number,
): Promise<Result<unknown, RecordChanged>> {
  return conditionalUpdate(tx.venueSettings, {
    where: { id: 1, version },
    data: { reservationDefaultMinutes, version: { increment: 1 } },
  });
}
