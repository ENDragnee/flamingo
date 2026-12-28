import type { Db, Tx } from "@waldo/db";

/** `VenueSettings`' column defaults, for an installation that has no row yet. */
const DEFAULTS = { timezone: "Africa/Addis_Ababa", reservationDefaultMinutes: 120, version: 0 };

/** What booking reads of the venue settings: its time zone and the default length (D3, D4). */
export interface LoungeSettingsRow {
  timezone: string;
  reservationDefaultMinutes: number;
  version: number;
}

export async function loungeSettings(db: Db | Tx): Promise<LoungeSettingsRow> {
  const row = await db.venueSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, reservationDefaultMinutes: true, version: true },
  });
  return row ?? DEFAULTS;
}
